/**
 * BattleLight: the short pools of light a shot throws on the ground at night - the flash at a gun's muzzle or a
 * mage's hands, and the glow where a siege stone, shell or cannonball lands. One InstancedMesh of flat additive
 * quads (one draw call, a fixed capacity, no per-frame allocations), the same recipe as `HeadlightPool`. There are no
 * real three.js lights (a dynamic light would force every material in the scene to recompile and cost a lit pass).
 *
 * Timing. A battle effect lives from its spawn (`effectProgress` = 0) to the frame its timer hits 0 (= 1), and the sim
 * deletes it at that moment, so a layer can only draw what happens BEFORE expiry:
 *  - muzzle flash: brightest at the first frame and gone 0.25 s later (a quick quadratic fall-off, like a real flash);
 *  - impact light: a shot ends where it lands, so the glow can only be drawn while the shot is still arriving. It
 *    therefore RISES over the last 0.25 s of the effect's life and peaks at `effectProgress` = 1, the instant the
 *    stone touches down. The frame after that the effect (and the light) is gone; a smoothstep ramp has zero slope at
 *    the peak, so the glow is already near full strength when it ends instead of climbing right up to the cut.
 * The sim keeps no record of an effect after expiry, so there is no after-glow. Adding one would need the layer to
 * remember landing spots by effect id; not done, to keep this layer stateless between frames.
 *
 * Which pool goes where is decided by the pure functions below (`flashIntensity` and its two halves), so the numbers
 * are covered by `battleLight.test.ts` without a renderer. One shot has two light spots (shooter and target), so the
 * layer asks the halves separately and places each at its own position.
 */
import * as THREE from 'three';
import type { ProjectileKind, VisualEffect } from '../../types.ts';
import { terrainSurfaceHeightAt } from '../terrainField.ts';
import { markUsedRange } from '../instanceUpload.ts';
import type { BattleFxFrame, BattleFxLayer } from './battleLayers.ts';
import { MAX_BATTLE_FX, effectProgress, flightEnd, impactPoint, isBattleFx, projectileKindOf, selectLiveFx } from './battleFxLogic.ts';

/** Most pools drawn at once. The brightest win when more flashes than this are live. */
export const BATTLE_LIGHT_CAPACITY = 64;
/** Below this `nightFactor` flashes are invisible against the lit ground: no light, no cost. */
export const MIN_FLASH_NIGHT = 0.05;
/** Length of the muzzle flash, in seconds. */
export const FLASH_WINDOW_SEC = 0.25;
/** Seconds a landing's glow takes to build to its peak once the shot arrives: a pop, not an instant on. */
export const IMPACT_RISE_SEC = 0.03;
/** Seconds after the peak until a landing's glow is gone (quadratic, so most of the light is in the first moments). */
export const IMPACT_GLOW_SEC = 0.4;
/**
 * Pools that overlap share one brightness budget: where several flashes land on the same spot the ground does not get
 * brighter than this, however many there are (without it six landings in a street merged into a floodlight).
 */
export const CROWD_CAP = 1.05;
/** A pool dimmer than this cannot be seen, so it does not take a slot. */
const MIN_POOL_INTENSITY = 0.02;
/** How much of `fx.color` (a hint from the combat code) is mixed into a pool's own colour. */
const HINT_MIX = 0.25;
/** Height of the pool above the ground under it (tiles), clear of the terrain skin. */
const LIFT = 0.03;
/** Half-width (tiles) of the ground samples that tilt a pool onto a slope, and the steepest tilt used. */
const SLOPE_D = 0.75;
const MAX_SLOPE = 1;

interface FlashSpec {
  /** Peak brightness, 0..1 (before the night factor). */
  strength: number;
  /** Radius of the lit disc in tiles at the flash's peak. */
  radius: number;
  r: number;
  g: number;
  b: number;
}

const spec = (strength: number, radius: number, r: number, g: number, b: number): FlashSpec => ({ strength, radius, r, g, b });
// Colours are what the additive pool adds to a dark ground: warm white for powder flashes, orange for what a landing
// stone or ball lights up (fire, dust), violet for magic.
const MUZZLE_CANNON = spec(0.85, 1.7, 1, 0.86, 0.58);
const MUZZLE_SHELL = spec(0.85, 1.8, 1, 0.86, 0.58);
const MUZZLE_BOLT = spec(0.45, 1.1, 1, 0.84, 0.6);
const MUZZLE_SPELL = spec(0.75, 1.5, 0.66, 0.42, 1);
/** The Age IV rail rifle's puff (`muzzle_smoke`): a small, pale flash. */
const MUZZLE_RIFLE = spec(0.5, 1.2, 1, 0.9, 0.7);
const IMPACT_STONE = spec(0.55, 1.5, 1, 0.55, 0.22);
const IMPACT_SHELL = spec(0.65, 1.8, 1, 0.6, 0.26);
const IMPACT_CANNON = spec(0.6, 1.7, 1, 0.6, 0.26);
// A siege shot's landing also spawns a shockwave at the same spot (sim/units.ts), and the two pools add up, so the
// shockwave's own light is much weaker than a shell's. A lone blast (a sapper, a behemoth's stomp) is still lit.
const IMPACT_SHOCKWAVE = spec(0.3, 1.3, 1, 0.58, 0.24);

// Exhaustive over `ProjectileKind` on purpose: a new kind must decide whether it flashes.
const MUZZLE_BY_KIND: Record<ProjectileKind, FlashSpec | null> = {
  arrow: null,
  bolt: MUZZLE_BOLT,
  stone: null,
  shell: MUZZLE_SHELL,
  spell: MUZZLE_SPELL,
  cannonball: MUZZLE_CANNON,
};
const IMPACT_BY_KIND: Record<ProjectileKind, FlashSpec | null> = {
  arrow: null,
  bolt: null,
  stone: IMPACT_STONE,
  shell: IMPACT_SHELL,
  spell: null,
  cannonball: IMPACT_CANNON,
};

/** The flash at the shooter's end of an effect, or null when this effect has none. */
function muzzleSpecOf(fx: VisualEffect): FlashSpec | null {
  if (!isBattleFx(fx)) return null;
  const kind = projectileKindOf(fx);
  if (kind) return MUZZLE_BY_KIND[kind];
  return fx.type === 'muzzle_smoke' ? MUZZLE_RIFLE : null;
}

/** The glow at the target end of an effect, or null when this effect has none. */
function impactSpecOf(fx: VisualEffect): FlashSpec | null {
  if (!isBattleFx(fx)) return null;
  const kind = projectileKindOf(fx);
  if (kind) return IMPACT_BY_KIND[kind];
  return fx.type === 'shockwave' ? IMPACT_SHOCKWAVE : null;
}

/** `nightFactor` as a flash multiplier: 0 below `MIN_FLASH_NIGHT` (and for NaN), else the factor itself, at most 1. */
function nightScale(nightFactor: number): number {
  if (!(nightFactor >= MIN_FLASH_NIGHT)) return 0;
  return nightFactor > 1 ? 1 : nightFactor;
}

/** 1 at the first frame, 0 once `FLASH_WINDOW_SEC` have passed; quadratic, so most of the light is in the first frames. */
function muzzleShape(fx: VisualEffect, t01: number): number {
  if (!(fx.maxTimer > 0)) return 0;
  const t = t01 > 0 ? (t01 < 1 ? t01 : 1) : 0;
  const x = 1 - (t * fx.maxTimer) / FLASH_WINDOW_SEC;
  return x > 0 ? x * x : 0;
}

/**
 * The glow of a landing, 0..1: nothing while the shot is still in the air, a quick rise (`IMPACT_RISE_SEC`) when it
 * arrives, then a quadratic fade over `IMPACT_GLOW_SEC`. A shot lands at `flightEnd` of its life (the sim adds the
 * landing time to the flight, see sim/war/shotTiming.ts); a shockwave is a blast at its target from its first frame.
 */
function impactShape(fx: VisualEffect, t01: number): number {
  if (!(fx.maxTimer > 0)) return 0;
  const t = t01 > 0 ? (t01 < 1 ? t01 : 1) : 0;
  const landedAt = projectileKindOf(fx) ? flightEnd(fx) : 0;
  const sinceLanding = (t - landedAt) * fx.maxTimer; // seconds
  if (sinceLanding < 0) return 0;
  const rise = sinceLanding >= IMPACT_RISE_SEC ? 1 : sinceLanding / IMPACT_RISE_SEC;
  const fall = 1 - sinceLanding / IMPACT_GLOW_SEC;
  if (fall <= 0) return 0;
  return rise * rise * (3 - 2 * rise) * fall * fall;
}

/** Light at the shooter's end, 0..1: the muzzle flash of a cannon, shell, bolt, spell or rifle puff. */
export function muzzleFlashIntensity(fx: VisualEffect, nightFactor: number, t01: number): number {
  const s = muzzleSpecOf(fx);
  return s ? s.strength * nightScale(nightFactor) * muzzleShape(fx, t01) : 0;
}

/** Light at the target end, 0..1: where a stone, shell, cannonball or shockwave lands. Peaks as the shot arrives, then fades. */
export function impactFlashIntensity(fx: VisualEffect, nightFactor: number, t01: number): number {
  const s = impactSpecOf(fx);
  return s ? s.strength * nightScale(nightFactor) * impactShape(fx, t01) : 0;
}

/**
 * How much light a battle effect throws on the ground right now, 0..1 (the stronger of its two spots: the muzzle at
 * the shooter, the impact at the target). `t01` is `effectProgress(fx)`. 0 by day, for arrows, and for anything that
 * is not a battle effect.
 */
export function flashIntensity(fx: VisualEffect, nightFactor: number, t01: number): number {
  return Math.max(muzzleFlashIntensity(fx, nightFactor, t01), impactFlashIntensity(fx, nightFactor, t01));
}

const MAX_CANDIDATES = MAX_BATTLE_FX * 2;

/** Packed 0xRRGGBB of a `#rgb` / `#rrggbb` string, -1 for anything else. Cached: the combat code reuses a few colours. */
const hintCache = new Map<string, number>();
function hintColor(color: string | undefined): number {
  if (!color) return -1;
  let v = hintCache.get(color);
  if (v === undefined) {
    v = -1;
    if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)) {
      const hex = color.length === 4 ? color[1] + color[1] + color[2] + color[2] + color[3] + color[3] : color.slice(1);
      v = parseInt(hex, 16);
    }
    if (hintCache.size >= 64) hintCache.clear();
    hintCache.set(color, v);
  }
  return v;
}

const IMPACT_SCRATCH = { x: 0, y: 0 };

// Sorting scratch for the over-capacity case (see `BattleLight.update`).
let sortKey: Float32Array = new Float32Array(0);
const byBrightness = (a: number, b: number): number => sortKey[b] - sortKey[a] || a - b;

export class BattleLight implements BattleFxLayer {
  public readonly mesh: THREE.InstancedMesh;
  private readonly glow: THREE.InstancedBufferAttribute;
  private readonly matArr: Float32Array;
  private readonly glowArr: Float32Array;
  private readonly live: VisualEffect[] = [];
  // One slot per light spot found this frame (a shot can have two); parallel arrays, no objects.
  private readonly cX = new Float32Array(MAX_CANDIDATES);
  private readonly cZ = new Float32Array(MAX_CANDIDATES);
  private readonly cLevel = new Float32Array(MAX_CANDIDATES);
  private readonly cShape = new Float32Array(MAX_CANDIDATES);
  /** Level after the crowd cap (see `CROWD_CAP`): what is actually drawn. */
  private readonly cEff = new Float32Array(MAX_CANDIDATES);
  private readonly cHint = new Int32Array(MAX_CANDIDATES);
  private readonly cMuzzle = new Uint8Array(MAX_CANDIDATES);
  private readonly cSpec: (FlashSpec | null)[] = new Array<FlashSpec | null>(MAX_CANDIDATES).fill(null);
  private readonly order: number[] = [];
  private pools = 0;
  private muzzlePools = 0;
  private impactPools = 0;
  private found = 0;
  private disposed = false;

  constructor(root: THREE.Object3D, _scene: THREE.Scene) {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    this.glow = new THREE.InstancedBufferAttribute(new Float32Array(BATTLE_LIGHT_CAPACITY * 3), 3);
    this.glow.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aGlow', this.glow);
    const mat = new THREE.ShaderMaterial({
      vertexShader: `
attribute vec3 aGlow;
varying vec2 vP;
varying vec3 vGlow;
void main() {
  vP = position.xz * 2.0;
  vGlow = aGlow;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`,
      // aGlow is the pool's colour times its brightness. A wide soft skirt plus a tight white-hot core.
      fragmentShader: `
varying vec2 vP;
varying vec3 vGlow;
void main() {
  float a = max(0.0, 1.0 - dot(vP, vP));
  float skirt = a * a;
  float core = skirt * skirt * a;
  float peak = max(vGlow.r, max(vGlow.g, vGlow.b));
  vec3 col = vGlow * (skirt * 0.62) + (vGlow * 0.5 + vec3(peak * 0.5)) * core;
  gl_FragColor = vec4(col, 1.0);
}`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, BATTLE_LIGHT_CAPACITY);
    this.mesh.name = 'battle-light-pools';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.matArr = this.mesh.instanceMatrix.array as Float32Array;
    this.glowArr = this.glow.array as Float32Array;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 2;
    root.add(this.mesh);
  }

  /** Pools drawn by the last `update` (0 by day, in the far view, or with nothing flashing). */
  public get lastPools(): number {
    return this.pools;
  }
  /** Of those, the flashes at a shooter. */
  public get lastMuzzlePools(): number {
    return this.muzzlePools;
  }
  /** Of those, the glows at a landing. */
  public get lastImpactPools(): number {
    return this.impactPools;
  }
  /** Light spots found by the last `update` before the capacity cut (the dimmest are dropped above it). */
  public get lastCandidates(): number {
    return this.found;
  }

  update(frame: BattleFxFrame): void {
    const effects = frame.state.effects;
    if (this.disposed || frame.farLod || !(frame.nightFactor >= MIN_FLASH_NIGHT) || effects.length === 0) {
      this.hide();
      return;
    }
    const live = selectLiveFx(effects, frame.camX, frame.camZ, frame.cullR, this.live);
    let n = 0;
    for (let i = 0; i < live.length; i++) {
      const fx = live[i];
      const t01 = effectProgress(fx);
      const m = muzzleSpecOf(fx);
      if (m) {
        const shape = muzzleShape(fx, t01);
        const level = m.strength * nightScale(frame.nightFactor) * shape;
        if (level >= MIN_POOL_INTENSITY) {
          this.cX[n] = fx.x;
          this.cZ[n] = fx.y;
          this.cLevel[n] = level;
          this.cShape[n] = shape;
          this.cHint[n] = hintColor(fx.color);
          this.cMuzzle[n] = 1;
          this.cSpec[n] = m;
          n++;
        }
      }
      const im = impactSpecOf(fx);
      if (im) {
        const shape = impactShape(fx, t01);
        const level = im.strength * nightScale(frame.nightFactor) * shape;
        if (level >= MIN_POOL_INTENSITY) {
          const p = impactPoint(fx, IMPACT_SCRATCH);
          this.cX[n] = p.x;
          this.cZ[n] = p.y;
          this.cLevel[n] = level;
          this.cShape[n] = shape;
          this.cHint[n] = hintColor(fx.color);
          this.cMuzzle[n] = 0;
          this.cSpec[n] = im;
          n++;
        }
      }
    }
    this.found = n;
    if (n === 0) {
      this.hide();
      return;
    }

    // More light spots than slots: keep the brightest (a fresh muzzle or a landing beats a fading flash), ties newest
    // first. Only paid when a battle is bigger than the capacity.
    const over = n > BATTLE_LIGHT_CAPACITY;
    if (over) {
      const order = this.order;
      order.length = n;
      for (let i = 0; i < n; i++) order[i] = i;
      sortKey = this.cLevel;
      order.sort(byBrightness);
    }
    const count = over ? BATTLE_LIGHT_CAPACITY : n;
    this.shareBrightness(count, over);
    let muzzle = 0;
    for (let k = 0; k < count; k++) {
      const c = over ? this.order[k] : k;
      if (this.cMuzzle[c] === 1) muzzle++;
      this.writePool(frame, k, c);
    }
    this.pools = count;
    this.muzzlePools = muzzle;
    this.impactPools = count - muzzle;
    const mesh = this.mesh;
    mesh.count = count;
    mesh.visible = true;
    markUsedRange(mesh.instanceMatrix, count);
    markUsedRange(this.glow, count);
  }

  /**
   * Sets `cEff` for the `count` pools about to be drawn: a pool's own level, scaled down so that it plus the pools
   * lapping over it (each counted by how much of the two discs overlap) stay within `CROWD_CAP`. A lone pool is
   * untouched. At most 64 pools, so the pairwise pass is a few thousand operations.
   */
  private shareBrightness(count: number, over: boolean): void {
    for (let a = 0; a < count; a++) {
      const ca = over ? this.order[a] : a;
      const ra = (this.cSpec[ca] as FlashSpec).radius;
      let others = 0;
      for (let b = 0; b < count; b++) {
        if (b === a) continue;
        const cb = over ? this.order[b] : b;
        const reach = ra + (this.cSpec[cb] as FlashSpec).radius;
        const d = Math.hypot(this.cX[ca] - this.cX[cb], this.cZ[ca] - this.cZ[cb]);
        if (d < reach) others += this.cLevel[cb] * (1 - d / reach);
      }
      const level = this.cLevel[ca];
      const total = level + others;
      this.cEff[ca] = total > CROWD_CAP ? level * (CROWD_CAP / total) : level;
    }
  }

  /** Writes candidate `c` as instance `i`: a flat quad lying on the ground (tilted to the slope) with its colour. */
  private writePool(frame: BattleFxFrame, i: number, c: number): void {
    const s = this.cSpec[c] as FlashSpec;
    const x = this.cX[c];
    const z = this.cZ[c];
    const tiles = frame.state.tiles;
    const mesh = frame.mesh;
    const h = terrainSurfaceHeightAt(mesh, tiles, x, z);
    let sx = (terrainSurfaceHeightAt(mesh, tiles, x + SLOPE_D, z) - terrainSurfaceHeightAt(mesh, tiles, x - SLOPE_D, z)) / (2 * SLOPE_D);
    let sz = (terrainSurfaceHeightAt(mesh, tiles, x, z + SLOPE_D) - terrainSurfaceHeightAt(mesh, tiles, x, z - SLOPE_D)) / (2 * SLOPE_D);
    sx = sx > MAX_SLOPE ? MAX_SLOPE : sx < -MAX_SLOPE ? -MAX_SLOPE : sx;
    sz = sz > MAX_SLOPE ? MAX_SLOPE : sz < -MAX_SLOPE ? -MAX_SLOPE : sz;
    // The pool swells a little as the flash builds (impact) or fades (muzzle) so it reads as light, not a decal.
    const diameter = 2 * s.radius * (0.75 + 0.25 * this.cShape[c]);
    const m = this.matArr;
    const o = i * 16;
    // Columns: x axis along the slope in x, up, z axis along the slope in z, position.
    m[o] = diameter;
    m[o + 1] = sx * diameter;
    m[o + 2] = 0;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = 1;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = 0;
    m[o + 9] = sz * diameter;
    m[o + 10] = diameter;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = h + LIFT;
    m[o + 14] = z;
    m[o + 15] = 1;

    let r = s.r;
    let g = s.g;
    let b = s.b;
    const hint = this.cHint[c];
    if (hint >= 0) {
      r += (((hint >> 16) & 255) / 255 - r) * HINT_MIX;
      g += (((hint >> 8) & 255) / 255 - g) * HINT_MIX;
      b += ((hint & 255) / 255 - b) * HINT_MIX;
    }
    const level = this.cEff[c];
    const q = i * 3;
    this.glowArr[q] = r * level;
    this.glowArr[q + 1] = g * level;
    this.glowArr[q + 2] = b * level;
  }

  /** Nothing to draw: hide the mesh and leave the GPU buffers alone. */
  private hide(): void {
    this.pools = 0;
    this.muzzlePools = 0;
    this.impactPools = 0;
    this.found = 0;
    const mesh = this.mesh;
    if (mesh.visible || mesh.count !== 0) {
      mesh.visible = false;
      mesh.count = 0;
    }
  }

  invalidate(): void {
    this.hide();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.hide();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
