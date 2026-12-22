/**
 * Emergency visuals for `state.incidents` (sim/incidents.ts): animated fires on burning commercial / industrial
 * buildings, the fire engine's water jet, and the blue-and-red alarm, caution tape and fleeing suspect of a crime.
 *
 * Everything is drawn from two instanced billboard batches (1 draw call each, no per-flame meshes):
 *  - `alpha`: smoke, steam, water droplets and mist, tape (normal blending, drawn first)
 *  - `add`: flames, embers, fire glow, alarm beacons and rings (additive blending, drawn over the smoke)
 * A particle is one instance: world centre, size, alpha, shape kind and colour. The CPU rewrites the used prefix of the
 * instance buffers each frame (a few hundred instances at most); with no incidents `update` returns before touching
 * anything and both meshes are hidden, so the layer costs nothing.
 *
 * The suspect reuses the pedestrian archetype through the dynamic layer's emitter (dark hooded-style coat, backpack
 * look as the loot bag), so it shares the people pool, shader and shadows.
 *
 * What an incident draws (phase, severity, footprint) is decided by the pure functions in `incidentFxLogic.ts`.
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import type { CityIncident, UnitAgent } from '../../types.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { terrainSurfaceHeightAt } from '../terrainField.ts';
import { INCIDENT_RESOLVED_LINGER_SEC } from '../../sim/incidents.ts';
import { FreshFireHold, pendingBuildingHits } from '../../sim/war/hitHold.ts';
import { measureTopY } from '../inspectHighlight.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { LOOK_BACKPACK, packPersonTint } from './peopleLook.ts';
import type { DynamicEmitter } from './types.ts';
import {
  type Frontage,
  type SuspectPose,
  type Vec3,
  MAX_FLAMES,
  MAX_INCIDENT_FX,
  MIST_PUFFS,
  SPRAY_DROPS,
  beaconRedPhase,
  chooseFrontage,
  clampDt,
  crimeFade,
  easeIntensity,
  emberCountAt,
  fireIntensity,
  flameCountAt,
  flameSize,
  fxHash,
  isSpraying,
  nearestFootprintPoint,
  slotWeight,
  smokeCountAt,
  smokeIntensity,
  sprayArcHeight,
  sprayPoint,
  steamCount,
  steamIntensity,
  suspectPose,
  // [feat-budget-emergency]
  blackoutFlicker,
  planHazardFx,
  // [/feat-budget-emergency]
} from './incidentFxLogic.ts';

/** Particle shapes (the integer part of the `kind` channel; the fraction carries a per-particle seed). */
export const FX_KIND = { disc: 0, flame: 1, ember: 2, flatDisc: 3, flatRing: 4, tape: 5, ray: 6 } as const;

export const INCIDENT_FX_CFG = {
  /** Instance capacity of the two batches. */
  alphaCap: 1100,
  addCap: 1300,
  /** Seconds between height re-measures for a building whose geometry was not built yet. */
  remeasureSec: 0.8,
  /** Per-incident smoke puff loop and rise. */
  smokePeriod: 5.5,
  steamPeriod: 3.4,
};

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
  if (kind > 2.5 && kind < 5.5) {
    // flat on the ground: size is the half extent along world x / z
    vec3 w = aCenter + vec3(position.x * aParam.x, 0.0, position.y * aParam.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  } else {
    if ((kind > 0.5 && kind < 1.5) || kind > 5.5) {
      // flame / ray: anchored at its base, grows upward on screen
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
    // soft disc (smoke, steam, droplets, glow)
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
    // ember: small bright dot with a hard core
    float d = length(uv);
    a = 1.0 - smoothstep(0.35, 1.0, d);
  } else if (kind < 3.5) {
    float d = length(uv);
    a = pow(max(1.0 - smoothstep(0.0, 1.0, d), 1e-5), 1.6);
  } else if (kind < 4.5) {
    // rounded-square ring that matches the footprint
    vec2 a4 = uv * uv;
    a4 *= a4;
    float d = pow(max(a4.x + a4.y, 1e-5), 0.25);
    a = smoothstep(0.80, 0.90, d) * (1.0 - smoothstep(0.93, 1.0, d));
  } else if (kind < 5.5) {
    // caution tape: diagonal yellow / black stripes
    float along = uv.x * vParam.x + uv.y * vParam.y;
    float across = vParam.x > vParam.y ? uv.y : uv.x;
    float s = step(0.5, fract((along + across * 0.06) * 8.0));
    col = mix(vec3(0.015), vec3(0.86, 0.62, 0.02), s);
    a = 1.0 - smoothstep(0.85, 1.0, abs(across));
  } else {
    // vertical light ray: bright at its base, fading upward and sideways
    float v = uv.y * 0.5 + 0.5;
    a = (1.0 - smoothstep(0.0, 1.0, abs(uv.x))) * (1.0 - v) * (1.0 - v);
  }
  gl_FragColor = vec4(col, a * vParam.z);
  if (gl_FragColor.a < 0.004) discard;
}`;

/** One instanced billboard batch (a single draw call). */
class ParticleBatch {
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
    private readonly cap: number,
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

  public begin(): void {
    this.count = 0;
  }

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
  ): void {
    if (this.count >= this.cap || alpha <= 0.003) return;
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

interface IncidentInfo {
  base: number;
  top: number;
  measured: boolean;
  lastMeasureSec: number;
  frontage: Frontage;
  tries: number;
  /** Where the responder stood while it was on scene (fallback if its unit is gone before the suspect is boarded). */
  lastResponder: { x: number; z: number } | null;
  /** Smoothed flame / smoke strengths (eased toward the phase targets so severity steps and burn-down do not pop). */
  fi: number;
  si: number;
  lastSec: number;
  /** Render time at which an escaped crime was first seen resolved (-1 until then). */
  escapeAt: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Coat of the suspect (near black hoodie), tint packed for the people shader: skin 3, hair 0, backpack look. */
const SUSPECT_TINT = packPersonTint(0x20242c, 3, 0, LOOK_BACKPACK);

export class IncidentFx {
  private readonly alpha: ParticleBatch;
  private readonly add: ParticleBatch;
  private readonly uTime = { value: 0 };
  private readonly info = new Map<number, IncidentInfo>();
  /** Fires a shell started stay out of the picture until the shell lands (the sim starts them when it is fired). */
  private readonly fireHold = new FreshFireHold();
  private readonly responders = new Map<number, { x: number; z: number }>();
  private readonly visible: CityIncident[] = [];
  private readonly _a: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly _b: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly _p: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly _pose: SuspectPose = { x: 0, z: 0, hx: 0, hz: 1, swing: 0, scale: 1 };
  private lastTiles: unknown = null;
  private wasActive = false;
  /** Incidents drawn last frame and particles written (for tests / debugging). */
  public lastIncidents = 0;
  public lastParticles = 0;

  constructor(parent: THREE.Object3D, private readonly sceneRoot: THREE.Object3D) {
    this.alpha = new ParticleBatch(parent, 'dynamic-incident-fx-alpha', INCIDENT_FX_CFG.alphaCap, THREE.NormalBlending, 6, this.uTime);
    this.add = new ParticleBatch(parent, 'dynamic-incident-fx-add', INCIDENT_FX_CFG.addCap, THREE.AdditiveBlending, 7, this.uTime);
  }

  public invalidate(): void {
    this.info.clear();
    this.lastTiles = null;
  }

  private infoFor(state: WorldState, inc: CityIncident, timeSec: number): IncidentInfo {
    let f = this.info.get(inc.id);
    if (!f) {
      f = {
        base: 0,
        top: 0.5,
        measured: false,
        lastMeasureSec: -Infinity,
        frontage: chooseFrontage(state.tiles, inc),
        tries: 0,
        lastResponder: null,
        fi: inc.kind === 'fire' && !(inc.phase === 'active' && inc.severity === 1) ? fireIntensity(inc) : 0,
        si: inc.kind === 'fire' && !(inc.phase === 'active' && inc.severity === 1) ? smokeIntensity(inc) : 0,
        lastSec: timeSec,
        escapeAt: -1,
      };
      this.info.set(inc.id, f);
    }
    if (!f.measured && f.tries < 6 && timeSec - f.lastMeasureSec >= INCIDENT_FX_CFG.remeasureSec) {
      f.lastMeasureSec = timeSec;
      f.tries++;
      const m = measureTopY(this.sceneRoot, { x: inc.x, z: inc.y, w: inc.w, d: inc.h });
      // measureTopY falls back to (0.4, 0) when no chunk geometry covers the footprint yet
      if (!(m.top === 0.4 && m.base === 0) || f.tries >= 6) {
        f.base = m.base;
        f.top = Math.max(m.base + 0.25, m.top);
        f.measured = true;
      }
    }
    return f;
  }

  public update(
    state: WorldState,
    mesh: TerrainMeshCache,
    timeSec: number,
    nightFactor: number,
    tx: number,
    tz: number,
    cullR: number,
    emitter: DynamicEmitter
  ): void {
    const incidents = state.incidents ?? [];
    if (cullR <= 0) {
      if (this.wasActive) {
        this.alpha.hide();
        this.add.hide();
        this.info.clear();
        this.wasActive = false;
        this.lastIncidents = 0;
        this.lastParticles = 0;
      }
      this.fireHold.clear();
      return;
    }
    if (this.lastTiles !== state.tiles) {
      this.lastTiles = state.tiles;
      this.info.clear();
      this.fireHold.clear();
    }

    // Visible incidents (within the cull radius), nearest first when over the cap
    const vis = this.visible;
    vis.length = 0;
    const cull2 = (cullR + 4) * (cullR + 4);
    const inAir = pendingBuildingHits(state.effects);
    for (let i = 0; i < incidents.length; i++) {
      const inc = incidents[i];
      const dx = inc.x + inc.w / 2 - tx;
      const dz = inc.y + inc.h / 2 - tz;
      if (dx * dx + dz * dz > cull2) continue;
      if (inc.kind === 'fire' && this.fireHold.hidden(inc.id, inc.x, inc.y, inAir, timeSec)) continue;
      vis.push(inc);
    }
    if (this.fireHold.size > incidents.length + 8) {
      const live = new Set<number>();
      for (const inc of incidents) live.add(inc.id);
      this.fireHold.prune(live);
    }
    if (vis.length > MAX_INCIDENT_FX) {
      vis.sort((a, b) => (a.x - tx) ** 2 + (a.y - tz) ** 2 - ((b.x - tx) ** 2 + (b.y - tz) ** 2));
      vis.length = MAX_INCIDENT_FX;
    }
    this.lastIncidents = vis.length;
    const tiles = state.tiles;
    // Collect flooded coastal/inland tiles within camera cull radius so standing surge/rain puddles render even without an active incident entry.
    const floodedCoords: number[] = [];
    if (tiles && tiles.length > 0) {
      const rTiles = Math.min(28, Math.ceil(cullR));
      const h = tiles.length;
      const w = tiles[0]?.length ?? 0;
      const x0 = Math.max(0, Math.floor(tx - rTiles));
      const x1 = Math.min(w - 1, Math.ceil(tx + rTiles));
      const z0 = Math.max(0, Math.floor(tz - rTiles));
      const z1 = Math.min(h - 1, Math.ceil(tz + rTiles));
      for (let z = z0; z <= z1 && floodedCoords.length < 192; z++) {
        const row = tiles[z];
        if (!row) continue;
        for (let x = x0; x <= x1 && floodedCoords.length < 192; x++) {
          const tile = row[x];
          if (tile && (tile.floodTimer ?? 0) > 0) {
            floodedCoords.push(x, z);
          }
        }
      }
    }
    if (vis.length === 0 && floodedCoords.length === 0) {
      if (this.wasActive) {
        this.alpha.hide();
        this.add.hide();
        this.wasActive = false;
      }
      this.lastParticles = 0;
      return;
    }
    this.wasActive = true;
    this.uTime.value = timeSec;

    // Forget cached heights of incidents that are gone
    if (this.info.size > incidents.length + 8) {
      const live = new Set<number>();
      for (const inc of incidents) live.add(inc.id);
      for (const id of this.info.keys()) if (!live.has(id)) this.info.delete(id);
    }

    // Where each responder (fire engine / police car) is, from one scan of the units
    const resp = this.responders;
    resp.clear();
    let wantResp = 0;
    for (const inc of vis) if ((inc.holdingResponderId ?? inc.responderId) !== undefined) wantResp++;
    if (wantResp > 0) {
      const units = state.units;
      for (let i = 0; i < units.length && resp.size < wantResp; i++) {
        const u = units[i] as UnitAgent;
        if (
          u.role !== 'fire_engine' &&
          u.role !== 'police_car' &&
          // [feat-budget-emergency]
          u.role !== 'medic_cart' &&
          u.role !== 'repair_crew'
          // [/feat-budget-emergency]
        )
          continue;
        for (let k = 0; k < vis.length; k++) {
          if ((vis[k].holdingResponderId ?? vis[k].responderId) === u.id) {
            resp.set(u.id, { x: u.x, z: u.y });
            break;
          }
        }
      }
    }

    this.alpha.begin();
    this.add.begin();
    for (let fi = 0; fi < floodedCoords.length; fi += 2) {
      const fxTile = floodedCoords[fi];
      const fzTile = floodedCoords[fi + 1];
      const tile = tiles[fzTile]?.[fxTile];
      if (!tile) continue;
      const depthK = Math.min(1, 0.38 + (tile.floodTimer ?? 1) * 0.14);
      const cx = fxTile + 0.5;
      const cz = fzTile + 0.5;
      const gy = terrainSurfaceHeightAt(mesh, tiles, cx, cz);
      const wr = 0.18 * (1 - nightFactor) + 0.11 * nightFactor;
      const wg = 0.44 * (1 - nightFactor) + 0.33 * nightFactor;
      const wb = 0.58 * (1 - nightFactor) + 0.65 * nightFactor;
      this.alpha.add(cx, gy + 0.028, cz, 0.56, 0.56, 0.52 * depthK, FX_KIND.flatDisc, (fxTile + fzTile) * 0.17, wr, wg, wb);
      const rPh = (timeSec * 0.4 + fxHash(fxTile * 131 + fzTile, 1, 71)) % 1;
      const rRad = 0.14 + 0.34 * rPh;
      this.add.add(cx, gy + 0.033, cz, rRad, rRad, (0.28 + 0.24 * nightFactor) * depthK * (1 - rPh), FX_KIND.flatRing, 0, 0.52, 0.82, 1.15);
    }
    for (let n = 0; n < vis.length; n++) {
      const inc = vis[n];
      const info = this.infoFor(state, inc, timeSec);
      const rid = inc.holdingResponderId ?? inc.responderId;
      let responder = rid !== undefined ? (resp.get(rid) ?? null) : null;
      // Remember the car only once it is parked at the scene (an en-route position is useless later)
      if (responder && inc.phase === 'on_scene') info.lastResponder = { x: responder.x, z: responder.z };
      else if (!responder && inc.phase !== 'active' && !inc.escaped) responder = info.lastResponder;
      const offscreen = timeSec - info.lastSec > 1;
      const dt = clampDt(info.lastSec, timeSec);
      info.lastSec = timeSec;
      if (inc.kind === 'fire') {
        const ft = fireIntensity(inc);
        const st = smokeIntensity(inc);
        if (offscreen) {
          info.fi = ft;
          info.si = st;
        } else {
          info.fi = easeIntensity(info.fi, ft, dt);
          info.si = easeIntensity(info.si, st, dt);
        }
        if (inc.phase === 'resolved') {
          // the sim drops the record after its linger (sim seconds): be fully out by then, whatever the speed
          const cap = clamp01(1 - (inc.resolvedSec ?? 0) / INCIDENT_RESOLVED_LINGER_SEC);
          if (info.fi > cap) info.fi = cap;
          if (info.si > cap) info.si = cap;
        }
      } else if (inc.phase === 'resolved' && inc.escaped && info.escapeAt < 0) {
        info.escapeAt = timeSec - (inc.resolvedSec ?? 0);
      }
      // [feat-budget-emergency]
      const hazardPlan = planHazardFx(inc);
      if (hazardPlan) {
        this.drawHazard(inc, info, hazardPlan, timeSec, nightFactor, mesh, tiles);
        continue;
      }
      // [/feat-budget-emergency]
      if (inc.kind === 'fire') this.drawFire(inc, info, timeSec, nightFactor, responder, mesh, tiles);
      else this.drawCrime(inc, info, timeSec, nightFactor, responder, mesh, tiles, emitter);
    }
    this.alpha.commit();
    this.add.commit();
    this.lastParticles = this.alpha.count + this.add.count;
  }

  // ---- fire ---------------------------------------------------------------------------------------------------

  private drawFire(
    inc: CityIncident,
    info: IncidentInfo,
    t: number,
    nf: number,
    responder: { x: number; z: number } | null,
    mesh: TerrainMeshCache,
    tiles: WorldState['tiles']
  ): void {
    const { alpha, add } = this;
    const cx = inc.x + inc.w / 2;
    const cz = inc.y + inc.h / 2;
    const { base, top } = info;
    const area = Math.max(1, inc.w * inc.h);
    const lotK = 0.8 + 0.3 * Math.sqrt(area);
    const fi = info.fi;

    // -- flames: tongues on the roof and along the outer walls, each a base-anchored teardrop (outer + hot core)
    const nFlamesF = flameCountAt(inc.w, inc.h, fi);
    const nFlames = Math.ceil(nFlamesF);
    const fs = flameSize(inc);
    const roofLevel = top;
    for (let i = 0; i < nFlames; i++) {
      const slotW = slotWeight(i, nFlamesF);
      const h1 = fxHash(inc.id, i, 1);
      const h2 = fxHash(inc.id, i, 2);
      const h3 = fxHash(inc.id, i, 3);
      const h4 = fxHash(inc.id, i, 4);
      let x: number;
      let z: number;
      let y: number;
      if (i % 3 === 2) {
        // wall flame just outside the facade, lower than the roof (visible from whichever side the camera sees)
        const side = Math.floor(h3 * 4);
        const along = 0.1 + 0.8 * h1;
        const out = 0.07;
        x = side === 1 ? inc.x + inc.w + out : side === 3 ? inc.x - out : inc.x + inc.w * along;
        z = side === 0 ? inc.y + inc.h + out : side === 2 ? inc.y - out : inc.y + inc.h * along;
        y = base + (roofLevel - base) * (0.25 + 0.55 * h2);
      } else {
        x = inc.x + inc.w * (0.12 + 0.76 * h1);
        z = inc.y + inc.h * (0.12 + 0.76 * h2);
        y = roofLevel - 0.03;
      }
      const flick =
        0.82 + 0.2 * Math.sin(t * (7 + 5 * h3) + h4 * 6.28) + 0.1 * Math.sin(t * 19 + h1 * 6.28);
      const grow = 0.55 + 0.45 * fi;
      const w = fs * flick * grow * (0.8 + 0.4 * h4) * (0.6 + 0.4 * slotW);
      const hgt = w * (1.9 + 0.5 * Math.sin(t * 11 + h2 * 6.28));
      const a = 0.92 * smooth(0, 0.12, fi * 1.2 - (i / MAX_FLAMES) * 0.1 + 0.05) * slotW;
      add.add(x, y, z, w, hgt, a, FX_KIND.flame, h4, 1.7, 0.5, 0.06);
      add.add(x, y, z, w * 0.52, hgt * 0.62, a, FX_KIND.flame, h3, 2.0, 1.45, 0.45);
    }

    // -- glow: a billboard halo over the roof and a firelight pool on the ground (both stronger at night)
    if (fi > 0.02) {
      const flick = 0.85 + 0.15 * Math.sin(t * 13 + inc.id) + 0.08 * Math.sin(t * 29 + inc.id * 2);
      const gy = terrainSurfaceHeightAt(mesh, tiles, cx, cz) + 0.02;
      add.add(cx, gy, cz, inc.w / 2 + 1.5 + 0.5 * inc.severity, inc.h / 2 + 1.5 + 0.5 * inc.severity, (0.1 + 0.34 * nf) * fi * flick, FX_KIND.flatDisc, 0, 1.6, 0.45, 0.08);
      add.add(cx, (base + top) * 0.5 + 0.1, cz, (0.55 + 0.3 * inc.severity) * lotK, (0.55 + 0.3 * inc.severity) * lotK, (0.07 + 0.2 * nf) * fi * flick, FX_KIND.disc, 0, 1.5, 0.4, 0.07);
    }

    // -- embers rising from the roof
    const nEmbersF = emberCountAt(fi);
    const nEmbers = Math.ceil(nEmbersF);
    for (let i = 0; i < nEmbers; i++) {
      const h1 = fxHash(inc.id, i, 11);
      const h2 = fxHash(inc.id, i, 12);
      const h3 = fxHash(inc.id, i, 13);
      const ph = (t * (0.35 + 0.35 * h3) + h1) % 1;
      const x = inc.x + inc.w * (0.1 + 0.8 * h2) + Math.sin(t * 2.3 + h1 * 9) * 0.1 * ph + ph * 0.28;
      const z = inc.y + inc.h * (0.1 + 0.8 * fxHash(inc.id, i, 14)) + Math.cos(t * 1.9 + h2 * 9) * 0.1 * ph + ph * 0.14;
      const y = roofLevel + ph * (0.6 + 0.5 * inc.severity);
      const s = 0.02 + 0.014 * h3;
      add.add(x, y, z, s, s, (1 - ph) * (0.6 + 0.4 * Math.sin(t * 24 + i * 3) * Math.sin(t * 24 + i * 3)) * clamp01(fi * 1.6) * slotWeight(i, nEmbersF), FX_KIND.ember, h1, 2.2, 0.85, 0.2);
    }

    // -- dark smoke column
    const si = info.si;
    const nSmokeF = smokeCountAt(si);
    const nSmoke = Math.ceil(nSmokeF);
    const colH = 0.95 + 0.5 * inc.severity;
    for (let i = 0; i < nSmoke; i++) {
      const h1 = fxHash(inc.id, i, 21);
      const h2 = fxHash(inc.id, i, 22);
      const ph = (t / INCIDENT_FX_CFG.smokePeriod + i * 0.382 + h1) % 1;
      const x = cx + (h1 - 0.5) * 0.5 * inc.w + ph * 0.42 + Math.sin(ph * 6 + h2 * 6) * 0.05;
      const z = cz + (h2 - 0.5) * 0.5 * inc.h + ph * 0.22;
      const y = roofLevel + 0.05 + ph * colH;
      const s = (0.2 + 0.4 * ph) * lotK * (0.85 + 0.3 * h2);
      const a = 0.62 * clamp01(si * 1.3) * smooth(0, 0.1, ph) * (1 - smooth(0.5, 1, ph)) * slotWeight(i, nSmokeF);
      // charcoal grey; lit orange from below near the fire at night
      const dark = 0.07 + 0.06 * (1 - nf);
      const glow = (1 - ph) * nf * 0.16;
      alpha.add(x, y, z, s, s, a, FX_KIND.disc, h2, dark + glow, dark + glow * 0.35, dark);
    }

    // -- steam: pale puffs once water hits
    const nSteam = steamCount(inc);
    const sti = steamIntensity(inc);
    const sd = 0.95 - 0.35 * nf;
    for (let i = 0; i < nSteam; i++) {
      const h1 = fxHash(inc.id, i, 31);
      const h2 = fxHash(inc.id, i, 32);
      const ph = (t / INCIDENT_FX_CFG.steamPeriod + i / nSteam + h2) % 1;
      const x = inc.x + inc.w * (0.1 + 0.8 * h1) + ph * 0.18;
      const z = inc.y + inc.h * (0.1 + 0.8 * h2) + ph * 0.1;
      const y = roofLevel + 0.02 + ph * 0.75;
      const s = (0.16 + 0.34 * ph) * lotK;
      const a = 0.55 * sti * smooth(0, 0.15, ph) * (1 - smooth(0.4, 1, ph));
      alpha.add(x, y, z, s, s, a, FX_KIND.disc, h1, sd, sd, sd * 1.02);
    }

    // -- multi-stage burn-down collapse burst: fireball flash + ground shockwave + central ash mushroom + embers
    if (inc.phase === 'resolved' && inc.burnedDown) {
      const ph = clamp01((inc.resolvedSec ?? 0) / INCIDENT_RESOLVED_LINGER_SEC);
      const baseY = terrainSurfaceHeightAt(mesh, tiles, cx, cz);
      const spread = Math.pow(ph, 0.6);
      const fade = 1 - smooth(0.35, 1, ph);
      const nr = 1 - 0.78 * nf;
      const ng = 1 - 0.75 * nf;
      const nb = 1 - 0.66 * nf;
      if (ph < 0.28) {
        const flashA = 0.85 * (1 - smooth(0.05, 0.28, ph));
        const fs = (0.28 + 0.36 * ph) * lotK;
        add.add(cx, baseY + 0.14, cz, fs, fs, flashA, FX_KIND.disc, 0.1, 1.95, 0.68, 0.12);
        add.add(cx, baseY + 0.22, cz, fs * 0.75, fs * 0.75, flashA * 0.8, FX_KIND.disc, 0.4, 2.0, 1.15, 0.32);
      }
      alpha.add(cx, baseY + 0.026, cz, (0.25 + 0.95 * spread) * lotK, (0.25 + 0.95 * spread) * lotK, 0.55 * fade, FX_KIND.flatDisc, 0.2, 0.28 * nr, 0.25 * ng, 0.22 * nb);
      for (let i = 0; i < 4; i++) {
        const h1 = fxHash(inc.id, i, 63);
        const x = cx + (h1 - 0.5) * 0.24 * lotK;
        const z = cz + (fxHash(inc.id, i, 64) - 0.5) * 0.24 * lotK;
        const y = baseY + 0.12 + spread * (0.85 + 0.3 * h1);
        const s = (0.24 + 0.36 * spread) * lotK;
        alpha.add(x, y, z, s, s, 0.68 * fade, FX_KIND.disc, h1, 0.18 * nr, 0.17 * ng, 0.16 * nb);
      }
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + fxHash(inc.id, i, 61) * 0.4;
        const dist = (0.16 + 0.58 * spread) * lotK;
        const x = cx + Math.cos(ang) * dist;
        const z = cz + Math.sin(ang) * dist;
        const y = baseY + 0.08 + spread * 0.48 + (i % 2) * 0.14 * ph;
        const s = (0.22 + 0.4 * spread) * lotK;
        const g = 0.22 + 0.08 * (i % 2);
        alpha.add(x, y, z, s, s, 0.64 * fade, FX_KIND.disc, i * 0.1, g * nr, g * 0.92 * ng, g * 0.86 * nb);
      }
      for (let i = 0; i < 12; i++) {
        const h1 = fxHash(inc.id, i, 65);
        const h2 = fxHash(inc.id, i, 66);
        const ang = h1 * Math.PI * 2;
        const rad = (0.12 + 0.5 * ph) * lotK * (0.6 + 0.4 * h2);
        const x = cx + Math.cos(ang) * rad;
        const z = cz + Math.sin(ang) * rad;
        const y = baseY + 0.1 + Math.sin(ph * Math.PI * 0.85) * (0.75 + 0.6 * h2);
        add.add(x, y, z, 0.032, 0.032, (1 - ph) * 0.95, FX_KIND.ember, h1, 2.15, 0.85, 0.2);
      }
    }

    // -- the fire engine's water jet and the mist where it lands
    if (isSpraying(inc) && responder) this.drawSpray(inc, info, t, nf, responder, mesh, tiles);
  }

  private drawSpray(
    inc: CityIncident,
    info: IncidentInfo,
    t: number,
    nf: number,
    responder: { x: number; z: number },
    mesh: TerrainMeshCache,
    tiles: WorldState['tiles']
  ): void {
    const a = this._a;
    const b = this._b;
    const p = this._p;
    a.x = responder.x;
    a.z = responder.z;
    a.y = terrainSurfaceHeightAt(mesh, tiles, responder.x, responder.z) + 0.15;
    const tgt = nearestFootprintPoint(inc, responder.x, responder.z);
    b.x = tgt.x;
    b.z = tgt.z;
    b.y = info.base + Math.max(0.2, Math.min(0.75, (info.top - info.base) * 0.62));
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const arc = sprayArcHeight(dist);
    // sideways unit vector for the droplet spread
    const dx = (b.x - a.x) / Math.max(0.05, dist);
    const dz = (b.z - a.z) / Math.max(0.05, dist);
    const day = 1 - 0.38 * nf;
    for (let i = 0; i < SPRAY_DROPS; i++) {
      const h1 = fxHash(inc.id, i, 41);
      const ph = (t * 1.55 + i / SPRAY_DROPS) % 1;
      sprayPoint(a, b, ph, arc, p);
      const spread = (h1 - 0.5) * 0.05 * ph;
      const x = p.x - dz * spread;
      const z = p.z + dx * spread;
      const s = 0.05 + 0.03 * ph;
      this.alpha.add(x, p.y + (h1 - 0.5) * 0.02 * ph, z, s, s, 0.95 * smooth(0, 0.06, ph), FX_KIND.disc, h1, 0.55 * day, 0.82 * day, 1.0 * day);
    }
    for (let i = 0; i < MIST_PUFFS; i++) {
      const h1 = fxHash(inc.id, i, 51);
      const h2 = fxHash(inc.id, i, 52);
      const ph = (t * 0.95 + i / MIST_PUFFS + h2) % 1;
      const s = 0.1 + 0.26 * ph;
      this.alpha.add(b.x + (h1 - 0.5) * 0.22, b.y + ph * 0.3, b.z + (h2 - 0.5) * 0.22, s, s, 0.42 * (1 - ph), FX_KIND.disc, h1, 0.8 * day, 0.92 * day, 1.0 * day);
    }
  }

  // ---- crime --------------------------------------------------------------------------------------------------

  private drawCrime(
    inc: CityIncident,
    info: IncidentInfo,
    t: number,
    nf: number,
    responder: { x: number; z: number } | null,
    mesh: TerrainMeshCache,
    tiles: WorldState['tiles'],
    emitter: DynamicEmitter
  ): void {
    const cx = inc.x + inc.w / 2;
    const cz = inc.y + inc.h / 2;
    const fade = crimeFade(inc);
    const onScene = inc.phase === 'on_scene';
    const gy = terrainSurfaceHeightAt(mesh, tiles, cx, cz);

    // -- alarm beacon above the roof: red and blue lamps alternate (steady blue-ish and slower once police are there)
    if (inc.phase !== 'resolved') {
      const red = onScene ? Math.sin(t * 5.2 + inc.id) > 0.55 : beaconRedPhase(t, inc.id);
      const k = onScene ? 0.6 : 1;
      // Additive light on a pale roof washes out to yellow, so the lamp itself is a solid red / blue disc in the
      // normal-blend batch and only a faint halo is additive.
      const r = red ? 1.0 : 0.1;
      const g = red ? 0.04 : 0.28;
      const b = red ? 0.05 : 1.0;
      const y = info.top + 0.34;
      this.alpha.add(cx, y, cz, 0.17, 0.17, 0.95 * k, FX_KIND.disc, 0, red ? 0.95 : 0.15, red ? 0.08 : 0.35, red ? 0.1 : 1.0);
      this.add.add(cx, y, cz, 0.22, 0.22, 0.85 * k, FX_KIND.disc, 0, r, g, b);
      this.add.add(cx, y, cz, 0.5 + 0.08 * inc.severity, 0.5 + 0.08 * inc.severity, (0.14 + 0.08 * nf) * k, FX_KIND.disc, 0, r, g, b);
      this.add.add(cx, info.top + 0.02, cz, 0.06, 1.2, 0.4 * k, FX_KIND.ray, 0, r, g, b);
      // ground ring around the lot, same colour
      this.add.add(cx, gy + 0.03, cz, inc.w / 2 + 0.34, inc.h / 2 + 0.34, (0.38 + 0.2 * nf) * k, FX_KIND.flatRing, 0, r, g, b);
      this.add.add(cx, gy + 0.025, cz, inc.w / 2 + 0.3, inc.h / 2 + 0.3, (0.12 + 0.12 * nf) * k, FX_KIND.flatDisc, 0, r * 0.5, g * 0.5, b * 0.5);
    }

    // -- caution tape strips around the lot
    const ty = gy + 0.05;
    const hw = inc.w / 2 + 0.26;
    const hh = inc.h / 2 + 0.26;
    const ta = 0.95 * fade;
    this.alpha.add(cx, ty, inc.y - 0.26, hw, 0.05, ta, FX_KIND.tape, 0, 1, 1, 1);
    this.alpha.add(cx, ty, inc.y + inc.h + 0.26, hw, 0.05, ta, FX_KIND.tape, 0, 1, 1, 1);
    this.alpha.add(inc.x - 0.26, ty, cz, 0.05, hh, ta, FX_KIND.tape, 0, 1, 1, 1);
    this.alpha.add(inc.x + inc.w + 0.26, ty, cz, 0.05, hh, ta, FX_KIND.tape, 0, 1, 1, 1);

    // -- the suspect (a person from the people pool), running, held, or being taken away
    const pose = suspectPose(inc, info.frontage, t, responder, this._pose, info.escapeAt >= 0 ? info.escapeAt : undefined);
    if (pose.scale > 0.02) {
      const y = terrainSurfaceHeightAt(mesh, tiles, pose.x, pose.z) + 0.014;
      emitter.emitVehicle('pedestrian', pose.x, y, pose.z, pose.hx, 0, pose.hz, SUSPECT_TINT, pose.scale, pose.swing);
    }
    // a flashing light on the scene while held (the police car has its own light bar)
    if (onScene && responder) {
      const red = Math.sin(t * 11 + inc.id) > 0;
      this.add.add(responder.x, terrainSurfaceHeightAt(mesh, tiles, responder.x, responder.z) + 0.2, responder.z, 0.16, 0.16, 0.8, FX_KIND.disc, 0, red ? 2.4 : 0.25, red ? 0.12 : 0.55, red ? 0.12 : 2.5);
    }
  }

  // [feat-budget-emergency]
  // ---- civic hazards (flood, blackout, medical) -------------------------------------------------------------------

  private drawHazard(
    inc: CityIncident,
    info: IncidentInfo,
    plan: NonNullable<ReturnType<typeof planHazardFx>>,
    t: number,
    nf: number,
    mesh: TerrainMeshCache,
    tiles: WorldState['tiles']
  ): void {
    const cx = inc.x + inc.w / 2;
    const cz = inc.y + inc.h / 2;
    const gy = terrainSurfaceHeightAt(mesh, tiles, cx, cz);
    const k = plan.intensity;
    if (plan.kind === 'flood') {
      // [review-fix] Water tint over the lot and the street in front: a wide shallow sheet and a deeper core, a blue-tinted
      // light on the ground at night (the sheet alone vanished into the dark), then clearly visible ripples.
      if (plan.patch) {
        const wr = 0.2 * (1 - nf) + 0.12 * nf;
        const wg = 0.45 * (1 - nf) + 0.34 * nf;
        const wb = 0.58 * (1 - nf) + 0.66 * nf;
        const sheet = Math.min(0.92, 0.55 + 0.3 * nf);
        this.alpha.add(cx, gy + 0.03, cz, inc.w / 2 + 0.95, inc.h / 2 + 0.95, sheet * k, FX_KIND.flatDisc, 0, wr, wg, wb);
        this.alpha.add(cx, gy + 0.033, cz, inc.w / 2 + 0.45, inc.h / 2 + 0.45, Math.min(0.9, 0.46 + 0.3 * nf) * k, FX_KIND.flatDisc, 0.3, wr * 0.6, wg * 0.8, wb * 0.95);
        if (nf > 0.05) {
          this.add.add(cx, gy + 0.036, cz, inc.w / 2 + 1.25, inc.h / 2 + 1.25, (0.05 + 0.38 * nf) * k, FX_KIND.flatDisc, 0.6, 0.16, 0.5, 1.25);
        }
      }
      for (let i = 0; i < plan.ripples; i++) {
        const ph = (t * 0.45 + i / 4 + fxHash(inc.id, i, 71)) % 1;
        const ox = (fxHash(inc.id, i, 72) - 0.5) * inc.w;
        const oz = (fxHash(inc.id, i, 73) - 0.5) * inc.h;
        const r = 0.15 + 0.75 * ph;
        this.add.add(cx + ox, gy + 0.04, cz + oz, r, r, (0.4 + 0.3 * nf) * k * (1 - ph), FX_KIND.flatRing, 0, 0.55, 0.85, 1.2);
      }
      return;
    }
    if (plan.kind === 'blackout') {
      // [review-fix] Darkness over the block (much stronger at night, when the lights should be on), lights that stutter
      // back, sparks at the blown transformer, and a bright amber work lamp that throws a warm pool on the street so
      // the dead block reads at night: dark pool + a lit crew spot.
      if (plan.patch) {
        this.alpha.add(cx, gy + 0.04, cz, inc.w / 2 + 1.6, inc.h / 2 + 1.6, Math.min(0.85, 0.3 + 0.55 * nf) * k, FX_KIND.flatDisc, 0, 0.01, 0.012, 0.03);
        this.alpha.add(cx, gy + 0.042, cz, inc.w / 2 + 0.7, inc.h / 2 + 0.7, Math.min(0.85, 0.2 + 0.5 * nf) * k, FX_KIND.flatDisc, 0.4, 0.0, 0.0, 0.015);
        const fl = blackoutFlicker(t, inc.id);
        if (fl > 0) {
          this.add.add(cx, (info.base + info.top) * 0.5, cz, 0.45 * (inc.w + inc.h) * 0.5, 0.35, (0.08 + 0.3 * nf) * fl * k, FX_KIND.disc, 0, 1.6, 1.25, 0.6);
        }
      }
      const sx = inc.x + inc.w - 0.15;
      const sz = inc.y + inc.h - 0.15;
      for (let i = 0; i < plan.sparks; i++) {
        const h1 = fxHash(inc.id, i, 81);
        const ph = (t * 2.3 + h1) % 1;
        const y = info.top + 0.05 + ph * 0.25;
        const spx = sx + (h1 - 0.5) * 0.2 * ph;
        const spz = sz + (fxHash(inc.id, i, 82) - 0.5) * 0.2 * ph;
        this.add.add(spx, y, spz, 0.055, 0.055, (1 - ph) * 0.95, FX_KIND.ember, h1, 2.4, 2.1, 1.2);
        this.add.add(spx, y, spz, 0.16, 0.16, (1 - ph) * (0.25 + 0.3 * nf), FX_KIND.disc, 0, 1.6, 1.0, 0.3);
      }
      if (inc.phase !== 'resolved') {
        // amber work lamp: the crew's job marker, with a warm pool on the ground and a halo
        const on = Math.sin(t * 7 + inc.id) > 0;
        const lamp = on ? 1 : 0.35;
        this.add.add(sx, info.top + 0.22, sz, 0.26, 0.26, 0.85 * lamp, FX_KIND.disc, 0, 2.2, 1.3, 0.2);
        this.add.add(sx, info.top + 0.22, sz, 0.1, 0.1, 0.95 * lamp, FX_KIND.ember, 0.2, 2.6, 1.9, 0.7);
        this.add.add(inc.x + inc.w - 0.1, gy + 0.045, inc.y + inc.h + 0.15, 1.0, 1.0, (0.08 + 0.3 * nf) * (0.55 + 0.45 * lamp), FX_KIND.flatDisc, 0, 1.5, 0.82, 0.22);
      }
      return;
    }
    // medical: a small hovering marker (white disc, red cross, soft red glow) and a red ring on the ground
    if (!plan.marker) return;
    const y = info.top + 0.32 + 0.04 * Math.sin(t * 3 + inc.id);
    const pulse = 0.75 + 0.25 * Math.sin(t * 6 + inc.id);
    this.alpha.add(cx, y, cz, 0.15, 0.15, 0.92 * k, FX_KIND.disc, 0, 0.97, 0.97, 0.97);
    this.alpha.add(cx, y, cz, 0.11, 0.032, 0.95 * k, FX_KIND.disc, 0, 0.88, 0.08, 0.1);
    this.alpha.add(cx, y, cz, 0.032, 0.11, 0.95 * k, FX_KIND.disc, 0, 0.88, 0.08, 0.1);
    this.add.add(cx, y, cz, 0.3, 0.3, (0.1 + 0.2 * nf) * pulse * k, FX_KIND.disc, 0, 1.4, 0.15, 0.15);
    this.add.add(cx, gy + 0.03, cz, inc.w / 2 + 0.3, inc.h / 2 + 0.3, (0.25 + 0.2 * nf) * pulse * k, FX_KIND.flatRing, 0, 1.2, 0.12, 0.12);
  }
  // [/feat-budget-emergency]

  public dispose(): void {
    this.alpha.dispose();
    this.add.dispose();
    this.info.clear();
    this.responders.clear();
  }
}
