/**
 * Where a shot lands and everything a battle leaves on the ground: dust and sparks at impacts, rings for siege shots
 * and shockwaves, the glow column of a banner pulse, a dragon's fire cone, steam and the puff at a muzzle.
 *
 * It draws `VisualEffect`s from `state.effects` (picked by `selectLiveFx`), the way `dynamic/incidentFx.ts` draws
 * incidents: two instanced billboard batches (one draw call each, no per-particle meshes):
 *  - `alpha`: dust, steam, muzzle smoke and the dust ring (normal blending, drawn first)
 *  - `add`:   sparks, arcane flashes, shockwave rings, flames and the banner column (additive blending, over the smoke)
 * A particle is one instance: world centre, size, alpha, shape kind and colour. The CPU rewrites the used prefix of the
 * instance buffers each frame; with nothing to draw `update` returns before touching them and both meshes are hidden.
 *
 * Placement is a pure function of the effect (its id, its progress through its life): every offset comes from
 * `fxHash(fx.id, slot, salt)` and nothing reads `Math.random` or the clock, so the same effect always looks the same
 * and nothing jumps between frames. Capacities are fixed; when a frame would overflow, whole effects (newest first)
 * are dropped instead of drawing half an impact.
 *
 * World mapping: world x = tile x, world z = tile y (the effect's x / y are tile centres, like unit positions).
 * Height comes from `terrainSurfaceHeightAt`, the rendered (relief-lifted) ground; `groundHeightAt` is the flat
 * linear height and would bury an impact on a hill.
 *
 * What an impact throws up is decided by `impactSpec` in `battleFxLogic.ts`; the night ground-light belongs to
 * `battleLight.ts`.
 */
import * as THREE from 'three';
import type { VisualEffect } from '../../types.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { terrainSurfaceHeightAt } from '../terrainField.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import type { WorldState } from '../../sim/engine.ts';
import {
  type ImpactSpec,
  effectProgress,
  flightEnd,
  fxHash,
  impactPoint,
  impactSpec,
  selectLiveFx,
} from './battleFxLogic.ts';
import type { BattleFxFrame, BattleFxLayer } from './battleLayers.ts';

/** Particle shapes (the integer part of the `kind` channel; the fraction carries a per-particle seed). */
export const IMPACT_FX_KIND = { disc: 0, flame: 1, spark: 2, flatDisc: 3, flatRing: 4, ray: 5 } as const;

export const IMPACT_FX_CFG = {
  /** Instance capacity of the two batches. */
  alphaCap: 1200,
  addCap: 1400,
  /** Lift of ground rings and glows above the terrain surface (tiles), so they do not z-fight with it. */
  groundLift: 0.03,
  /** Flames in a fire cone (each is an outer tongue plus a hot core). */
  fireFlames: 12,
  /** Steam puffs per steam effect. */
  steamPuffs: 3,
};

const TAU = Math.PI * 2;

// Hash slots: one block per particle family so two families of the same effect never share a hash.
const SLOT_DUST = 0;
const SLOT_RING = 15;
const SLOT_SPARK = 20;
const SLOT_FLASH = 30;
const SLOT_HIT = 40;
const SLOT_SHOCK = 50;
const SLOT_BANNER = 55;
const SLOT_FIRE = 60;
const SLOT_STEAM = 80;
const SLOT_MUZZLE = 90;

const VERT = /* glsl */ `
attribute vec3 aCenter;
attribute vec4 aParam;   // sizeX, sizeY, alpha, kind + seed
attribute vec3 aColor;
varying vec2 vUv;
varying vec4 vParam;
varying vec3 vColor;
void main() {
  vUv = position.xy;
  vParam = aParam;
  vColor = aColor;
  float kind = floor(aParam.w);
  vec4 mv = viewMatrix * vec4(aCenter, 1.0);
  if (kind > 2.5 && kind < 4.5) {
    // flat on the ground (disc, ring): size is the half extent along world x / z
    vec3 w = aCenter + vec3(position.x * aParam.x, 0.0, position.y * aParam.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  } else {
    if ((kind > 0.5 && kind < 1.5) || kind > 4.5) {
      // flame / light column: anchored at its base, grows upward on screen
      mv.xy += vec2(position.x * aParam.x, (position.y * 0.5 + 0.5) * aParam.y);
    } else {
      mv.xy += position.xy * aParam.xy;
    }
    gl_Position = projectionMatrix * mv;
  }
}`;

const FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying vec4 vParam;
varying vec3 vColor;
void main() {
  float kind = floor(vParam.w);
  float seed = fract(vParam.w) * 10.0;
  vec2 uv = vUv;
  float a = 0.0;
  vec3 col = vColor;
  if (kind < 0.5) {
    // soft disc (dust, smoke, steam, flash)
    float d = length(uv);
    a = 1.0 - smoothstep(0.15, 1.0, d);
    a *= a;
  } else if (kind < 1.5) {
    // flame tongue: 2-octave turbulent lick, hot at base and deep crimson at tip
    float v = uv.y * 0.5 + 0.5;
    float sway = sin(v * 6.0 + uTime * (9.0 + seed * 0.7) + seed * 6.28) * 0.16 * v
               + sin(v * 11.0 - uTime * 14.0 + seed * 3.1) * 0.07 * v;
    float x = uv.x + sway;
    float lick = sin(v * 9.0 - uTime * 12.0 + seed * 13.0) * 0.14 * v
               + sin(x * 7.0 + v * 14.0 - uTime * 16.0 + seed * 5.0) * 0.08;
    float width = (0.92 + lick) * pow(max(1.0 - v, 1e-5), 0.85) * (0.5 + 0.5 * smoothstep(0.0, 0.28, v));
    float d = abs(x) / max(width, 0.001);
    a = (1.0 - smoothstep(0.35, 1.0, d)) * (1.0 - smoothstep(0.82, 1.0, v));
    col = mix(vColor, vec3(vColor.r * 0.72, vColor.g * 0.14, vColor.b * 0.04), smoothstep(0.18, 0.88, v));
  } else if (kind < 2.5) {
    // spark: small dot with a hard bright core
    float d = length(uv);
    a = 1.0 - smoothstep(0.35, 1.0, d);
  } else if (kind < 3.5) {
    // flat ground glow
    float d = length(uv);
    a = pow(max(1.0 - smoothstep(0.0, 1.0, d), 1e-5), 1.6);
  } else if (kind < 4.5) {
    // flat ring: a soft ramp up to a crisp leading edge, like a pressure front
    float d = length(uv);
    a = smoothstep(0.55, 0.9, d) * (1.0 - smoothstep(0.92, 1.0, d));
  } else {
    // vertical light column: bright at its base, fading upward and sideways
    float v = uv.y * 0.5 + 0.5;
    a = (1.0 - smoothstep(0.0, 1.0, abs(uv.x))) * pow(max(1.0 - v, 1e-5), 1.3);
  }
  gl_FragColor = vec4(col, a * vParam.z);
  if (gl_FragColor.a < 0.004) discard;
}`;

/** One instanced billboard batch (a single draw call). */
class ImpactBatch {
  public readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly center: THREE.InstancedBufferAttribute;
  private readonly param: THREE.InstancedBufferAttribute;
  private readonly color: THREE.InstancedBufferAttribute;
  private readonly mat: THREE.ShaderMaterial;
  public count = 0;

  constructor(
    parent: THREE.Object3D,
    name: string,
    public readonly cap: number,
    blending: THREE.Blending,
    renderOrder: number,
    uTime: { value: number }
  ) {
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.center = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.param = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aCenter', this.center);
    this.geo.setAttribute('aParam', this.param);
    this.geo.setAttribute('aColor', this.color);
    this.geo.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uTime },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = renderOrder;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  public get free(): number {
    return this.cap - this.count;
  }

  public begin(): void {
    this.count = 0;
  }

  /** Writes one instance. Returns false (and writes nothing) when the batch is full or the particle is invisible. */
  public add(
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    alpha: number,
    kind: number,
    seed: number,
    r: number,
    g: number,
    b: number
  ): boolean {
    if (this.count >= this.cap || !(alpha > 0.003)) return false;
    const i = this.count++;
    const c = this.center.array as Float32Array;
    const p = this.param.array as Float32Array;
    const k = this.color.array as Float32Array;
    c[i * 3] = x;
    c[i * 3 + 1] = y;
    c[i * 3 + 2] = z;
    p[i * 4] = sx;
    p[i * 4 + 1] = sy;
    p[i * 4 + 2] = alpha > 1 ? 1 : alpha;
    p[i * 4 + 3] = kind + Math.min(0.099, seed * 0.1);
    k[i * 3] = r;
    k[i * 3 + 1] = g;
    k[i * 3 + 2] = b;
    return true;
  }

  public commit(): void {
    const n = this.count;
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      markUsedRange(this.center, n);
      markUsedRange(this.param, n);
      markUsedRange(this.color, n);
    }
  }

  public hide(): void {
    this.count = 0;
    this.geo.instanceCount = 0;
    this.mesh.visible = false;
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Fast start, slow finish: 0 -> 1 with a decreasing slope. Strictly increasing on [0, 1). */
const easeOut = (t: number): number => 1 - (1 - t) * (1 - t);

// ---- colours ---------------------------------------------------------------------------------------------------

/** Packed 0xRRGGBB per colour string seen so far, -1 for a string that is not a hex colour. A handful of strings. */
const hexCache = new Map<string, number>();

function parseHex(s: string): number {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (!m) return -1;
  let h = m[1];
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return parseInt(h, 16);
}

const rgb = { r: 0, g: 0, b: 0 };
/** Stands in for an effect with no colour, so `fxColor` yields its fallback. */
const NO_FX = { color: undefined } as VisualEffect;

/** Sets `rgb` to the effect's colour times `gain` (0..1 channels), or to the fallback when it has none. */
function fxColor(fx: VisualEffect, gain: number, dr: number, dg: number, db: number): void {
  const s = fx.color;
  if (s !== undefined) {
    let v = hexCache.get(s);
    if (v === undefined) {
      v = parseHex(s);
      if (hexCache.size < 128) hexCache.set(s, v);
    }
    if (v >= 0) {
      rgb.r = ((v >> 16) & 255) / 255 * gain;
      rgb.g = ((v >> 8) & 255) / 255 * gain;
      rgb.b = (v & 255) / 255 * gain;
      return;
    }
  }
  rgb.r = dr;
  rgb.g = dg;
  rgb.b = db;
}

// ---- the layer -------------------------------------------------------------------------------------------------

export class ImpactFx implements BattleFxLayer {
  private readonly alpha: ImpactBatch;
  private readonly add: ImpactBatch;
  private readonly uTime = { value: 0 };
  private readonly _pt = { x: 0, y: 0 };
  private tiles: WorldState['tiles'] | null = null;
  private terrain: TerrainMeshCache | null = null;
  /** 0..1 night, and the two factors it drives: smoke gets darker, additive glows get a little stronger. */
  private night = 0;
  private dim = 1;
  private boost = 1;
  private active = false;

  /** Meshes, public so tests (and the perf probe) can read the instance data. */
  public get alphaMesh(): THREE.Mesh {
    return this.alpha.mesh;
  }
  public get addMesh(): THREE.Mesh {
    return this.add.mesh;
  }

  /** What the last frame wrote (for tests / debugging). Particle counts are instances actually written. */
  public lastEffects = 0;
  public lastParticles = 0;
  public lastAlpha = 0;
  public lastAdd = 0;
  public lastDust = 0;
  public lastSparks = 0;
  public lastRings = 0;
  public lastFlashes = 0;
  public lastFlames = 0;

  constructor(root: THREE.Object3D, _scene: THREE.Scene) {
    this.alpha = new ImpactBatch(root, 'battle-impact-fx-alpha', IMPACT_FX_CFG.alphaCap, THREE.NormalBlending, 8, this.uTime);
    this.add = new ImpactBatch(root, 'battle-impact-fx-add', IMPACT_FX_CFG.addCap, THREE.AdditiveBlending, 9, this.uTime);
  }

  public invalidate(): void {
    this.alpha.hide();
    this.add.hide();
    this.active = false;
    this.resetCounters();
  }

  public dispose(): void {
    this.alpha.dispose();
    this.add.dispose();
    this.active = false;
    this.tiles = null;
    this.terrain = null;
  }

  private resetCounters(): void {
    this.lastEffects = 0;
    this.lastParticles = 0;
    this.lastAlpha = 0;
    this.lastAdd = 0;
    this.lastDust = 0;
    this.lastSparks = 0;
    this.lastRings = 0;
    this.lastFlashes = 0;
    this.lastFlames = 0;
  }

  /** Nothing to draw: hide the meshes (once) and return without touching a buffer. */
  private idle(): void {
    if (this.active) {
      this.alpha.hide();
      this.add.hide();
      this.active = false;
    }
    this.resetCounters();
  }

  public update(frame: BattleFxFrame): void {
    if (frame.farLod) {
      this.idle();
      return;
    }
    const live = selectLiveFx(frame.state.effects, frame.camX, frame.camZ, frame.cullR);
    if (live.length === 0) {
      this.idle();
      return;
    }

    this.resetCounters();
    this.tiles = frame.state.tiles;
    this.terrain = frame.mesh;
    this.night = frame.nightFactor < 0 ? 0 : frame.nightFactor > 1 ? 1 : frame.nightFactor;
    this.dim = 1 - 0.65 * this.night;
    this.boost = 1 + 0.35 * this.night;
    this.uTime.value = frame.timeSec;
    this.alpha.begin();
    this.add.begin();

    for (let i = 0; i < live.length; i++) {
      const fx = live[i];
      if (fx.label !== undefined) continue;
      if (!Number.isFinite(fx.x) || !Number.isFinite(fx.y)) continue;
      const before = this.alpha.count + this.add.count;
      this.drawEffect(fx);
      if (this.alpha.count + this.add.count > before) this.lastEffects++;
    }

    this.alpha.commit();
    this.add.commit();
    this.lastAlpha = this.alpha.count;
    this.lastAdd = this.add.count;
    this.lastParticles = this.lastAlpha + this.lastAdd;
    this.active = this.lastParticles > 0;
    this.tiles = null;
    this.terrain = null;
  }

  private drawEffect(fx: VisualEffect): void {
    const progress = effectProgress(fx);
    switch (fx.type) {
      case 'projectile': {
        // the shot flies for the first part of its life and lands after that: the landing plays from the moment it
        // arrives to the end of the effect (sim/war/shotTiming.ts decides where the two meet)
        const end = flightEnd(fx);
        if (progress < end) break;
        this.drawImpact(fx, end < 1 ? (progress - end) / (1 - end) : 1);
        break;
      }
      case 'spark':
        // a melee hit has no flight: its sparks live the effect's whole life
        this.drawImpact(fx, progress);
        break;
      case 'shockwave':
        this.drawShockwave(fx, progress);
        break;
      case 'banner_pulse':
        this.drawBanner(fx, progress);
        break;
      case 'fire_breath':
        this.drawFireCone(fx, progress);
        break;
      case 'steam':
        this.drawSteam(fx, progress);
        break;
      case 'muzzle_smoke':
        this.drawMuzzleSmoke(fx, progress);
        break;
      default:
        break;
    }
  }

  private ground(x: number, z: number): number {
    return terrainSurfaceHeightAt(this.terrain as TerrainMeshCache, this.tiles as WorldState['tiles'], x, z);
  }

  private room(alphaNeed: number, addNeed: number): boolean {
    return this.alpha.free >= alphaNeed && this.add.free >= addNeed;
  }

  // ---- projectile and melee impacts -----------------------------------------------------------------------------

  /**
   * Dust, sparks, ring and flash from `impactSpec`. `p` is how far through the landing it is, 0 (the shot has just
   * arrived) to 1 (gone); the caller works that out, because a shot's landing is only the end of its life while a melee
   * hit's is all of it.
   */
  private drawImpact(fx: VisualEffect, rawP: number): void {
    const spec: ImpactSpec = impactSpec(fx);
    const arcane = spec.flash === 'arcane';
    const alphaNeed = spec.dust + (spec.ring ? 1 : 0);
    const addNeed = spec.sparks + (arcane ? 3 : 0);
    if (alphaNeed + addNeed === 0) return;
    const p = clamp01(rawP);
    if (!this.room(alphaNeed, addNeed)) return;

    // a shot lands at its target; a melee hit (no target) bursts where it is
    const pt = this._pt;
    if (fx.type === 'projectile') impactPoint(fx, pt);
    else {
      pt.x = fx.x;
      pt.y = fx.y;
    }
    const x = pt.x;
    const z = pt.y;
    const gy = this.ground(x, z);
    const e = easeOut(p);
    const id = fx.id;

    // -- dust: a ring of grey-brown puffs bursting outward and up, then falling back and fading
    const n = spec.dust;
    for (let i = 0; i < n; i++) {
      const h1 = fxHash(id, SLOT_DUST + i, 1);
      const h2 = fxHash(id, SLOT_DUST + i, 2);
      const h3 = fxHash(id, SLOT_DUST + i, 3);
      const h4 = fxHash(id, SLOT_DUST + i, 4);
      const ang = ((i + h1 * 0.8) / n) * TAU;
      const reach = (0.16 + 0.26 * h2) * e;
      // up then down (a parabola that is back on the ground at p = 1), plus a slow drift upward
      const lift = 0.03 + (0.1 + 0.16 * h3) * 4 * p * (1 - p) + 0.08 * p;
      const size = (0.055 + 0.04 * h4) * (0.6 + 0.9 * e);
      const a = 0.6 * Math.pow(1 - p, 1.3) * (0.4 + 0.6 * smooth(0, 0.12, p));
      const shade = (0.85 + 0.3 * h4) * this.dim;
      if (this.alpha.add(x + Math.cos(ang) * reach, gy + lift, z + Math.sin(ang) * reach, size, size, a, IMPACT_FX_KIND.disc, h4, 0.5 * shade, 0.43 * shade, 0.35 * shade)) {
        this.lastDust++;
      }
    }

    // -- ground ring (siege shots): a pale ring of dust running out along the ground
    if (spec.ring) {
      const h = fxHash(id, SLOT_RING, 1);
      const r = 0.08 + 0.5 * e;
      const a = 0.5 * Math.pow(1 - p, 1.2);
      if (this.alpha.add(x, gy + IMPACT_FX_CFG.groundLift, z, r, r, a, IMPACT_FX_KIND.flatRing, h, 0.78 * this.dim, 0.7 * this.dim, 0.58 * this.dim)) {
        this.lastRings++;
      }
    }

    // -- sparks: small bright flecks thrown out and dropping again. A melee hit takes its colour from fx.color.
    const ns = spec.sparks;
    if (ns > 0) {
      const hit = fx.type === 'spark';
      // hot white-gold for arrow strikes; a melee hit keeps the colour the combat code gave it
      fxColor(hit ? fx : NO_FX, 1.4, 1.9, 1.35, 0.55);
      const sr = rgb.r;
      const sg = rgb.g;
      const sb = rgb.b;
      for (let i = 0; i < ns; i++) {
        const slot = (hit ? SLOT_HIT : SLOT_SPARK) + i;
        const h1 = fxHash(id, slot, 1);
        const h2 = fxHash(id, slot, 2);
        const h3 = fxHash(id, slot, 3);
        const ang = ((i + h1 * 0.7) / ns) * TAU + h2 * 0.5;
        const reach = (hit ? 0.1 + 0.16 * h2 : 0.07 + 0.12 * h2) * e;
        let lift: number;
        if (hit) {
          // thrown up and out, then dropping below where it started (it is flung from a victim's feet)
          const vy = 0.28 + 0.2 * h3;
          lift = Math.max(0.01, 0.06 + vy * p - 0.42 * p * p);
        } else {
          lift = 0.03 + (0.06 + 0.1 * h3) * 4 * p * (1 - p);
        }
        const size = (0.02 + 0.012 * h3) * (1 - 0.5 * p);
        const a = Math.pow(1 - p, 1.2) * this.boost;
        if (this.add.add(x + Math.cos(ang) * reach, gy + lift, z + Math.sin(ang) * reach, size, size, a, IMPACT_FX_KIND.spark, h3, sr, sg, sb)) {
          this.lastSparks++;
        }
      }
    }

    // -- arcane flash: a short violet-white burst, with a ring-less glow on the ground under it
    if (arcane) {
      const h = fxHash(id, SLOT_FLASH, 1);
      const q = 1 - p;
      let drawn = 0;
      if (this.add.add(x, gy + 0.14, z, 0.1 + 0.22 * e, 0.1 + 0.22 * e, 0.95 * q * q * this.boost, IMPACT_FX_KIND.disc, h, 1.7, 1.5, 2.2)) drawn++;
      if (this.add.add(x, gy + 0.14, z, 0.18 + 0.34 * e, 0.18 + 0.34 * e, 0.6 * Math.pow(q, 1.5) * this.boost, IMPACT_FX_KIND.disc, h, 1.0, 0.4, 1.9)) drawn++;
      if (this.add.add(x, gy + IMPACT_FX_CFG.groundLift, z, 0.25 + 0.35 * e, 0.25 + 0.35 * e, 0.55 * q * this.boost, IMPACT_FX_KIND.flatDisc, h, 0.9, 0.35, 1.7)) drawn++;
      if (drawn > 0) this.lastFlashes++;
    }
  }

  // ---- ground-level effects --------------------------------------------------------------------------------------

  /** An expanding ring on the ground around (x, y), in `fx.color` (gold when it has none). */
  private drawShockwave(fx: VisualEffect, progress: number): void {
    if (!this.room(0, 2)) return;
    const h = fxHash(fx.id, SLOT_SHOCK, 1);
    const gy = this.ground(fx.x, fx.y) + IMPACT_FX_CFG.groundLift;
    const e = easeOut(progress);
    const r = 0.16 + 0.95 * e;
    const q = 1 - progress;
    fxColor(fx, 1.0, 0.99, 0.88, 0.28);
    const cr = rgb.r;
    const cg = rgb.g;
    const cb = rgb.b;
    if (this.add.add(fx.x, gy, fx.y, r, r, 0.85 * Math.pow(q, 1.2) * this.boost, IMPACT_FX_KIND.flatRing, h, cr, cg, cb)) {
      this.lastRings++;
    }
    // a faint fill inside the ring so the blast has body, not just an edge
    this.add.add(fx.x, gy, fx.y, r * 0.85, r * 0.85, 0.28 * q * q * this.boost, IMPACT_FX_KIND.flatDisc, h, cr * 0.9, cg * 0.9, cb * 0.9);
  }

  /** A soft glow column that rises from (x, y) while it fades, in `fx.color`. */
  private drawBanner(fx: VisualEffect, progress: number): void {
    if (!this.room(0, 2)) return;
    const h = fxHash(fx.id, SLOT_BANNER, 1);
    const gy = this.ground(fx.x, fx.y);
    const env = smooth(0, 0.18, progress) * (1 - smooth(0.55, 1, progress));
    fxColor(fx, 1.25, 1.2, 1.1, 0.35);
    const height = 0.25 + 1.05 * easeOut(progress);
    const half = 0.13 + 0.05 * progress;
    this.add.add(fx.x, gy + 0.02, fx.y, half, height, 0.75 * env * this.boost, IMPACT_FX_KIND.ray, h, rgb.r, rgb.g, rgb.b);
    const fill = 0.3 + 0.2 * progress;
    this.add.add(fx.x, gy + IMPACT_FX_CFG.groundLift, fx.y, fill, fill, 0.45 * env * this.boost, IMPACT_FX_KIND.flatDisc, h, rgb.r, rgb.g, rgb.b);
  }

  /**
   * A cone of flames from the breather (x, y), flying a little above the ground, down to the target (x2, y2). The
   * head of the jet runs out to the target in the first quarter of the effect, then the whole cone holds and fades.
   */
  private drawFireCone(fx: VisualEffect, progress: number): void {
    if (fx.x2 === undefined || fx.y2 === undefined) return;
    const n = IMPACT_FX_CFG.fireFlames;
    if (!this.room(0, n * 2)) return;
    const reach = smooth(0, 0.25, progress);
    const env = smooth(0, 0.08, progress) * (1 - smooth(0.55, 1, progress)) * this.boost;
    if (env <= 0) return;
    const ux = fx.x2 - fx.x;
    const uz = fx.y2 - fx.y;
    const len = Math.hypot(ux, uz);
    // unit vector across the cone (any direction when the shot has no length)
    const px = len > 1e-4 ? -uz / len : 0;
    const pz = len > 1e-4 ? ux / len : 1;
    const g0 = this.ground(fx.x, fx.y) + 0.45;
    const g1 = this.ground(fx.x2, fx.y2) + 0.1;
    for (let i = 0; i < n; i++) {
      const h1 = fxHash(fx.id, SLOT_FIRE + i, 1);
      const h2 = fxHash(fx.id, SLOT_FIRE + i, 2);
      const h3 = fxHash(fx.id, SLOT_FIRE + i, 3);
      const h4 = fxHash(fx.id, SLOT_FIRE + i, 4);
      const t = (i + 0.2 + 0.6 * h1) / n;
      // flames appear as the head of the jet passes them
      const head = clamp01((reach * 1.1 - t) / 0.1);
      if (head <= 0) continue;
      const lat = (h2 - 0.5) * 2 * (0.03 + 0.3 * t);
      const x = fx.x + ux * t + px * lat;
      const z = fx.y + uz * t + pz * lat;
      const lineY = g0 + (g1 - g0) * t + (h3 - 0.5) * (0.04 + 0.16 * t);
      // flicker is a function of progress and the flame's own phase: it animates, but never differs between runs
      const flick = 0.85 + 0.2 * Math.sin(progress * 38 + h4 * TAU) + 0.08 * Math.sin(progress * 71 + h1 * TAU);
      const size = (0.05 + 0.2 * t) * (0.8 + 0.4 * h4) * flick;
      const height = size * 1.9;
      const a = 0.85 * env * head;
      const y = lineY - size * 0.7;
      if (this.add.add(x, y, z, size, height, a, IMPACT_FX_KIND.flame, h4, 1.7, 0.5, 0.06)) this.lastFlames++;
      if (this.add.add(x, y, z, size * 0.52, height * 0.62, a, IMPACT_FX_KIND.flame, h3, 2.0, 1.45, 0.45)) this.lastFlames++;
    }
  }

  /** A few grey-white puffs that rise and swell from (x, y), each starting a little after the last. */
  private drawSteam(fx: VisualEffect, progress: number): void {
    const n = IMPACT_FX_CFG.steamPuffs;
    if (!this.room(n, 0)) return;
    const gy = this.ground(fx.x, fx.y);
    const c = 0.95 - 0.35 * this.night;
    for (let i = 0; i < n; i++) {
      const delay = i * 0.18;
      const pp = clamp01((progress - delay) / (1 - delay));
      if (pp <= 0) continue;
      const h1 = fxHash(fx.id, SLOT_STEAM + i, 1);
      const h2 = fxHash(fx.id, SLOT_STEAM + i, 2);
      const x = fx.x + (h1 - 0.5) * 0.16 + pp * 0.05;
      const z = fx.y + (h2 - 0.5) * 0.16;
      const y = gy + 0.08 + 0.55 * easeOut(pp);
      const s = 0.06 + 0.12 * pp;
      const a = 0.55 * smooth(0, 0.2, pp) * (1 - smooth(0.45, 1, pp));
      this.alpha.add(x, y, z, s, s, a, IMPACT_FX_KIND.disc, h1, c * 0.98, c, c * 1.02);
    }
  }

  /** A white puff at a muzzle: it rises, drifts and swells, and lasts the effect's whole life. */
  private drawMuzzleSmoke(fx: VisualEffect, progress: number): void {
    if (!this.room(2, 0)) return;
    const gy = this.ground(fx.x, fx.y);
    const e = easeOut(progress);
    const fadeIn = smooth(0, 0.06, progress);
    const fade = Math.pow(1 - progress, 1.2);
    const c = 0.95 * this.dim;
    const h1 = fxHash(fx.id, SLOT_MUZZLE, 1);
    const h2 = fxHash(fx.id, SLOT_MUZZLE, 2);
    const s = 0.05 + 0.13 * e;
    this.alpha.add(fx.x + (h1 - 0.5) * 0.05 + progress * 0.06, gy + 0.14 + 0.38 * e, fx.y + (h2 - 0.5) * 0.05, s, s, 0.6 * fadeIn * fade, IMPACT_FX_KIND.disc, h1, c, c, c * 1.02);
    // a smaller, lower wisp beside it gives the puff some body
    const h3 = fxHash(fx.id, SLOT_MUZZLE + 1, 1);
    const h4 = fxHash(fx.id, SLOT_MUZZLE + 1, 2);
    const s2 = s * 0.7;
    this.alpha.add(fx.x + (h3 - 0.5) * 0.16, gy + 0.12 + 0.3 * e, fx.y + (h4 - 0.5) * 0.16 + progress * 0.04, s2, s2, 0.42 * fadeIn * fade, IMPACT_FX_KIND.disc, h3, c * 0.96, c * 0.96, c);
  }
}
