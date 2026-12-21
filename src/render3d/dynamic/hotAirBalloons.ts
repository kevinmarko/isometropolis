/**
 * Tourist Hot Air Balloons: colorful faceted teardrop balloons drifting lazily over
 * parks, landmarks, beaches, and waterfronts with periodic warm burner glows at dusk.
 *
 * One `InstancedMesh` draw call sharing `getDynamicVehicleMaterial()` (`aTint = 1` on
 * vivid gore stripes, `aTint = 0` on cream gores, rigging & wicker basket, `aEmis` on
 * the burner flame throat). Zero cost when culled, stormy, midnight, or population < 20.
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../../sim/constants.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { MAP_SIZE, type StructureType, type WeatherCell } from '../../types.ts';
import { WATER_Y, groundHeightAt } from '../coords3d.ts';
import { precipitationAt } from '../fx/weather3d.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { computeAirShadow } from './contactShadows.ts';
import { getDynamicVehicleMaterial } from './materials.ts';
import type { DynamicEmitter } from './types.ts';

export const BALLOON_CFG = {
  maxBalloons: 8,
  minPopulation: 20,
  altMin: 1.65,
  altMax: 3.15,
  maxNight: 0.88,
  scale: 1.0,
} as const;

export const BALLOON_PALETTE: readonly number[] = [
  0xe63946, // crimson red
  0xf59e0b, // sunset gold
  0x2563eb, // royal cobalt
  0xec4899, // rose coral
  0x10b981, // emerald teal
  0x8b5cf6, // violet
  0xf97316, // tangerine
  0x06b6d4, // sky cyan
];

const SCENIC_STRUCTURES = new Set<StructureType>([
  'park',
  'beach_resort',
  'zoo',
  'theme_park_gate',
  'ferris_wheel',
  'roller_coaster',
  'water_park',
  'opera_house',
  'botanical_dome',
  'cathedral',
  'museum',
  'art_museum',
  'natural_history_museum',
  'stadium',
  'grand_hotel',
  'lighthouse',
  'wonder',
  'solar_colossus',
  'poseidon_harbor',
  'titan_foundry',
  'world_tree_sanctum',
  'town_hall',
]);

export interface BalloonAnchor {
  cx: number;
  cz: number;
  baseY: number;
  radiusX: number;
  radiusZ: number;
  omega: number;
  phase: number;
  alt: number;
  colorHex: number;
  spinRate: number;
  burnerPeriod: number;
  burnerPhase: number;
}

export interface BalloonPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  tiltX: number;
  tiltZ: number;
  burnerIntensity: number;
}

function hashSeed(a: number, b: number, salt: number): number {
  let n = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(salt, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/** Pure, deterministic flight plan of scenic tourist balloons for `state`. */
export function computeBalloonFleetPlan(state: Pick<WorldState, 'tiles' | 'civs' | 'chosenCivId' | 'worldSeed'>, mesh?: TerrainMeshCache): BalloonAnchor[] {
  const civ = state.civs.find((c) => c.id === state.chosenCivId) ?? state.civs[0];
  if (!civ || !civ.isAlive || civ.population < BALLOON_CFG.minPopulation) return [];

  const visitors = civ.tourism?.visitorsTotal ?? 0;
  const targetCount = Math.min(
    BALLOON_CFG.maxBalloons,
    Math.max(1, Math.floor(civ.population / 45) + Math.floor(visitors / 250) + (civ.era >= 3 ? 2 : 1))
  );

  const tiles = state.tiles;
  const candidates: Array<{ x: number; z: number; baseY: number; priority: number }> = [];
  for (let y = 2; y < MAP_SIZE - 2; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 2; x < MAP_SIZE - 2; x++) {
      const t = row[x];
      if (!t || !SCENIC_STRUCTURES.has(t.structure) || t.buildProgress < 100 || !isMultiTilePrimary(t)) continue;
      const sz = getMultiTileSize(t);
      const cx = x + sz.w * 0.5;
      const cz = y + sz.h * 0.5;
      const isLandmark = t.structure !== 'park' && t.structure !== 'town_hall';
      const by = mesh ? groundHeightAt(mesh, tiles, cx, cz) : Math.max(WATER_Y, t.elevation * 0.32);
      const jitter = hashSeed(x, y, state.worldSeed);
      candidates.push({
        x: cx,
        z: cz,
        baseY: by,
        priority: (isLandmark ? 0 : 10) + (t.ownerCivId === civ.id ? 0 : 5) + jitter,
      });
    }
  }

  if (candidates.length === 0 && civ.capital) {
    const cap = civ.capital;
    const by = mesh ? groundHeightAt(mesh, tiles, cap.x + 0.5, cap.y + 0.5) : WATER_Y + 0.32;
    candidates.push({ x: cap.x + 0.5, z: cap.y + 0.5, baseY: by, priority: 0 });
  }

  candidates.sort((a, b) => a.priority - b.priority);
  const chosen: typeof candidates = [];
  for (const c of candidates) {
    if (chosen.length >= targetCount) break;
    if (chosen.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 9)) continue;
    chosen.push(c);
  }
  // If landmarks are clustered closely, fill remaining slots with wider spacing
  if (chosen.length < targetCount) {
    for (const c of candidates) {
      if (chosen.length >= targetCount) break;
      if (chosen.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 4)) continue;
      chosen.push(c);
    }
  }

  return chosen.map((c, idx) => {
    const r0 = hashSeed(Math.round(c.x), Math.round(c.z), 901 + idx);
    const r1 = hashSeed(Math.round(c.z), Math.round(c.x), 902 + idx);
    return {
      cx: c.x,
      cz: c.z,
      baseY: c.baseY,
      radiusX: 2.8 + r0 * 3.4,
      radiusZ: 2.2 + r1 * 2.9,
      omega: (0.045 + r0 * 0.032) * (idx % 2 === 0 ? 1 : -1),
      phase: r1 * Math.PI * 2,
      alt: BALLOON_CFG.altMin + r0 * (BALLOON_CFG.altMax - BALLOON_CFG.altMin),
      colorHex: BALLOON_PALETTE[(idx + Math.floor(r0 * BALLOON_PALETTE.length)) % BALLOON_PALETTE.length],
      spinRate: (0.14 + r1 * 0.16) * (idx % 2 === 0 ? 1 : -1),
      burnerPeriod: 5.5 + r0 * 3.5,
      burnerPhase: r1,
    };
  });
}

/** Evaluates a balloon's world-space position, attitude, and burner pulse at `timeSec`. */
export function evaluateBalloonPose(b: BalloonAnchor, timeSec: number): BalloonPose {
  const ang = timeSec * b.omega + b.phase;
  const x = b.cx + Math.cos(ang) * b.radiusX;
  const z = b.cz + Math.sin(ang * 0.85 + 0.4) * b.radiusZ;
  const thermal = Math.sin(timeSec * 0.42 + b.phase * 1.7) * 0.14;
  const y = b.baseY + b.alt + thermal;
  const yaw = timeSec * b.spinRate + b.phase;
  const tiltX = Math.sin(ang * 1.3) * 0.045;
  const tiltZ = Math.cos(ang * 1.1) * 0.045;

  const cycle = ((timeSec / b.burnerPeriod + b.burnerPhase) % 1 + 1) % 1;
  // ~1.2 s bright burner pulse within each 5.5..9s cycle
  const burnerIntensity = cycle < 0.18 ? Math.sin((cycle / 0.18) * Math.PI) : 0;

  return { x, y, z, yaw, tiltX, tiltZ, burnerIntensity };
}

/** True when active severe weather near (x, z) should ground sightseeing balloons. */
export function isStormOverBalloon(weather: readonly WeatherCell[] | undefined, x: number, z: number): boolean {
  if (!weather || weather.length === 0) return false;
  for (const c of weather) {
    if (c.type === 'tornado' || c.type === 'storm') {
      if (Math.hypot(c.x - x, c.y - z) <= c.radius + 8) return true;
    }
  }
  return precipitationAt(weather, x, z, 6) > 0.45;
}

/** Builds the faceted multi-gore hot air balloon geometry (unit scale, basket bottom at y = 0). */
export function buildHotAirBalloonGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const emis: number[] = [];
  const tint: number[] = [];
  const limb: number[] = [];
  const tmpC = new THREE.Color();

  const pushTri = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    hex: number,
    t = 0,
    e = 0
  ): void => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    tmpC.setHex(hex);
    for (const p of [a, b, c]) {
      pos.push(p[0], p[1], p[2]);
      nor.push(nx, ny, nz);
      col.push(tmpC.r, tmpC.g, tmpC.b);
      emis.push(e);
      tint.push(t);
      limb.push(0, 0, 0);
    }
  };

  const pushQuad = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    d: readonly [number, number, number],
    hex: number,
    t = 0,
    e = 0
  ): void => {
    pushTri(a, b, c, hex, t, e);
    pushTri(a, c, d, hex, t, e);
  };

  const pushBox = (
    cx: number,
    y0: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    hex: number,
    t = 0,
    e = 0
  ): void => {
    const hx = sx * 0.5, hz = sz * 0.5, y1 = y0 + sy;
    const p000: [number, number, number] = [cx - hx, y0, cz - hz];
    const p100: [number, number, number] = [cx + hx, y0, cz - hz];
    const p110: [number, number, number] = [cx + hx, y0, cz + hz];
    const p010: [number, number, number] = [cx - hx, y0, cz + hz];
    const p001: [number, number, number] = [cx - hx, y1, cz - hz];
    const p101: [number, number, number] = [cx + hx, y1, cz - hz];
    const p111: [number, number, number] = [cx + hx, y1, cz + hz];
    const p011: [number, number, number] = [cx - hx, y1, cz + hz];
    pushQuad(p001, p011, p111, p101, hex, t, e);
    pushQuad(p010, p110, p111, p011, hex, t, e);
    pushQuad(p100, p000, p001, p101, hex, t, e);
    pushQuad(p110, p100, p101, p111, hex, t, e);
    pushQuad(p000, p010, p011, p001, hex, t, e);
    pushQuad(p000, p100, p110, p010, hex, t, e);
  };

  // 1. Wicker gondola basket (y = 0..0.075)
  pushBox(0, 0.0, 0, 0.088, 0.068, 0.088, 0x9b6b3c);
  pushBox(0, 0.068, 0, 0.098, 0.014, 0.098, 0x7c5029);

  // 2. Four corner rigging cables from basket rim up to envelope throat (y = 0.08..0.18)
  const ropeCol = 0x3b424c;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      pushBox(sx * 0.044, 0.08, sz * 0.044, 0.008, 0.105, 0.008, ropeCol);
    }
  }

  // 3. Burner glow coil at throat (y = 0.155..0.195; HDR amber glow in emissive band)
  pushBox(0, 0.155, 0, 0.042, 0.036, 0.042, 0xffaa33, 0, 1.85);

  // 4. Teardrop envelope: 10-sided gore rings with alternating cream/white & vivid tinted gores
  const seg = 10;
  const profile: ReadonlyArray<readonly [number, number]> = [
    [0.175, 0.065],
    [0.245, 0.145],
    [0.345, 0.235],
    [0.455, 0.270],
    [0.560, 0.240],
    [0.640, 0.150],
    [0.685, 0.050],
  ];
  const creamHex = 0xfaf5eb;
  const tintWhiteHex = 0xffffff;

  for (let r = 0; r < profile.length - 1; r++) {
    const [y0, r0] = profile[r];
    const [y1, r1] = profile[r + 1];
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const p00: [number, number, number] = [c0 * r0, y0, s0 * r0];
      const p10: [number, number, number] = [c1 * r0, y0, s1 * r0];
      const p11: [number, number, number] = [c1 * r1, y1, s1 * r1];
      const p01: [number, number, number] = [c0 * r1, y1, s0 * r1];
      const isTintedGore = i % 2 === 0;
      const hex = isTintedGore ? tintWhiteHex : creamHex;
      const t = isTintedGore ? 1 : 0;
      // Subtle warm glow on lower throat ring
      const e = r === 0 ? 0.35 : 0;
      pushQuad(p00, p10, p11, p01, hex, t, e);
    }
  }
  // Crown cap
  const [topY, topR] = profile[profile.length - 1];
  const apex: [number, number, number] = [0, topY + 0.024, 0];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const isTinted = i % 2 === 0;
    pushTri(
      [Math.cos(a0) * topR, topY, Math.sin(a0) * topR],
      [Math.cos(a1) * topR, topY, Math.sin(a1) * topR],
      apex,
      isTinted ? tintWhiteHex : creamHex,
      isTinted ? 1 : 0
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aEmis', new THREE.Float32BufferAttribute(emis, 1));
  geo.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 1));
  geo.setAttribute('aLimb', new THREE.Float32BufferAttribute(limb, 3));
  geo.computeBoundingSphere();
  return geo;
}

export class HotAirBalloons3D {
  private readonly mesh: THREE.InstancedMesh;
  private readonly geo: THREE.BufferGeometry;
  private readonly swingAttr: THREE.InstancedBufferAttribute;
  private anchors: BalloonAnchor[] = [];
  private lastTilesRef: unknown = null;
  private lastRescanTick = -100;
  public lastActive = 0;

  private readonly _m = new THREE.Matrix4();
  private readonly _p = new THREE.Vector3();
  private readonly _q = new THREE.Quaternion();
  private readonly _e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _s = new THREE.Vector3(BALLOON_CFG.scale, BALLOON_CFG.scale, BALLOON_CFG.scale);
  private readonly _c = new THREE.Color();

  constructor(parent: THREE.Group) {
    this.geo = buildHotAirBalloonGeometry();
    const cap = BALLOON_CFG.maxBalloons;
    const swings = new Float32Array(cap);
    this.swingAttr = new THREE.InstancedBufferAttribute(swings, 1);
    this.swingAttr.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aSwing', this.swingAttr);

    this.mesh = new THREE.InstancedMesh(this.geo, getDynamicVehicleMaterial(), cap);
    this.mesh.name = 'dyn-hot-air-balloons';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this._c.setHex(0xffffff));
    if (this.mesh.instanceColor) this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  public invalidate(): void {
    this.lastTilesRef = null;
    this.lastRescanTick = -100;
  }

  public update(
    state: WorldState,
    meshCache: TerrainMeshCache,
    timeSec: number,
    nightFactor: number,
    tx: number,
    tz: number,
    cullR: number,
    emitter: DynamicEmitter
  ): void {
    if (this.lastTilesRef !== state.tiles || Math.abs(state.totalTicks - this.lastRescanTick) >= 24) {
      this.lastTilesRef = state.tiles;
      this.lastRescanTick = state.totalTicks;
      this.anchors = computeBalloonFleetPlan(state, meshCache);
    }

    let count = 0;
    const cull2 = cullR <= 0 ? -1 : (cullR + 8) * (cullR + 8);
    if (cullR > 0 && nightFactor <= BALLOON_CFG.maxNight && this.anchors.length > 0) {
      for (let i = 0; i < this.anchors.length; i++) {
        const b = this.anchors[i];
        const pose = evaluateBalloonPose(b, timeSec);
        if (cull2 > 0 && (pose.x - tx) ** 2 + (pose.z - tz) ** 2 > cull2) continue;
        if (isStormOverBalloon(state.weather, pose.x, pose.z)) continue;
        if (count >= BALLOON_CFG.maxBalloons) break;

        this._p.set(pose.x, pose.y, pose.z);
        this._e.set(pose.tiltX, pose.yaw, pose.tiltZ, 'YXZ');
        this._quatFromEuler();
        this._m.compose(this._p, this._q, this._s);
        this.mesh.setMatrixAt(count, this._m);
        this.mesh.setColorAt(count, this._c.setHex(b.colorHex));
        count++;

        const groundY = Math.max(WATER_Y, groundHeightAt(meshCache, state.tiles, pose.x, pose.z));
        const sh = computeAirShadow(pose.y - groundY, 0.34, 0.34, 0.28);
        emitter.emitContactShadow?.(pose.x, groundY + 0.012, pose.z, 0, 0, 1, sh.w, sh.l, sh.alpha);

        // Warm burner glow pulse inside envelope throat (especially vivid at dusk/golden hour)
        const glow = pose.burnerIntensity * (0.45 + 0.55 * Math.min(1, nightFactor * 1.4));
        if (glow > 0.08) {
          emitter.emitLight(pose.x, pose.y + 0.19, pose.z, 1.4 * glow, 0.78 * glow, 0.24 * glow, 0.34);
        }
      }
    }

    this.lastActive = count;
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (count > 0) {
      markUsedRange(this.mesh.instanceMatrix, count);
      if (this.mesh.instanceColor) markUsedRange(this.mesh.instanceColor, count);
    }
  }

  private _quatFromEuler(): void {
    this._q.setFromEuler(this._e);
  }

  public dispose(): void {
    this.mesh.dispose();
    this.mesh.removeFromParent();
    this.geo.dispose();
  }
}
