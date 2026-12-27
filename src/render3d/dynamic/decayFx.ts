/**
 * Dynamic 3D visuals for urban decay, blight, broken-down/abandoned buildings,
 * smoldering ruins, tile fires (`t.onFire > 0`), and fire burn-down collapse bursts.
 *
 * Uses two instanced billboard batches (1 draw call each: `alpha` normal-blend and
 * `add` additive-blend). When nothing blighted, damaged, abandoned, ruined, or burning
 * is near the camera, both meshes stay hidden (0 draw calls, near-zero CPU).
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../../sim/constants.ts';
import { copyTilePlain } from '../../sim/tileShape.ts';
import { MAP_SIZE } from '../../types.ts';
import { pendingBuildingHits } from '../../sim/war/hitHold.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { terrainSurfaceHeightAt } from '../terrainField.ts';
import { measureTopY } from '../inspectHighlight.ts';
import { markUsedRange } from '../instanceUpload.ts';
import {
  type DecayFlags,
  MAX_DECAY_SITES,
  blightMoteCount,
  blightPlumeCount,
  classifyDecayTile,
  collapseBurstPhase,
  damageWispCount,
  decayHash,
  electricalSparkPulse,
} from './decayFxLogic.ts';

export const DECAY_FX_KIND = {
  disc: 0,
  flame: 1,
  ember: 2,
  flatDisc: 3,
  debris: 4,
  mote: 5,
} as const;

export const DECAY_FX_CFG = {
  alphaCap: 1500,
  addCap: 900,
  scanIntervalSec: 0.22,
  remeasureSec: 1.0,
  maxScanRadius: 34,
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
  if (kind > 2.5 && kind < 3.5) {
    // flatDisc on the ground
    vec3 w = aCenter + vec3(position.x * aParam.x, 0.0, position.y * aParam.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  } else {
    if (kind > 0.5 && kind < 1.5) {
      // flame: anchored at base, grows upward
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
    // soft billowing disc (smog, smoke, dust, miasma)
    float d = length(uv);
    a = 1.0 - smoothstep(0.12, 1.0, d);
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
    // ember / electrical spark: hard bright core
    float d = length(uv);
    a = 1.0 - smoothstep(0.32, 1.0, d);
  } else if (kind < 3.5) {
    // flat ground glow / grime haze (softened falloff so curbside grime & ember beds read cleanly)
    float d = length(uv);
    a = pow(max(1.0 - smoothstep(0.0, 1.0, d), 1e-5), 1.15);
  } else if (kind < 4.5) {
    // tumbling paper / litter / debris flake
    float flut = max(0.24, abs(sin(uTime * 5.2 + seed * 47.0)));
    float ang = uTime * 2.4 + seed * 6.28;
    float ca = cos(ang), sa = sin(ang);
    vec2 ruv = vec2(uv.x * ca - uv.y * sa, uv.x * sa + uv.y * ca);
    float edge = max(abs(ruv.x), abs(ruv.y) / flut);
    a = 1.0 - smoothstep(0.72, 1.0, edge);
    col *= 0.75 + 0.25 * flut;
  } else {
    // crisp tiny mote (gnat / soot / ash speck)
    float d = length(uv);
    a = 1.0 - smoothstep(0.4, 1.0, d);
  }
  gl_FragColor = vec4(col, a * vParam.z);
  if (gl_FragColor.a < 0.004) discard;
}`;

class DecayParticleBatch {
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

interface DecaySite {
  key: number;
  x: number;
  y: number;
  w: number;
  h: number;
  structure: string;
  flags: DecayFlags;
  dist2: number;
}

interface HeightCacheEntry {
  structure: string;
  base: number;
  top: number;
  measured: boolean;
  lastMeasureSec: number;
  tries: number;
}

interface CollapseBurst {
  key: number;
  x: number;
  y: number;
  w: number;
  h: number;
  base: number;
  top: number;
  startedSec: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export class DecayFx {
  private readonly alpha: DecayParticleBatch;
  private readonly add: DecayParticleBatch;
  private readonly uTime = { value: 0 };
  private readonly sites: DecaySite[] = [];
  private readonly heights = new Map<number, HeightCacheEntry>();
  private readonly prevBurning = new Map<number, { x: number; y: number; w: number; h: number; base: number; top: number }>();
  private readonly collapses: CollapseBurst[] = [];
  private readonly incidentFireFootprint = new Set<number>();
  private lastTiles: unknown = null;
  private lastScanSec = -Infinity;
  private lastScanTx = -1e9;
  private lastScanTz = -1e9;
  private wasActive = false;

  /** Counts from the last frame (for tests / debugging). */
  public lastSites = 0;
  public lastParticles = 0;

  constructor(parent: THREE.Object3D, private readonly sceneRoot: THREE.Object3D) {
    this.alpha = new DecayParticleBatch(parent, 'dynamic-decay-fx-alpha', DECAY_FX_CFG.alphaCap, THREE.NormalBlending, 5, this.uTime);
    this.add = new DecayParticleBatch(parent, 'dynamic-decay-fx-add', DECAY_FX_CFG.addCap, THREE.AdditiveBlending, 6, this.uTime);
  }

  public invalidate(): void {
    this.sites.length = 0;
    this.heights.clear();
    this.prevBurning.clear();
    this.collapses.length = 0;
    this.lastTiles = null;
    this.lastScanSec = -Infinity;
  }

  private heightFor(site: DecaySite, mesh: TerrainMeshCache, tiles: WorldState['tiles'], timeSec: number): HeightCacheEntry {
    const gy = terrainSurfaceHeightAt(mesh, tiles, site.x + site.w * 0.5, site.y + site.h * 0.5);
    const minH = site.flags.ruins ? 0.14 : 0.28;
    let h = this.heights.get(site.key);
    // Reset cached height whenever structure changes OR terrain elevation shifts (e.g., meteor, volcano, terraform, chunk rebuild)
    if (!h || h.structure !== site.structure || Math.abs(h.base - gy) > 0.08) {
      h = {
        structure: site.structure,
        base: gy,
        top: gy + (site.flags.ruins ? 0.16 : 0.45),
        measured: false,
        lastMeasureSec: -Infinity,
        tries: 0,
      };
      this.heights.set(site.key, h);
    }
    if (!h.measured && h.tries < 4 && timeSec - h.lastMeasureSec >= DECAY_FX_CFG.remeasureSec) {
      h.lastMeasureSec = timeSec;
      h.tries++;
      const m = measureTopY(this.sceneRoot, { x: site.x, z: site.y, w: site.w, d: site.h });
      // Only accept measured geometry when its base actually matches the live terrain surface (guards against stale chunk meshes)
      if (!(m.top === 0.4 && m.base === 0) && Math.abs(m.base - gy) <= 0.12) {
        h.base = gy;
        h.top = Math.max(gy + minH, m.top);
        h.measured = true;
      } else if (h.tries >= 4) {
        h.base = gy;
        h.top = gy + (site.flags.ruins ? 0.16 : 0.45);
        h.measured = true;
      }
    }
    return h;
  }

  private scanSites(state: WorldState, mesh: TerrainMeshCache, timeSec: number, tx: number, tz: number, cullR: number): void {
    this.lastScanSec = timeSec;
    this.lastScanTx = tx;
    this.lastScanTz = tz;

    // Collect tiles already rendered by IncidentFx active fires so we don't double-draw flames.
    const incSet = this.incidentFireFootprint;
    incSet.clear();
    const incidents = state.incidents;
    if (incidents) {
      for (let i = 0; i < incidents.length; i++) {
        const inc = incidents[i];
        if (inc.kind !== 'fire' || inc.phase === 'resolved') continue;
        for (let dy = 0; dy < inc.h; dy++) {
          for (let dx = 0; dx < inc.w; dx++) {
            incSet.add((inc.y + dy) * MAP_SIZE + (inc.x + dx));
          }
        }
      }
    }

    // A building a shell is still flying at looks as it did before the hit (renderer3d holds its chunk), so smoke over
    // new ruins and the burst of a collapse wait for the shell too. A fire that was already burning is not touched.
    const inAir = pendingBuildingHits(state.effects);

    const tiles = state.tiles;
    const scanR = Math.min(DECAY_FX_CFG.maxScanRadius, Math.ceil(cullR + 2));
    const minX = Math.max(0, Math.floor(tx - scanR));
    const maxX = Math.min(MAP_SIZE - 1, Math.ceil(tx + scanR));
    const minY = Math.max(0, Math.floor(tz - scanR));
    const maxY = Math.min(MAP_SIZE - 1, Math.ceil(tz + scanR));
    const cull2 = (scanR + 1) * (scanR + 1);

    this.sites.length = 0;
    const nowBurning = new Set<number>();
    const promotedBurningPrimaries = new Set<number>();

    // Pre-pass: if a secondary cell of a multi-tile structure has onFire > 0 (e.g. just struck while paused),
    // promote fire to its primary anchor so 3D flames appear immediately on frame 1.
    for (let y = minY; y <= maxY; y++) {
      const row = tiles[y];
      if (!row) continue;
      for (let x = minX; x <= maxX; x++) {
        const t = row[x];
        if (!t || t.onFire <= 0 || isMultiTilePrimary(t) || !t.multiTileOrigin) continue;
        const pKey = t.multiTileOrigin.y * MAP_SIZE + t.multiTileOrigin.x;
        if (!incSet.has(pKey)) promotedBurningPrimaries.add(pKey);
      }
    }

    for (let y = minY; y <= maxY; y++) {
      const row = tiles[y];
      if (!row) continue;
      for (let x = minX; x <= maxX; x++) {
        const t = row[x];
        if (!t || !isMultiTilePrimary(t)) continue;
        const key = y * MAP_SIZE + x;
        const coveredByInc = incSet.has(key);
        const promotedFire = promotedBurningPrimaries.has(key) && t.onFire <= 0;
        const flags = promotedFire
          ? classifyDecayTile({ ...copyTilePlain(t), onFire: 4 }, coveredByInc)
          : classifyDecayTile(t, coveredByInc);
        if (!flags) continue;
        if (flags.ruins && inAir.has(key)) continue; // the rubble is not on screen yet

        const sz = getMultiTileSize(t);
        const cx = x + sz.w * 0.5;
        const cz = y + sz.h * 0.5;
        const dx = cx - tx;
        const dz = cz - tz;
        const dist2 = dx * dx + dz * dz;
        if (dist2 > cull2) continue;

        this.sites.push({
          key,
          x,
          y,
          w: sz.w,
          h: sz.h,
          structure: t.structure,
          flags,
          dist2,
        });

        if (flags.tileFire && !flags.ruins && t.structure !== 'none') {
          nowBurning.add(key);
          const gy = terrainSurfaceHeightAt(mesh, tiles, cx, cz);
          const hc = this.heights.get(key);
          const top = hc && Math.abs(hc.base - gy) <= 0.12 ? hc.top : gy + 0.55;
          this.prevBurning.set(key, { x, y, w: sz.w, h: sz.h, base: gy, top });
        }
      }
    }

    // Detect any previously burning building that just collapsed into ruins / none -> spawn collapse burst!
    for (const [key, prev] of this.prevBurning) {
      if (nowBurning.has(key)) continue;
      if (inAir.has(key)) continue; // the shell that finishes it has not landed: the burst waits, and so does the record
      const t = tiles[prev.y]?.[prev.x];
      if (t && (t.structure === 'ruins' || t.structure === 'none')) {
        if (this.collapses.length < 12) {
          this.collapses.push({
            key,
            x: prev.x,
            y: prev.y,
            w: prev.w,
            h: prev.h,
            base: prev.base,
            top: prev.top,
            startedSec: timeSec,
          });
        }
      }
      this.prevBurning.delete(key);
    }

    if (this.sites.length > MAX_DECAY_SITES) {
      this.sites.sort((a, b) => b.flags.priority - a.flags.priority || a.dist2 - b.dist2);
      this.sites.length = MAX_DECAY_SITES;
    }

    // Prune stale height entries occasionally
    if (this.heights.size > MAX_DECAY_SITES * 3) {
      const keep = new Set<number>();
      for (const s of this.sites) keep.add(s.key);
      for (const k of this.heights.keys()) if (!keep.has(k)) this.heights.delete(k);
    }
  }

  public update(
    state: WorldState,
    mesh: TerrainMeshCache,
    timeSec: number,
    nightFactor: number,
    tx: number,
    tz: number,
    cullR: number
  ): void {
    if (cullR <= 0) {
      if (this.wasActive) {
        this.alpha.hide();
        this.add.hide();
        this.wasActive = false;
        this.lastSites = 0;
        this.lastParticles = 0;
      }
      return;
    }

    if (this.lastTiles !== state.tiles) {
      this.lastTiles = state.tiles;
      this.invalidate();
      this.lastTiles = state.tiles;
    }

    const moved2 = (tx - this.lastScanTx) ** 2 + (tz - this.lastScanTz) ** 2;
    if (timeSec - this.lastScanSec >= DECAY_FX_CFG.scanIntervalSec || moved2 > 12.25) {
      this.scanSites(state, mesh, timeSec, tx, tz, cullR);
    }

    // Expire finished collapse bursts
    for (let i = this.collapses.length - 1; i >= 0; i--) {
      if (collapseBurstPhase(timeSec - this.collapses[i].startedSec) < 0) {
        this.collapses.splice(i, 1);
      }
    }

    this.lastSites = this.sites.length;
    if (this.sites.length === 0 && this.collapses.length === 0) {
      if (this.wasActive) {
        this.alpha.hide();
        this.add.hide();
        this.wasActive = false;
        this.lastParticles = 0;
      }
      return;
    }

    this.wasActive = true;
    this.uTime.value = timeSec;
    this.alpha.begin();
    this.add.begin();

    const tiles = state.tiles;
    for (let i = 0; i < this.sites.length; i++) {
      const site = this.sites[i];
      const h = this.heightFor(site, mesh, tiles, timeSec);
      const f = site.flags;
      if (f.tileFire) this.drawTileFire(site, h, timeSec, nightFactor, mesh, tiles);
      if (f.blight01 > 0) this.drawBlight(site, h, timeSec, nightFactor, mesh, tiles);
      if (f.damage01 > 0 && !f.tileFire) this.drawDamaged(site, h, timeSec, nightFactor);
      if (f.abandoned && !f.tileFire) this.drawAbandoned(site, h, timeSec, nightFactor, mesh, tiles);
      if (f.ruins && !f.tileFire) this.drawRuins(site, h, timeSec, nightFactor);
    }

    for (let i = 0; i < this.collapses.length; i++) {
      this.drawCollapseBurst(this.collapses[i], timeSec, nightFactor, mesh, tiles);
    }

    this.alpha.commit();
    this.add.commit();
    this.lastParticles = this.alpha.count + this.add.count;
  }

  // ---- Tile fire (t.onFire > 0) ---------------------------------------------------------------------------------

  private drawTileFire(
    site: DecaySite,
    h: HeightCacheEntry,
    t: number,
    nf: number,
    mesh: TerrainMeshCache,
    tiles: WorldState['tiles']
  ): void {
    const fi = site.flags.fire01;
    const cx = site.x + site.w * 0.5;
    const cz = site.y + site.h * 0.5;
    const area = Math.max(1, site.w * site.h);
    const lotK = 0.8 + 0.25 * Math.sqrt(area);
    const roofY = site.structure === 'none' ? h.base + 0.04 : h.top;
    const nFlames = Math.min(10, Math.max(4, Math.round(4 + 4 * fi + Math.sqrt(area))));

    for (let i = 0; i < nFlames; i++) {
      const h1 = decayHash(site.key, i, 1);
      const h2 = decayHash(site.key, i, 2);
      const h3 = decayHash(site.key, i, 3);
      const h4 = decayHash(site.key, i, 4);
      let x: number;
      let z: number;
      let y: number;
      if (i % 3 === 0 && roofY > h.base + 0.18) {
        // Facade-hugging wall flames just outside the building perimeter so fire visibly licks out of windows/walls
        const side = Math.floor(h3 * 4);
        const along = 0.12 + 0.76 * h1;
        const out = 0.06;
        x = side === 1 ? site.x + site.w + out : side === 3 ? site.x - out : site.x + site.w * along;
        z = side === 0 ? site.y + site.h + out : side === 2 ? site.y - out : site.y + site.h * along;
        y = h.base + (roofY - h.base) * (0.25 + 0.48 * h2);
      } else {
        x = site.x + site.w * (0.14 + 0.72 * h1);
        z = site.y + site.h * (0.14 + 0.72 * h2);
        y = roofY - 0.02;
      }
      const flick = 0.82 + 0.2 * Math.sin(t * (7 + 5 * h3) + h4 * 6.28) + 0.1 * Math.sin(t * 17 + h1 * 6.28);
      const w = (0.105 + 0.06 * fi) * lotK * flick * (0.8 + 0.35 * h4);
      const hgt = w * (1.58 + 0.36 * Math.sin(t * 11 + h2 * 6.28));
      this.add.add(x, y, z, w, hgt, 0.88, DECAY_FX_KIND.flame, h4, 1.35, 0.36, 0.04);
      this.add.add(x, y, z, w * 0.5, hgt * 0.58, 0.72, DECAY_FX_KIND.flame, h3, 1.85, 1.25, 0.32);
    }

    // Flickering firelight pool on the ground + compact rooftop glow halo
    const flick = 0.85 + 0.15 * Math.sin(t * 13 + site.key);
    const gy = terrainSurfaceHeightAt(mesh, tiles, cx, cz) + 0.022;
    this.add.add(cx, gy, cz, site.w * 0.5 + 1.15, site.h * 0.5 + 1.15, (0.1 + 0.32 * nf) * fi * flick, DECAY_FX_KIND.flatDisc, 0, 1.55, 0.42, 0.07);
    this.add.add(cx, (h.base + roofY) * 0.5 + 0.08, cz, 0.48 * lotK, 0.48 * lotK, (0.06 + 0.16 * nf) * fi * flick, DECAY_FX_KIND.disc, 0, 1.4, 0.38, 0.05);

    // Rising embers
    for (let i = 0; i < 5; i++) {
      const h1 = decayHash(site.key, i, 11);
      const h2 = decayHash(site.key, i, 12);
      const ph = (t * (0.38 + 0.3 * h1) + h2) % 1;
      const x = site.x + site.w * (0.15 + 0.7 * h2) + Math.sin(t * 2.5 + h1 * 8) * 0.09 * ph + ph * 0.25;
      const z = site.y + site.h * (0.15 + 0.7 * h1) + ph * 0.14;
      const y = roofY + ph * 1.15;
      this.add.add(x, y, z, 0.024, 0.024, (1 - ph) * 0.85, DECAY_FX_KIND.ember, h1, 2.1, 0.8, 0.18);
    }

    // Towering 9-puff dark charcoal soot column framing the flames with fire under-lighting
    const colH = 1.85 + 0.5 * fi;
    for (let i = 0; i < 9; i++) {
      const h1 = decayHash(site.key, i, 21);
      const h2 = decayHash(site.key, i, 22);
      const ph = (t / 5.2 + i / 9 + h1) % 1;
      const x = cx + (h1 - 0.5) * 0.45 * site.w + ph * 0.55 + Math.sin(ph * 6 + h2 * 6) * 0.06;
      const z = cz + (h2 - 0.5) * 0.45 * site.h + ph * 0.25;
      const y = roofY + 0.02 + ph * colH;
      const s = (0.18 + 0.42 * ph) * lotK;
      const a = 0.74 * smooth(0, 0.1, ph) * (1 - smooth(0.55, 1, ph));
      const dark = 0.05 + 0.05 * (1 - nf);
      const glow = Math.pow(1 - ph, 2.2) * (0.16 + 0.28 * nf);
      this.alpha.add(x, y, z, s, s, a, DECAY_FX_KIND.disc, h2, dark + glow, dark + glow * 0.32, dark);
    }
  }

  // ---- Blighted buildings (t.blightLevel >= 35) -----------------------------------------------------------------

  private drawBlight(
    site: DecaySite,
    h: HeightCacheEntry,
    t: number,
    nf: number,
    mesh: TerrainMeshCache,
    tiles: WorldState['tiles']
  ): void {
    const b01 = site.flags.blight01;
    const cx = site.x + site.w * 0.5;
    const cz = site.y + site.h * 0.5;
    const lotK = 0.8 + 0.25 * Math.sqrt(Math.max(1, site.w * site.h));
    // Cool-moonlight night attenuation on unlit alpha particles (prevents neon/glowing smog at night)
    const nr = 1 - 0.78 * nf;
    const ng = 1 - 0.75 * nf;
    const nb = 1 - 0.66 * nf;

    // Dark oily/sooty curbside grime halo bleeding onto the sidewalk outside the building pad
    const gy = terrainSurfaceHeightAt(mesh, tiles, cx, cz) + 0.018;
    const pulse = 0.9 + 0.1 * Math.sin(t * 1.4 + site.key * 0.37);
    this.alpha.add(
      cx,
      gy,
      cz,
      site.w * 0.78 + 0.28 * b01,
      site.h * 0.78 + 0.28 * b01,
      (0.34 + 0.28 * b01) * pulse,
      DECAY_FX_KIND.flatDisc,
      0.2,
      0.14 * nr,
      0.15 * ng,
      0.1 * nb
    );

    // Gritty charcoal-moss urban blight plumes: half hug the camera-facing +x/+z walls, half drift off the roof
    const nPlumes = blightPlumeCount(b01);
    for (let i = 0; i < nPlumes; i++) {
      const h1 = decayHash(site.key, i, 41);
      const h2 = decayHash(site.key, i, 42);
      const ph = (t / (5.2 + 1.4 * h2) + i / nPlumes + h1) % 1;
      const sway = Math.sin(t * 0.9 + h1 * 6.28 + ph * 4.0) * 0.08;
      let x: number;
      let z: number;
      let y: number;
      if (i % 2 === 0) {
        // Facade-hugging grime plumes along +x / +z street-facing walls so blight visibly stains the facade in daylight
        const onZ = i % 4 === 0;
        x = onZ ? site.x + site.w * (0.15 + 0.7 * h1) + sway : site.x + site.w + 0.06 + ph * 0.1;
        z = onZ ? site.y + site.h + 0.06 + ph * 0.1 : site.y + site.h * (0.15 + 0.7 * h2) + sway;
        y = h.base + 0.1 + ph * Math.max(0.28, (h.top - h.base) * 0.8);
      } else {
        x = site.x + site.w * (0.14 + 0.72 * h1) + sway + ph * 0.18;
        z = site.y + site.h * (0.14 + 0.72 * h2) + ph * 0.09;
        y = h.top - 0.04 + ph * (0.45 + 0.3 * b01);
      }
      const s = (0.17 + 0.24 * ph) * lotK * (0.88 + 0.28 * b01);
      const a = (0.46 + 0.24 * b01) * smooth(0, 0.16, ph) * (1 - smooth(0.55, 1, ph));
      const moss = i % 2 === 0 ? 0 : 1;
      this.alpha.add(
        x,
        y,
        z,
        s,
        s,
        a,
        DECAY_FX_KIND.disc,
        h2,
        (moss ? 0.25 : 0.19) * nr,
        (moss ? 0.26 : 0.18) * ng,
        (moss ? 0.15 : 0.14) * nb
      );
    }

    // Tight buzzing fly/gnat clusters near the front stoop/curb + 2 low gutter grime scraps
    const nMotes = blightMoteCount(b01);
    const stoopX = site.x + site.w * 0.72;
    const stoopZ = site.y + site.h + 0.06;
    for (let i = 0; i < nMotes; i++) {
      const h1 = decayHash(site.key, i, 51);
      const h2 = decayHash(site.key, i, 52);
      const ang = t * (2.6 + 1.4 * h1) * (i % 2 === 0 ? 1 : -1) + h2 * 6.28;
      const rad = 0.055 + 0.065 * h2;
      const anchorX = i < nMotes / 2 ? stoopX : site.x + site.w + 0.06;
      const anchorZ = i < nMotes / 2 ? stoopZ : site.y + site.h * 0.68;
      const x = anchorX + Math.cos(ang) * rad;
      const z = anchorZ + Math.sin(ang) * rad;
      const y = h.base + 0.08 + 0.14 * h1 + Math.sin(t * 4.5 + i * 2.1) * 0.04;
      const s = 0.024 + 0.01 * h1;
      this.alpha.add(x, y, z, s, s, 0.78 + 0.18 * b01, DECAY_FX_KIND.mote, h1, 0.08 * nr, 0.08 * ng, 0.06 * nb);
    }
    for (let i = 0; i < 2; i++) {
      const h1 = decayHash(site.key, i, 57);
      const ang = t * (0.5 + 0.25 * h1) + i * 3.14;
      const rad = Math.max(site.w, site.h) * 0.54 + 0.08;
      const x = cx + Math.cos(ang) * rad;
      const z = cz + Math.sin(ang) * rad;
      this.alpha.add(x, gy + 0.022, z, 0.036, 0.026, 0.74, DECAY_FX_KIND.debris, h1, 0.32 * nr, 0.27 * ng, 0.2 * nb);
    }
  }

  // ---- Broken-down / heavily damaged buildings (hp < 45% maxHp) ------------------------------------------------

  private drawDamaged(site: DecaySite, h: HeightCacheEntry, t: number, nf: number): void {
    const d01 = site.flags.damage01;
    const lotK = 0.8 + 0.22 * Math.sqrt(Math.max(1, site.w * site.h));
    const nr = 1 - 0.78 * nf;
    const ng = 1 - 0.75 * nf;
    const nb = 1 - 0.66 * nf;

    // Rising dark smoke wisps from cracked upper structure
    const nWisps = damageWispCount(d01);
    for (let i = 0; i < nWisps; i++) {
      const h1 = decayHash(site.key, i, 61);
      const h2 = decayHash(site.key, i, 62);
      const ph = (t / 4.4 + i / nWisps + h1) % 1;
      const x = site.x + site.w * (0.16 + 0.68 * h1) + ph * 0.28 + Math.sin(ph * 5 + h2 * 6) * 0.06;
      const z = site.y + site.h * (0.16 + 0.68 * h2) + ph * 0.14;
      const y = h.top - 0.04 + ph * (0.75 + 0.4 * d01);
      const s = (0.16 + 0.28 * ph) * lotK;
      const a = (0.52 + 0.24 * d01) * smooth(0, 0.14, ph) * (1 - smooth(0.55, 1, ph));
      const g = 0.14 + 0.05 * h2;
      this.alpha.add(x, y, z, s, s, a, DECAY_FX_KIND.disc, h1, g * nr, g * 0.96 * ng, g * 0.92 * nb);
    }

    // Crumbling concrete grit / masonry dust drifting downward along outer walls
    for (let i = 0; i < 3; i++) {
      const h1 = decayHash(site.key, i, 71);
      const h2 = decayHash(site.key, i, 72);
      const ph = (t / 3.0 + i * 0.33 + h1) % 1;
      const side = i % 2;
      const x = side === 0 ? site.x + site.w + 0.05 : site.x + site.w * (0.2 + 0.6 * h1);
      const z = side === 1 ? site.y + site.h + 0.05 : site.y + site.h * (0.2 + 0.6 * h2);
      const y = h.base + 0.05 + (1 - ph * ph) * Math.max(0.2, (h.top - h.base) * 0.8);
      const s = 0.1 + 0.15 * ph;
      const a = 0.46 * smooth(0, 0.15, ph) * (1 - smooth(0.65, 1, ph));
      this.alpha.add(x, y, z, s, s, a, DECAY_FX_KIND.disc, h2, 0.42 * nr, 0.4 * ng, 0.36 * nb);
    }

    // Short-circuit electrical arcs popping on a damaged facade corner + electric-blue ground flash at night
    const seed = decayHash(site.key, 1, 79);
    const pulse = electricalSparkPulse(t, seed);
    if (pulse > 0.02) {
      const sx = site.x + site.w * (seed > 0.5 ? 0.98 : 0.02);
      const sz = site.y + site.h * (0.35 + 0.55 * decayHash(site.key, 2, 79));
      const sy = h.base + (h.top - h.base) * (0.45 + 0.35 * seed);
      const boost = 1.15 + 0.7 * nf;
      this.add.add(sx, sy, sz, 0.12 * pulse, 0.12 * pulse, 0.98 * pulse, DECAY_FX_KIND.ember, seed, 0.9 * boost, 1.45 * boost, 2.4 * boost);
      // Ground reflection flash directly beneath the shorting corner (unmistakable at night!)
      this.add.add(sx, h.base + 0.024, sz, 0.38, 0.38, 0.24 * pulse * (0.3 + 0.7 * nf), DECAY_FX_KIND.flatDisc, 0, 0.45, 0.82, 1.65);
      for (let i = 0; i < 4; i++) {
        const a = i * 1.65 + seed * 6.28;
        const r = 0.11 * (1 - pulse * 0.35);
        this.add.add(
          sx + Math.cos(a) * r,
          sy - 0.04 + Math.sin(a) * 0.06,
          sz + Math.sin(a) * r,
          0.036,
          0.036,
          0.92 * pulse,
          DECAY_FX_KIND.ember,
          i * 0.2,
          2.1,
          1.55,
          0.65
        );
      }
    }
  }

  // ---- Abandoned / boarded-up / plague lots ---------------------------------------------------------------------

  private drawAbandoned(
    site: DecaySite,
    h: HeightCacheEntry,
    t: number,
    nf: number,
    mesh: TerrainMeshCache,
    tiles: WorldState['tiles']
  ): void {
    const cx = site.x + site.w * 0.5;
    const cz = site.y + site.h * 0.5;
    const gy = terrainSurfaceHeightAt(mesh, tiles, cx, cz);
    const nr = 1 - 0.78 * nf;
    const ng = 1 - 0.75 * nf;
    const nb = 1 - 0.66 * nf;

    // Gutter-skimming weathered paper / cardboard debris tumbling slowly along the boarded-up curb
    const rad = Math.max(site.w, site.h) * 0.52 + 0.08;
    for (let i = 0; i < 4; i++) {
      const h1 = decayHash(site.key, i, 81);
      const h2 = decayHash(site.key, i, 82);
      const ang = t * (0.55 + 0.35 * h1) + h2 * 6.28;
      const hop = Math.abs(Math.sin(t * (1.5 + h1) + i * 1.7));
      const x = cx + Math.cos(ang) * rad * (0.88 + 0.14 * Math.sin(t + i));
      const z = cz + Math.sin(ang) * rad * (0.88 + 0.14 * Math.cos(t + i));
      const y = gy + 0.018 + hop * 0.055;
      const shade = i % 2 === 0 ? 1 : 0.82;
      this.alpha.add(x, y, z, 0.036, 0.026, 0.82, DECAY_FX_KIND.debris, h1, 0.56 * shade * nr, 0.52 * shade * ng, 0.44 * shade * nb);
    }
    // Subtle derelict dust wisps along the curb
    for (let i = 0; i < 2; i++) {
      const h1 = decayHash(site.key, i, 84);
      const ph = (t / 4.6 + i * 0.5 + h1) % 1;
      const ang = ph * 3.8 + h1 * 6.28;
      const x = cx + Math.cos(ang) * rad * 0.82;
      const z = cz + Math.sin(ang) * rad * 0.82;
      const y = gy + 0.04 + ph * 0.14;
      const s = 0.1 + 0.14 * ph;
      const a = 0.3 * smooth(0, 0.2, ph) * (1 - smooth(0.6, 1, ph));
      this.alpha.add(x, y, z, s, s, a, DECAY_FX_KIND.disc, h1, 0.44 * nr, 0.41 * ng, 0.35 * nb);
    }

    // Plague quarantine: eerie pale-green miasma wisps rising from the lot
    if (site.flags.plague) {
      for (let i = 0; i < 4; i++) {
        const h1 = decayHash(site.key, i, 86);
        const h2 = decayHash(site.key, i, 87);
        const ph = (t / 4.4 + i * 0.25 + h1) % 1;
        const x = site.x + site.w * (0.2 + 0.6 * h1) + Math.sin(ph * 5 + h2 * 6) * 0.08;
        const z = site.y + site.h * (0.2 + 0.6 * h2);
        const y = h.base + 0.1 + ph * (h.top - h.base + 0.45);
        const s = 0.15 + 0.22 * ph;
        const a = 0.36 * smooth(0, 0.15, ph) * (1 - smooth(0.55, 1, ph));
        this.alpha.add(x, y, z, s, s, a, DECAY_FX_KIND.disc, h1, 0.28 * nr, 0.64 * ng, 0.26 * nb);
      }
    }
  }

  // ---- Ruins (smoldering charred ruins + dusty ancient ruins) ---------------------------------------------------

  private drawRuins(site: DecaySite, h: HeightCacheEntry, t: number, nf: number): void {
    const cx = site.x + site.w * 0.5;
    const cz = site.y + site.h * 0.5;
    const nr = 1 - 0.78 * nf;
    const ng = 1 - 0.75 * nf;
    const nb = 1 - 0.66 * nf;

    if (site.flags.smolderingRuins) {
      // Dynamic smoldering ember-bed ground glow (makes freshly burned ruins unmistakably hot at night, zero static emissives!)
      const pulse = 0.78 + 0.22 * Math.sin(t * 2.6 + site.key);
      this.add.add(
        cx,
        h.base + 0.024,
        cz,
        site.w * 0.36,
        site.h * 0.36,
        (0.08 + 0.34 * nf) * pulse,
        DECAY_FX_KIND.flatDisc,
        0,
        1.45,
        0.3,
        0.04
      );
      // 4 breathing coal hotspots nestled inside the charred rubble
      for (let i = 0; i < 4; i++) {
        const h1 = decayHash(site.key, i, 93);
        const h2 = decayHash(site.key, i, 94);
        const breath = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.4 + i * 2.1 + h1 * 4));
        const x = cx + (h1 - 0.5) * 0.38 * site.w;
        const z = cz + (h2 - 0.5) * 0.38 * site.h;
        const s = 0.036 + 0.014 * h1;
        this.add.add(x, h.base + 0.055 + 0.025 * h2, z, s, s, breath * (0.45 + 0.55 * nf), DECAY_FX_KIND.ember, h1, 1.9, 0.45, 0.05);
      }
      // 6 lazy smoldering smoke wisps with warm coal under-glow at night
      for (let i = 0; i < 6; i++) {
        const h1 = decayHash(site.key, i, 91);
        const h2 = decayHash(site.key, i, 92);
        const ph = (t / 5.4 + i / 6 + h1) % 1;
        const x = cx + (h1 - 0.5) * 0.45 * site.w + ph * 0.28;
        const z = cz + (h2 - 0.5) * 0.45 * site.h + ph * 0.14;
        const y = h.base + 0.06 + ph * 0.95;
        const s = 0.13 + 0.26 * ph;
        const a = 0.48 * smooth(0, 0.15, ph) * (1 - smooth(0.5, 1, ph));
        const glow = (1 - ph) * nf * 0.18;
        this.alpha.add(x, y, z, s, s, a, DECAY_FX_KIND.disc, h2, 0.14 * nr + glow, 0.14 * ng + glow * 0.34, 0.14 * nb);
      }
      // 5 rising glowing cinders
      for (let i = 0; i < 5; i++) {
        const h1 = decayHash(site.key, i, 95);
        const h2 = decayHash(site.key, i, 96);
        const ph = (t * (0.28 + 0.2 * h1) + h2) % 1;
        const x = cx + (h1 - 0.5) * 0.42 * site.w + Math.sin(t * 2.1 + i * 3) * 0.07 * ph;
        const z = cz + (h2 - 0.5) * 0.42 * site.h;
        const y = h.base + 0.05 + ph * 0.65;
        const flick = 0.65 + 0.35 * Math.sin(t * 9 + i * 4.1);
        this.add.add(x, y, z, 0.024, 0.024, (1 - ph) * 0.85 * flick, DECAY_FX_KIND.ember, h1, 2.0, 0.62, 0.12);
      }
    } else {
      // Old / weathered ruins: subtle windblown stone dust motes
      for (let i = 0; i < 3; i++) {
        const h1 = decayHash(site.key, i, 98);
        const h2 = decayHash(site.key, i, 99);
        const ph = (t / 6.0 + i * 0.33 + h1) % 1;
        const x = cx + (h1 - 0.5) * 0.55 * site.w + ph * 0.22;
        const z = cz + (h2 - 0.5) * 0.55 * site.h + Math.sin(ph * 4 + i) * 0.05;
        const y = h.base + 0.05 + ph * 0.28;
        const s = 0.09 + 0.14 * ph;
        const a = 0.2 * smooth(0, 0.2, ph) * (1 - smooth(0.6, 1, ph));
        this.alpha.add(x, y, z, s, s, a, DECAY_FX_KIND.disc, h1, 0.5 * nr, 0.46 * ng, 0.4 * nb);
      }
    }
  }

  // ---- Multi-stage collapse burst (when a burning building collapses into ruins) --------------------------------

  private drawCollapseBurst(
    b: CollapseBurst,
    t: number,
    nf: number,
    mesh: TerrainMeshCache,
    tiles: WorldState['tiles']
  ): void {
    const ph = collapseBurstPhase(t - b.startedSec);
    if (ph < 0) return;
    const cx = b.x + b.w * 0.5;
    const cz = b.y + b.h * 0.5;
    const baseY = terrainSurfaceHeightAt(mesh, tiles, cx, cz);
    const lotK = 0.85 + 0.3 * Math.sqrt(Math.max(1, b.w * b.h));
    const nr = 1 - 0.78 * nf;
    const ng = 1 - 0.75 * nf;
    const nb = 1 - 0.66 * nf;
    const spread = Math.pow(ph, 0.62);
    const fade = 1 - smooth(0.38, 1, ph);

    // 1. Venting roof-collapse fireball flash (ph < 0.28)
    if (ph < 0.28) {
      const flashA = 0.85 * (1 - smooth(0.05, 0.28, ph));
      const fs = (0.28 + 0.35 * ph) * lotK;
      this.add.add(cx, baseY + 0.14, cz, fs, fs, flashA, DECAY_FX_KIND.disc, 0.1, 1.95, 0.68, 0.12);
      this.add.add(cx, baseY + 0.22, cz, fs * 0.75, fs * 0.75, flashA * 0.8, DECAY_FX_KIND.disc, 0.4, 2.0, 1.15, 0.32);
    }

    // 2. Ground shockwave dust ring + 4 central rising ash mushroom puffs + 8 outer ring puffs
    this.alpha.add(cx, baseY + 0.026, cz, (0.25 + 0.95 * spread) * lotK, (0.25 + 0.95 * spread) * lotK, 0.55 * fade, DECAY_FX_KIND.flatDisc, 0.3, 0.28 * nr, 0.25 * ng, 0.22 * nb);
    for (let i = 0; i < 4; i++) {
      const h1 = decayHash(b.key, i, 105);
      const x = cx + (h1 - 0.5) * 0.24 * lotK;
      const z = cz + (decayHash(b.key, i, 106) - 0.5) * 0.24 * lotK;
      const y = baseY + 0.12 + spread * (0.85 + 0.3 * h1);
      const s = (0.24 + 0.36 * spread) * lotK;
      this.alpha.add(x, y, z, s, s, 0.68 * fade, DECAY_FX_KIND.disc, h1, 0.18 * nr, 0.17 * ng, 0.16 * nb);
    }
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + decayHash(b.key, i, 101) * 0.4;
      const dist = (0.16 + 0.58 * spread) * lotK;
      const x = cx + Math.cos(ang) * dist;
      const z = cz + Math.sin(ang) * dist;
      const y = baseY + 0.08 + spread * 0.45 + (i % 2) * 0.12 * ph;
      const s = (0.2 + 0.38 * spread) * lotK;
      const g = 0.24 + 0.08 * (i % 2);
      this.alpha.add(x, y, z, s, s, 0.62 * fade, DECAY_FX_KIND.disc, i * 0.1, g * nr, g * 0.92 * ng, g * 0.85 * nb);
    }

    // 3. 10 ballistic charred debris chunks + 12 rising embers
    for (let i = 0; i < 10; i++) {
      const h1 = decayHash(b.key, i, 108);
      const h2 = decayHash(b.key, i, 109);
      const ang = h1 * Math.PI * 2;
      const rad = (0.12 + 0.62 * ph) * lotK * (0.6 + 0.4 * h2);
      const y = Math.max(baseY + 0.02, baseY + 0.12 + (0.75 + 0.45 * h2) * ph - 0.85 * ph * ph);
      const brick = i % 3 === 0;
      this.alpha.add(
        cx + Math.cos(ang) * rad,
        y,
        cz + Math.sin(ang) * rad,
        0.055,
        0.042,
        0.85 * fade,
        DECAY_FX_KIND.debris,
        h1,
        (brick ? 0.42 : 0.18) * nr,
        (brick ? 0.26 : 0.16) * ng,
        (brick ? 0.2 : 0.15) * nb
      );
    }
    for (let i = 0; i < 12; i++) {
      const h1 = decayHash(b.key, i, 111);
      const h2 = decayHash(b.key, i, 112);
      const ang = h1 * Math.PI * 2;
      const rad = (0.1 + 0.5 * ph) * lotK * (0.6 + 0.4 * h2);
      const x = cx + Math.cos(ang) * rad;
      const z = cz + Math.sin(ang) * rad;
      const y = baseY + 0.1 + Math.sin(ph * Math.PI * 0.85) * (0.75 + 0.55 * h2);
      this.add.add(x, y, z, 0.032, 0.032, (1 - ph) * 0.95, DECAY_FX_KIND.ember, h1, 2.15, 0.85, 0.2);
    }
  }

  public dispose(): void {
    this.alpha.dispose();
    this.add.dispose();
    this.invalidate();
  }
}
