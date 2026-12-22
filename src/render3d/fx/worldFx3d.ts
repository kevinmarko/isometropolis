/**
 * True 3D depth-occluded world disaster & miracle FX (`WorldFx3D`):
 *  - Tornadoes (`w.type === 'tornado'`): swirling tapered multi-ring funnel, orbiting 3D debris splinters,
 *    and ground dust vortex ring.
 *  - Meteors (`fx.type === 'meteor'`): incandescent 3D fireball descending from sky to ground with fiery coma
 *    trail, impact shockwave ring, and radial ember burst.
 *  - Lightning (`fx.type === 'lightning'`): jagged multi-segment 3D branching sky-to-ground / chain bolts + flash.
 *  - Miracles & Ground Shockwaves (`faith_mote`, non-battle `shockwave`, `banner_pulse`): rising 3D spiral
 *    sparkles, depth-tested ground shockwaves, and light columns.
 *
 * Zero-idle-cost fast path: when `farLod` is true or nothing is active, all meshes stay hidden (`count = 0`)
 * without touching GPU buffers.
 */
import * as THREE from 'three';
import type { VisualEffect, WeatherCell } from '../../types.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { terrainSurfaceHeightAt } from '../terrainField.ts';
import { effectProgress, fxHash, isWorldFx3D } from './battleFxLogic.ts';
import { hasStarted } from '../../sim/war/shotTiming.ts';
import type { BattleFxFrame, BattleFxLayer } from './battleLayers.ts';

export const WORLD_FX_CFG = {
  tornadoRingCap: 256,
  debrisCap: 384,
  meteorCap: 32,
  trailCap: 512,
  boltSegCap: 384,
  moteCap: 256,
  groundCap: 192,
  beamCap: 64,
  tornadoRings: 18,
  tornadoDebris: 22,
} as const;

const TAU = Math.PI * 2;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut = (t: number): number => 1 - (1 - t) * (1 - t);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const hexCache = new Map<string, number>();
function parseHex(s: string | undefined, dr: number, dg: number, db: number, out: THREE.Color): THREE.Color {
  if (!s) return out.setRGB(dr, dg, db);
  let v = hexCache.get(s);
  if (v === undefined) {
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
    if (m) {
      let h = m[1];
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      v = parseInt(h, 16);
    } else {
      v = -1;
    }
    if (hexCache.size < 128) hexCache.set(s, v);
  }
  if (v < 0) return out.setRGB(dr, dg, db);
  return out.setRGB(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255);
}

const FUNNEL_VERT = /* glsl */ `
attribute float aAlpha;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vViewN;
void main() {
  vUv = uv;
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vViewN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * mv;
}`;

const FUNNEL_FRAG = /* glsl */ `
uniform float uTime;
uniform float uNight;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vViewN;
void main() {
  float swirlA = sin(vUv.x * 18.84955 + uTime * 9.5 + vUv.y * 5.0) * 0.5 + 0.5;
  float swirlB = cos(vUv.x * 12.56637 - uTime * 6.2 + vUv.y * 9.0) * 0.5 + 0.5;
  float swirlBand = swirlA * 0.65 + swirlB * 0.35;
  float band = 0.55 + 0.45 * swirlBand;
  float edge = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
  float rim = pow(clamp(abs(normalize(vViewN).z), 0.0, 1.0), 0.75);
  vec3 col = mix(vec3(0.045, 0.055, 0.075), vec3(0.24, 0.27, 0.31), swirlBand) * mix(1.0, 0.22, uNight);
  float a = vAlpha * band * edge * rim;
  if (a < 0.008) discard;
  gl_FragColor = vec4(col, a);
}`;

const PLASMA_VERT = /* glsl */ `
attribute vec3 aColor;
varying vec3 vColor;
varying vec3 vViewN;
void main() {
  vColor = aColor;
  vViewN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;

const TRAIL_FRAG = /* glsl */ `
varying vec3 vColor;
varying vec3 vViewN;
void main() {
  float soft = pow(clamp(abs(normalize(vViewN).z), 0.0, 1.0), 1.65);
  if (soft < 0.01) discard;
  gl_FragColor = vec4(vColor * soft, soft * 0.85);
}`;

const BOLT_FRAG = /* glsl */ `
varying vec3 vColor;
varying vec3 vViewN;
void main() {
  float soft = pow(clamp(abs(normalize(vViewN).z), 0.0, 1.0), 2.4);
  if (soft < 0.01) discard;
  gl_FragColor = vec4(vColor * soft, soft);
}`;

const SMOKE_PUFF_FRAG = /* glsl */ `
varying vec3 vColor;
varying vec3 vViewN;
void main() {
  float soft = pow(clamp(abs(normalize(vViewN).z), 0.0, 1.0), 1.35);
  if (soft < 0.015) discard;
  gl_FragColor = vec4(vColor, soft * 0.62);
}`;

const GROUND_VERT = /* glsl */ `
attribute vec4 aParam; // alpha, kind (0=ring, 1=disc), unused, unused
attribute vec3 aColor;
varying vec2 vUv;
varying vec4 vParam;
varying vec3 vColor;
void main() {
  vUv = position.xz;
  vParam = aParam;
  vColor = aColor;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;

const GROUND_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec4 vParam;
varying vec3 vColor;
void main() {
  float d = length(vUv);
  float kind = vParam.y;
  float a = kind < 0.5
    ? smoothstep(0.55, 0.88, d) * (1.0 - smoothstep(0.91, 1.0, d))
    : pow(max(1.0 - smoothstep(0.0, 1.0, d), 1e-5), 1.6);
  gl_FragColor = vec4(vColor, a * vParam.x);
  if (gl_FragColor.a < 0.004) discard;
}`;

const BEAM_VERT = /* glsl */ `
attribute float aAlpha;
varying float vY;
varying float vAlpha;
void main() {
  vY = position.y;
  vAlpha = aAlpha;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;

const BEAM_FRAG = /* glsl */ `
varying float vY;
varying float vAlpha;
void main() {
  float a = vAlpha * pow(max(1.0 - vY, 0.0), 1.45);
  if (a < 0.005) discard;
  gl_FragColor = vec4(vec3(1.0, 0.92, 0.55), a);
}`;

export class WorldFx3D implements BattleFxLayer {
  public readonly funnelMesh: THREE.InstancedMesh;
  public readonly debrisMesh: THREE.InstancedMesh;
  public readonly meteorMesh: THREE.InstancedMesh;
  public readonly trailMesh: THREE.InstancedMesh;
  public readonly boltMesh: THREE.InstancedMesh;
  public readonly moteMesh: THREE.InstancedMesh;
  public readonly groundMesh: THREE.InstancedMesh;
  public readonly dustGroundMesh: THREE.InstancedMesh;
  public readonly smokeMesh: THREE.InstancedMesh;
  public readonly beamMesh: THREE.InstancedMesh;

  private readonly funnelAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly trailColorAttr: THREE.InstancedBufferAttribute;
  private readonly boltColorAttr: THREE.InstancedBufferAttribute;
  private readonly smokeColorAttr: THREE.InstancedBufferAttribute;
  private readonly groundParamAttr: THREE.InstancedBufferAttribute;
  private readonly groundColorAttr: THREE.InstancedBufferAttribute;
  private readonly dustParamAttr: THREE.InstancedBufferAttribute;
  private readonly dustColorAttr: THREE.InstancedBufferAttribute;
  private readonly beamAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly funnelTime = { value: 0 };
  private readonly funnelNight = { value: 0 };

  private readonly funnelGeo: THREE.BufferGeometry;
  private readonly debrisGeo: THREE.BufferGeometry;
  private readonly meteorGeo: THREE.BufferGeometry;
  private readonly trailGeo: THREE.BufferGeometry;
  private readonly boltGeo: THREE.BufferGeometry;
  private readonly moteGeo: THREE.BufferGeometry;
  private readonly groundGeo: THREE.BufferGeometry;
  private readonly dustGroundGeo: THREE.BufferGeometry;
  private readonly smokeGeo: THREE.BufferGeometry;
  private readonly beamGeo: THREE.BufferGeometry;

  private readonly funnelMat: THREE.ShaderMaterial;
  private readonly debrisMat: THREE.MeshStandardMaterial;
  private readonly meteorMat: THREE.MeshBasicMaterial;
  private readonly trailMat: THREE.ShaderMaterial;
  private readonly boltMat: THREE.ShaderMaterial;
  private readonly moteMat: THREE.MeshBasicMaterial;
  private readonly groundMat: THREE.ShaderMaterial;
  private readonly dustGroundMat: THREE.ShaderMaterial;
  private readonly smokeMat: THREE.ShaderMaterial;
  private readonly beamMat: THREE.ShaderMaterial;

  private active = false;
  public lastTornadoes = 0;
  public lastWorldFx = 0;

  private readonly _pos = new THREE.Vector3();
  private readonly _posB = new THREE.Vector3();
  private readonly _mid = new THREE.Vector3();
  private readonly _dir = new THREE.Vector3();
  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _quat = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _scale = new THREE.Vector3();
  private readonly _mat = new THREE.Matrix4();
  private readonly _col = new THREE.Color();

  constructor(root: THREE.Object3D, _scene: THREE.Scene) {
    // 1. Tornado funnel rings
    this.funnelGeo = new THREE.CylinderGeometry(1, 0.78, 0.42, 16, 1, true);
    this.funnelAlphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(WORLD_FX_CFG.tornadoRingCap), 1);
    this.funnelAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.funnelGeo.setAttribute('aAlpha', this.funnelAlphaAttr);
    this.funnelMat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.funnelTime, uNight: this.funnelNight },
      vertexShader: FUNNEL_VERT,
      fragmentShader: FUNNEL_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
    });
    this.funnelMesh = this.makeMesh(root, 'world-fx-tornado-funnel', this.funnelGeo, this.funnelMat, WORLD_FX_CFG.tornadoRingCap, 7);

    // 2. Tornado debris
    this.debrisGeo = new THREE.BoxGeometry(0.08, 0.035, 0.055);
    this.debrisMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.1, flatShading: true });
    this.debrisMesh = this.makeMesh(root, 'world-fx-tornado-debris', this.debrisGeo, this.debrisMat, WORLD_FX_CFG.debrisCap, 7, true);

    // 3. Meteor cores
    this.meteorGeo = new THREE.IcosahedronGeometry(0.18, 1);
    this.meteorMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.meteorMesh = this.makeMesh(root, 'world-fx-meteors', this.meteorGeo, this.meteorMat, WORLD_FX_CFG.meteorCap, 9, true);

    // 4. Additive Fresnel plasma trail puffs & embers
    this.trailGeo = new THREE.IcosahedronGeometry(0.11, 1);
    this.trailColorAttr = new THREE.InstancedBufferAttribute(new Float32Array(WORLD_FX_CFG.trailCap * 3), 3);
    this.trailColorAttr.setUsage(THREE.DynamicDrawUsage);
    this.trailGeo.setAttribute('aColor', this.trailColorAttr);
    this.trailMat = new THREE.ShaderMaterial({
      vertexShader: PLASMA_VERT,
      fragmentShader: TRAIL_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
    });
    this.trailMesh = this.makeMesh(root, 'world-fx-trails', this.trailGeo, this.trailMat, WORLD_FX_CFG.trailCap, 9);

    // 5. Soft Fresnel 3D lightning bolt segments
    this.boltGeo = new THREE.BoxGeometry(1, 1, 1);
    this.boltColorAttr = new THREE.InstancedBufferAttribute(new Float32Array(WORLD_FX_CFG.boltSegCap * 3), 3);
    this.boltColorAttr.setUsage(THREE.DynamicDrawUsage);
    this.boltGeo.setAttribute('aColor', this.boltColorAttr);
    this.boltMat = new THREE.ShaderMaterial({
      vertexShader: PLASMA_VERT,
      fragmentShader: BOLT_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
    });
    this.boltMesh = this.makeMesh(root, 'world-fx-lightning', this.boltGeo, this.boltMat, WORLD_FX_CFG.boltSegCap, 10);

    // 6. Faith motes (3D faceted octahedron sparkles)
    this.moteGeo = new THREE.OctahedronGeometry(0.075, 0);
    this.moteMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
    });
    this.moteMesh = this.makeMesh(root, 'world-fx-faith-motes', this.moteGeo, this.moteMat, WORLD_FX_CFG.moteCap, 9, true);

    // 7. Additive ground shockwave rings
    this.groundGeo = new THREE.PlaneGeometry(2, 2);
    this.groundGeo.rotateX(-Math.PI / 2);
    this.groundParamAttr = new THREE.InstancedBufferAttribute(new Float32Array(WORLD_FX_CFG.groundCap * 4), 4);
    this.groundParamAttr.setUsage(THREE.DynamicDrawUsage);
    this.groundColorAttr = new THREE.InstancedBufferAttribute(new Float32Array(WORLD_FX_CFG.groundCap * 3), 3);
    this.groundColorAttr.setUsage(THREE.DynamicDrawUsage);
    this.groundGeo.setAttribute('aParam', this.groundParamAttr);
    this.groundGeo.setAttribute('aColor', this.groundColorAttr);
    this.groundMat = new THREE.ShaderMaterial({
      vertexShader: GROUND_VERT,
      fragmentShader: GROUND_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.groundMesh = this.makeMesh(root, 'world-fx-ground-rings', this.groundGeo, this.groundMat, WORLD_FX_CFG.groundCap, 8);

    // 7B. Normal-blended tornado dust skirt ground layer (earthy non-glowing dirt)
    this.dustGroundGeo = new THREE.PlaneGeometry(2, 2);
    this.dustGroundGeo.rotateX(-Math.PI / 2);
    this.dustParamAttr = new THREE.InstancedBufferAttribute(new Float32Array(WORLD_FX_CFG.groundCap * 4), 4);
    this.dustParamAttr.setUsage(THREE.DynamicDrawUsage);
    this.dustColorAttr = new THREE.InstancedBufferAttribute(new Float32Array(WORLD_FX_CFG.groundCap * 3), 3);
    this.dustColorAttr.setUsage(THREE.DynamicDrawUsage);
    this.dustGroundGeo.setAttribute('aParam', this.dustParamAttr);
    this.dustGroundGeo.setAttribute('aColor', this.dustColorAttr);
    this.dustGroundMat = new THREE.ShaderMaterial({
      vertexShader: GROUND_VERT,
      fragmentShader: GROUND_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
    });
    this.dustGroundMesh = this.makeMesh(root, 'world-fx-tornado-dust', this.dustGroundGeo, this.dustGroundMat, WORLD_FX_CFG.groundCap, 6);

    // 7C. Normal-blended dark-charcoal smoke puffs for meteor tails
    this.smokeGeo = new THREE.IcosahedronGeometry(0.12, 1);
    this.smokeColorAttr = new THREE.InstancedBufferAttribute(new Float32Array(WORLD_FX_CFG.trailCap * 3), 3);
    this.smokeColorAttr.setUsage(THREE.DynamicDrawUsage);
    this.smokeGeo.setAttribute('aColor', this.smokeColorAttr);
    this.smokeMat = new THREE.ShaderMaterial({
      vertexShader: PLASMA_VERT,
      fragmentShader: SMOKE_PUFF_FRAG,
      transparent: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      depthTest: true,
    });
    this.smokeMesh = this.makeMesh(root, 'world-fx-smoke', this.smokeGeo, this.smokeMat, WORLD_FX_CFG.trailCap, 8);

    // 8. Banner pulse light columns
    this.beamGeo = new THREE.CylinderGeometry(0.2, 0.34, 1, 12, 1, true);
    this.beamGeo.translate(0, 0.5, 0);
    this.beamAlphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(WORLD_FX_CFG.beamCap), 1);
    this.beamAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.beamGeo.setAttribute('aAlpha', this.beamAlphaAttr);
    this.beamMat = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.beamMesh = this.makeMesh(root, 'world-fx-beams', this.beamGeo, this.beamMat, WORLD_FX_CFG.beamCap, 9);
  }

  private makeMesh(
    root: THREE.Object3D,
    name: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    cap: number,
    renderOrder: number,
    withColor = false
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, cap);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = renderOrder;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (withColor) {
      mesh.setColorAt(0, this._col.setHex(0xffffff));
      if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    mesh.count = 0;
    mesh.visible = false;
    root.add(mesh);
    return mesh;
  }

  public invalidate(): void {
    this.idle();
  }

  private idle(): void {
    if (this.active) {
      for (const m of [
        this.funnelMesh,
        this.debrisMesh,
        this.meteorMesh,
        this.trailMesh,
        this.boltMesh,
        this.moteMesh,
        this.groundMesh,
        this.dustGroundMesh,
        this.smokeMesh,
        this.beamMesh,
      ]) {
        m.count = 0;
        m.visible = false;
      }
      this.active = false;
    }
    this.lastTornadoes = 0;
    this.lastWorldFx = 0;
  }

  public update(frame: BattleFxFrame): void {
    if (frame.farLod) {
      this.idle();
      return;
    }

    const { state, mesh, timeSec, nightFactor, camX, camZ, cullR } = frame;
    const cull2 = (cullR + 8) * (cullR + 8);
    const fxCull2 = cullR * cullR;
    const tornadoes: WeatherCell[] = [];
    for (let i = 0; i < state.weather.length; i++) {
      const w = state.weather[i];
      if (w.type !== 'tornado' || w.duration <= 0) continue;
      const dx = w.x - camX;
      const dz = w.y - camZ;
      if (dx * dx + dz * dz <= cull2) tornadoes.push(w);
    }

    const fxList: VisualEffect[] = [];
    for (let i = state.effects.length - 1; i >= 0 && fxList.length < 96; i--) {
      const fx = state.effects[i];
      if (!isWorldFx3D(fx) || !hasStarted(fx)) continue;
      const dx = fx.x - camX;
      const dz = fx.y - camZ;
      if (dx * dx + dz * dz <= fxCull2) fxList.push(fx);
    }

    if (tornadoes.length === 0 && fxList.length === 0) {
      this.idle();
      return;
    }

    this.funnelTime.value = timeSec;
    this.funnelNight.value = nightFactor;
    let nFunnel = 0;
    let nDebris = 0;
    let nMeteor = 0;
    let nTrail = 0;
    let nSmoke = 0;
    let nBolt = 0;
    let nMote = 0;
    let nGround = 0;
    let nDustGround = 0;
    let nBeam = 0;

    const funnelAlphas = this.funnelAlphaAttr.array as Float32Array;
    const trailColors = this.trailColorAttr.array as Float32Array;
    const boltColors = this.boltColorAttr.array as Float32Array;
    const smokeColors = this.smokeColorAttr.array as Float32Array;
    const groundParams = this.groundParamAttr.array as Float32Array;
    const groundColors = this.groundColorAttr.array as Float32Array;
    const dustParams = this.dustParamAttr.array as Float32Array;
    const dustColors = this.dustColorAttr.array as Float32Array;
    const beamAlphas = this.beamAlphaAttr.array as Float32Array;
    const boost = 1 + 0.35 * nightFactor;

    const addGround = (x: number, y: number, z: number, r: number, alpha: number, kind: number, cr: number, cg: number, cb: number): void => {
      if (nGround >= WORLD_FX_CFG.groundCap || alpha <= 0.004) return;
      const idx = nGround++;
      this._pos.set(x, y, z);
      this._quat.identity();
      this._scale.set(r, 1, r);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.groundMesh.setMatrixAt(idx, this._mat);
      groundParams[idx * 4] = Math.min(1, alpha);
      groundParams[idx * 4 + 1] = kind;
      groundColors[idx * 3] = cr;
      groundColors[idx * 3 + 1] = cg;
      groundColors[idx * 3 + 2] = cb;
    };

    const addDustGround = (x: number, y: number, z: number, r: number, alpha: number, kind: number, cr: number, cg: number, cb: number): void => {
      if (nDustGround >= WORLD_FX_CFG.groundCap || alpha <= 0.004) return;
      const idx = nDustGround++;
      this._pos.set(x, y, z);
      this._quat.identity();
      this._scale.set(r, 1, r);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.dustGroundMesh.setMatrixAt(idx, this._mat);
      dustParams[idx * 4] = Math.min(1, alpha);
      dustParams[idx * 4 + 1] = kind;
      dustColors[idx * 3] = cr;
      dustColors[idx * 3 + 1] = cg;
      dustColors[idx * 3 + 2] = cb;
    };

    const addBoltSeg = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, thick: number, cr: number, cg: number, cb: number): void => {
      if (nBolt >= WORLD_FX_CFG.boltSegCap) return;
      this._pos.set(ax, ay, az);
      this._posB.set(bx, by, bz);
      this._dir.subVectors(this._posB, this._pos);
      const len = this._dir.length();
      if (len < 1e-4) return;
      this._dir.divideScalar(len);
      this._mid.addVectors(this._pos, this._posB).multiplyScalar(0.5);
      this._quat.setFromUnitVectors(this._up, this._dir);
      this._scale.set(thick, len, thick);
      this._mat.compose(this._mid, this._quat, this._scale);
      const idx = nBolt++;
      this.boltMesh.setMatrixAt(idx, this._mat);
      boltColors[idx * 3] = cr;
      boltColors[idx * 3 + 1] = cg;
      boltColors[idx * 3 + 2] = cb;
    };

    // --- 1. 3D Tornadoes ---
    const tiles = state.tiles;
    for (let ti = 0; ti < tornadoes.length; ti++) {
      const w = tornadoes[ti];
      const gy = terrainSurfaceHeightAt(mesh, tiles, w.x, w.y);
      const fade = smooth(0, 1.4, w.duration) * smooth(0, 0.8, w.maxDuration - w.duration);
      const rings = WORLD_FX_CFG.tornadoRings;
      for (let r = 0; r < rings && nFunnel < WORLD_FX_CFG.tornadoRingCap; r++) {
        const u = r / (rings - 1);
        const h = 0.12 + u * 4.25;
        const rad = 0.12 + Math.pow(u, 1.48) * 1.08;
        const swayX = (Math.sin(timeSec * 2.6 + u * 3.8 + w.id) * 0.7 + Math.sin(timeSec * 5.2 + u * 6.4 + w.id * 1.3) * 0.3) * (0.07 + u * 0.32);
        const swayZ = (Math.cos(timeSec * 2.3 + u * 3.4 + w.id * 1.7) * 0.7 + Math.cos(timeSec * 4.7 + u * 5.8 + w.id * 2.1) * 0.3) * (0.07 + u * 0.32);
        this._pos.set(w.x + swayX, gy + h, w.y + swayZ);
        this._euler.set(Math.sin(timeSec * 3.0 + u) * 0.09, timeSec * (5.2 - u * 2.1) + u * 2.4, Math.cos(timeSec * 2.8 + u) * 0.09, 'YXZ');
        this._quat.setFromEuler(this._euler);
        this._scale.set(rad, 1.18, rad);
        this._mat.compose(this._pos, this._quat, this._scale);
        const idx = nFunnel++;
        this.funnelMesh.setMatrixAt(idx, this._mat);
        funnelAlphas[idx] = (0.72 - u * 0.22) * fade;
      }

      // Orbiting 3D debris splinters (spin faster near the narrow ground base)
      for (let d = 0; d < WORLD_FX_CFG.tornadoDebris && nDebris < WORLD_FX_CFG.debrisCap; d++) {
        const h1 = fxHash(w.id, d, 1);
        const h2 = fxHash(w.id, d, 2);
        const h3 = fxHash(w.id, d, 3);
        const u = (timeSec * (0.3 + h1 * 0.24) + d / WORLD_FX_CFG.tornadoDebris) % 1;
        const h = 0.08 + u * 3.5;
        const rad = (0.16 + Math.pow(u, 1.35) * 1.08) * (0.82 + h2 * 0.48);
        const ang = timeSec * (8.5 - u * 4.0) + d * 1.7;
        const swayX = (Math.sin(timeSec * 2.6 + u * 3.8 + w.id) * 0.7 + Math.sin(timeSec * 5.2 + u * 6.4 + w.id * 1.3) * 0.3) * (0.07 + u * 0.32);
        const swayZ = (Math.cos(timeSec * 2.3 + u * 3.4 + w.id * 1.7) * 0.7 + Math.cos(timeSec * 4.7 + u * 5.8 + w.id * 2.1) * 0.3) * (0.07 + u * 0.32);
        this._pos.set(w.x + swayX + Math.cos(ang) * rad, gy + h, w.y + swayZ + Math.sin(ang) * rad);
        this._euler.set(timeSec * 5.5 + d, ang, timeSec * 4.2 + h2 * 6, 'YXZ');
        this._quat.setFromEuler(this._euler);
        const sc = (0.65 + h2 * 0.85) * fade;
        this._scale.set(sc * (0.8 + h3 * 0.5), sc, sc * (0.75 + h1 * 0.4));
        this._mat.compose(this._pos, this._quat, this._scale);
        const idx = nDebris++;
        this.debrisMesh.setMatrixAt(idx, this._mat);
        if (h3 > 0.68) {
          this.debrisMesh.setColorAt(idx, this._col.setRGB(0.55 + h1 * 0.16, 0.32 + h1 * 0.1, 0.24)); // roof timber/shingle
        } else {
          this.debrisMesh.setColorAt(idx, this._col.setRGB(0.32 + h1 * 0.24, 0.33 + h1 * 0.2, 0.35 + h2 * 0.14));
        }
      }

      // Normal-blended earthy 2-layer swirling dust-cloud skirt at tornado base (never glows)
      const dustNight = 1 - nightFactor * 0.72;
      addDustGround(w.x, gy + 0.04, w.y, 0.76 + Math.sin(timeSec * 5 + w.id) * 0.1, 0.52 * fade, 0, 0.16 * dustNight, 0.14 * dustNight, 0.12 * dustNight);
      addDustGround(w.x, gy + 0.045, w.y, 0.46 + Math.cos(timeSec * 7 + w.id) * 0.06, 0.62 * fade, 1, 0.12 * dustNight, 0.11 * dustNight, 0.10 * dustNight);
    }

    // --- 2. 3D Meteors, Lightning, Faith Motes & Ground Shockwaves ---
    for (let i = 0; i < fxList.length; i++) {
      const fx = fxList[i];
      const p = clamp01(effectProgress(fx));

      if (fx.type === 'meteor') {
        const sx = fx.x2 ?? fx.x - 4;
        const sz = fx.y2 ?? fx.y - 7;
        const gyEnd = terrainSurfaceHeightAt(mesh, tiles, fx.x, fx.y);
        const sy = gyEnd + 6.8;
        const flightP = clamp01(p / 0.74);
        const cx = sx + (fx.x - sx) * flightP;
        const cy = sy + (gyEnd + 0.12 - sy) * flightP;
        const cz = sz + (fx.y - sz) * flightP;
        this._dir.set(fx.x - sx, gyEnd + 0.12 - sy, fx.y - sz);
        if (this._dir.lengthSq() > 1e-6) this._dir.normalize();
        else this._dir.set(0, -1, 0);

        if (p < 0.82 && nMeteor < WORLD_FX_CFG.meteorCap) {
          const coreScale = (1.0 - smooth(0.72, 0.82, p)) * 1.18;
          this._pos.set(cx, cy, cz);
          this._euler.set(timeSec * 8 + fx.id, timeSec * 6, 0, 'YXZ');
          this._quat.setFromEuler(this._euler);
          this._scale.set(coreScale, coreScale, coreScale);
          this._mat.compose(this._pos, this._quat, this._scale);
          const idx = nMeteor++;
          this.meteorMesh.setMatrixAt(idx, this._mat);
          this.meteorMesh.setColorAt(idx, this._col.setRGB(2.6, 1.45, 0.48));

          // Outer fiery coma halo around the core
          if (nTrail < WORLD_FX_CFG.trailCap) {
            const comaS = coreScale * 2.0;
            this._quat.identity();
            this._scale.set(comaS, comaS, comaS);
            this._mat.compose(this._pos, this._quat, this._scale);
            const cIdx = nTrail++;
            this.trailMesh.setMatrixAt(cIdx, this._mat);
            trailColors[cIdx * 3] = 1.15;
            trailColors[cIdx * 3 + 1] = 0.52;
            trailColors[cIdx * 3 + 2] = 0.12;
          }
        }

        // 12-puff velocity-stretched fiery coma -> alpha-blended dark-charcoal smoke tail
        for (let t = 0; t < 12; t++) {
          const backP = Math.max(0, flightP - t * 0.032);
          const jitter = 0.06 + t * 0.014;
          const tx = sx + (fx.x - sx) * backP + (fxHash(fx.id, t, 1) - 0.5) * jitter;
          const ty = sy + (gyEnd + 0.12 - sy) * backP + (fxHash(fx.id, t, 2) - 0.5) * jitter;
          const tz = sz + (fx.y - sz) * backP + (fxHash(fx.id, t, 3) - 0.5) * jitter;
          const uT = t / 11;
          const fade = (1 - uT * 0.82) * (1 - smooth(0.74, 0.96, p));
          const sc = (1.28 - uT * 0.6) * fade;
          if (sc <= 0.04) continue;
          this._pos.set(tx, ty, tz);
          this._quat.setFromUnitVectors(this._up, this._dir);
          this._scale.set(sc * 0.85, sc * 1.9, sc * 0.85);
          this._mat.compose(this._pos, this._quat, this._scale);
          if (t >= 5) {
            if (nSmoke >= WORLD_FX_CFG.trailCap) continue;
            const sIdx = nSmoke++;
            this.smokeMesh.setMatrixAt(sIdx, this._mat);
            const sm = 0.06 * fade;
            smokeColors[sIdx * 3] = sm;
            smokeColors[sIdx * 3 + 1] = 0.05 * fade;
            smokeColors[sIdx * 3 + 2] = 0.055 * fade;
          } else if (nTrail < WORLD_FX_CFG.trailCap) {
            const idx = nTrail++;
            this.trailMesh.setMatrixAt(idx, this._mat);
            const tFire = t / 4;
            trailColors[idx * 3] = (1.15 - tFire * 0.67) * fade;
            trailColors[idx * 3 + 1] = (0.52 - tFire * 0.41) * fade;
            trailColors[idx * 3 + 2] = (0.12 - tFire * 0.10) * fade;
          }
        }

        if (p >= 0.72) {
          const ip = (p - 0.72) / 0.28;
          const ie = easeOut(ip);
          const ieInner = easeOut(clamp01(ip * 1.18 - 0.14));
          const iq = 1 - ip;
          // Double concentric shockwave rings + wide soft impact ground glow pool
          addGround(fx.x, gyEnd + 0.04, fx.y, 0.4 + 2.55 * ie, 0.88 * iq * boost, 0, 1.15, 0.52, 0.16);
          addGround(fx.x, gyEnd + 0.042, fx.y, 0.25 + 1.65 * ieInner, 0.72 * iq * iq * boost, 0, 1.25, 0.68, 0.28);
          addGround(fx.x, gyEnd + 0.04, fx.y, 0.45 + 2.6 * ie, 0.68 * iq * iq * boost, 1, 1.15, 0.58, 0.18);
          for (let s = 0; s < 8 && nTrail < WORLD_FX_CFG.trailCap; s++) {
            const ang = (s / 8) * TAU + fxHash(fx.id, s, 4);
            const reach = (1.3 + (s % 2) * 0.5) * ie;
            const lift = 0.95 * 4 * ip * (1 - ip);
            this._pos.set(fx.x + Math.cos(ang) * reach, gyEnd + 0.1 + lift, fx.y + Math.sin(ang) * reach);
            this._quat.identity();
            const sc = 0.65 * iq;
            this._scale.set(sc, sc, sc);
            this._mat.compose(this._pos, this._quat, this._scale);
            const idx = nTrail++;
            this.trailMesh.setMatrixAt(idx, this._mat);
            trailColors[idx * 3] = 1.15 * iq;
            trailColors[idx * 3 + 1] = 0.52 * iq;
            trailColors[idx * 3 + 2] = 0.12 * iq;
          }
        }
      } else if (fx.type === 'lightning') {
        const gy1 = terrainSurfaceHeightAt(mesh, tiles, fx.x, fx.y);
        const isSkyStrike = fx.x2 !== undefined && fx.y2 !== undefined && Math.abs(fx.x - fx.x2) < 0.05 && (fx.y - fx.y2) >= 4.5;
        const ax = fx.x2 ?? fx.x;
        const az = fx.y2 ?? fx.y;
        const ay = isSkyStrike ? gy1 + 6.4 : terrainSurfaceHeightAt(mesh, tiles, ax, az) + 0.3;
        const flicker = (1 - p) * (0.65 + 0.35 * Math.sin(p * 42 + fx.id));
        const flickerTick = Math.floor(timeSec * 18);
        const col = parseHex(fx.color, 0.72, 0.9, 1.0, this._col);
        const cr = col.r * 1.45 * flicker * boost;
        const cg = col.g * 1.55 * flicker * boost;
        const cb = col.b * 1.85 * flicker * boost;

        const segs = 9;
        let px = ax;
        let py = ay;
        let pz = az;
        for (let k = 1; k <= segs; k++) {
          const t = k / segs;
          const jitter = k === segs ? 0 : 0.4 * (1 - t * 0.35);
          const seed = fx.id + flickerTick * 37;
          const nx = ax + (fx.x - ax) * t + (fxHash(seed, k, 11) - 0.5) * jitter;
          const ny = ay + (gy1 + 0.05 - ay) * t;
          const nz = az + (fx.y - az) * t + (fxHash(seed, k, 12) - 0.5) * jitter;
          const taper = 1 - t * 0.32;
          // Soft Fresnel blue-violet outer corona + crisp white-blue inner core
          addBoltSeg(px, py, pz, nx, ny, nz, 0.095 * (1 - p * 0.4) * taper, cr * 0.42, cg * 0.62, cb * 1.15);
          addBoltSeg(px, py, pz, nx, ny, nz, 0.032 * (1 - p * 0.45) * taper, 1.55 * flicker * boost, 1.65 * flicker * boost, 1.9 * flicker * boost);
          if (k === 2 || k === 4 || k === 6) {
            const bx = nx + (fxHash(seed, k, 15) - 0.5) * 1.05;
            const by = ny - 0.65 - fxHash(seed, k, 16) * 0.6;
            const bz = nz + (fxHash(seed, k, 17) - 0.5) * 1.05;
            addBoltSeg(nx, ny, nz, bx, by, bz, 0.024 * (1 - p * 0.45) * taper, cr * 0.55, cg * 0.72, cb * 1.05);
          }
          px = nx;
          py = ny;
          pz = nz;
        }
        addGround(fx.x, gy1 + 0.04, fx.y, 0.42 + 0.78 * easeOut(p), 0.85 * (1 - p) * boost, 1, cr, cg, cb);
      } else if (fx.type === 'faith_mote') {
        const gy = terrainSurfaceHeightAt(mesh, tiles, fx.x, fx.y);
        const col = parseHex(fx.color, 1.0, 0.88, 0.28, this._col);
        const fade = smooth(0, 0.14, p) * (1 - smooth(0.65, 1, p));
        addGround(fx.x, gy + 0.035, fx.y, 0.48 + 0.14 * Math.sin(timeSec * 5 + fx.id), 0.38 * fade * boost, 1, col.r, col.g, col.b);
        for (let m = 0; m < 5 && nMote < WORLD_FX_CFG.moteCap; m++) {
          const mp = clamp01(p - m * 0.055);
          const ang = mp * 5.6 + (m * TAU) / 5 + fxHash(fx.id, m, 21) * TAU;
          const rad = (0.14 + m * 0.035) * (1 - mp * 0.45);
          const sparkle = 0.68 + 0.32 * Math.sin(timeSec * 14 + m * 2.1 + fx.id);
          this._pos.set(fx.x + Math.cos(ang) * rad, gy + 0.12 + mp * 1.45, fx.y + Math.sin(ang) * rad);
          this._euler.set(timeSec * 3.4 + m, ang, timeSec * 2.6, 'YXZ');
          this._quat.setFromEuler(this._euler);
          const sc = (0.95 - m * 0.1) * fade * (0.85 + 0.25 * sparkle);
          this._scale.set(sc, sc, sc);
          this._mat.compose(this._pos, this._quat, this._scale);
          const idx = nMote++;
          this.moteMesh.setMatrixAt(idx, this._mat);
          const isPearl = m % 2 === 1;
          const mr = (isPearl ? 1.0 : col.r) * 1.5 * fade * sparkle;
          const mg = (isPearl ? 0.96 : col.g) * 1.5 * fade * sparkle;
          const mb = (isPearl ? 0.78 : col.b) * 1.5 * fade * sparkle;
          this.moteMesh.setColorAt(idx, this._col.setRGB(mr, mg, mb));
        }
      } else if (fx.type === 'shockwave' || fx.type === 'banner_pulse') {
        const gy = terrainSurfaceHeightAt(mesh, tiles, fx.x, fx.y);
        const col = parseHex(fx.color, 0.99, 0.88, 0.28, this._col);
        const e = easeOut(p);
        const q = 1 - p;
        const r = 0.22 + 1.45 * e;
        addGround(fx.x, gy + 0.035, fx.y, r, 0.88 * Math.pow(q, 1.15) * boost, 0, col.r, col.g, col.b);
        addGround(fx.x, gy + 0.035, fx.y, r * 0.82, 0.26 * q * q * boost, 1, col.r * 0.9, col.g * 0.9, col.b * 0.9);
        if (fx.type === 'banner_pulse' && nBeam < WORLD_FX_CFG.beamCap) {
          const env = smooth(0, 0.18, p) * (1 - smooth(0.55, 1, p));
          this._pos.set(fx.x, gy + 0.02, fx.y);
          this._quat.identity();
          this._scale.set(0.9 + 0.35 * p, 0.4 + 1.25 * e, 0.9 + 0.35 * p);
          this._mat.compose(this._pos, this._quat, this._scale);
          const idx = nBeam++;
          this.beamMesh.setMatrixAt(idx, this._mat);
          beamAlphas[idx] = 0.65 * env * boost;
        }
      }
    }

    const commitMesh = (m: THREE.InstancedMesh, count: number, withColor: boolean, ...attrs: THREE.InstancedBufferAttribute[]): void => {
      m.count = count;
      m.visible = count > 0;
      if (count > 0) {
        markUsedRange(m.instanceMatrix, count);
        if (withColor && m.instanceColor) markUsedRange(m.instanceColor, count);
        for (const a of attrs) markUsedRange(a, count);
      }
    };

    commitMesh(this.funnelMesh, nFunnel, false, this.funnelAlphaAttr);
    commitMesh(this.debrisMesh, nDebris, true);
    commitMesh(this.meteorMesh, nMeteor, true);
    commitMesh(this.trailMesh, nTrail, false, this.trailColorAttr);
    commitMesh(this.boltMesh, nBolt, false, this.boltColorAttr);
    commitMesh(this.moteMesh, nMote, true);
    commitMesh(this.groundMesh, nGround, false, this.groundParamAttr, this.groundColorAttr);
    commitMesh(this.dustGroundMesh, nDustGround, false, this.dustParamAttr, this.dustColorAttr);
    commitMesh(this.smokeMesh, nSmoke, false, this.smokeColorAttr);
    commitMesh(this.beamMesh, nBeam, false, this.beamAlphaAttr);

    this.active =
      nFunnel + nDebris + nMeteor + nTrail + nSmoke + nBolt + nMote + nGround + nDustGround + nBeam > 0;
    this.lastTornadoes = tornadoes.length;
    this.lastWorldFx = fxList.length;
  }

  public dispose(): void {
    for (const m of [
      this.funnelMesh,
      this.debrisMesh,
      this.meteorMesh,
      this.trailMesh,
      this.boltMesh,
      this.moteMesh,
      this.groundMesh,
      this.dustGroundMesh,
      this.smokeMesh,
      this.beamMesh,
    ]) {
      m.removeFromParent();
      m.dispose();
    }
    this.funnelGeo.dispose();
    this.debrisGeo.dispose();
    this.meteorGeo.dispose();
    this.trailGeo.dispose();
    this.boltGeo.dispose();
    this.moteGeo.dispose();
    this.groundGeo.dispose();
    this.dustGroundGeo.dispose();
    this.smokeGeo.dispose();
    this.beamGeo.dispose();
    this.funnelMat.dispose();
    this.debrisMat.dispose();
    this.meteorMat.dispose();
    this.trailMat.dispose();
    this.boltMat.dispose();
    this.moteMat.dispose();
    this.groundMat.dispose();
    this.dustGroundMat.dispose();
    this.smokeMat.dispose();
    this.beamMat.dispose();
    this.active = false;
  }
}
