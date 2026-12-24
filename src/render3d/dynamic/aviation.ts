/**
 * Planes for modular airports (docs/features/aviation.md): a render-only, fixed-size instanced pool.
 *
 * Why render-only: the sim needs only the airport tier (sim/aviation.ts), not individual aircraft, so planes are not
 * `UnitRole`s and never count against the 260-unit cap. Each operating modular airport flies `tier` planes (1..3),
 * one per apron stand, each on the deterministic loop in aviationLogic.ts, staggered so they do not all move at once.
 * Classic one-piece airports keep their own planes in tourismVehicles.ts.
 *
 * Cost: two InstancedMeshes (near model 240 tris, far model 60 tris), AVIATION_PLANE_CAP instances each, no
 * allocation per frame, `count = 0; visible = false` when idle. Airports beyond `cullR + 14` of the camera target and
 * planes beyond `cullR + 6` are skipped; beyond AVIATION_LOD.nearDist (or at far zoom) planes use the far model.
 * Nav lights (red port, green starboard, white tail) are baked into the model in the dynamic material's
 * self-coloured band 1.05..2.85, which the shader multiplies by the night factor, so they glow at night and are off in
 * daylight. The white wing strobes and the red belly beacon are LightDotPool flashes, emitted only at night.
 *
 * [review-fix] A third InstancedMesh draws a soft blob shadow under every plane (flat fan, vertex alpha falloff, fades
 * with height) so planes sit on the apron and runway instead of floating. At night every operating airfield also emits
 * its runway edge / threshold / connector lights as LightDotPool beacons (about 34 dots), which keep a minimum pixel
 * size at gameplay zoom where the baked 0.02-unit lenses shrink to a pinpoint.
 */
import * as THREE from 'three';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { getTerrainMeshCache } from '../../render/sprites.ts';
import type { WorldState } from '../../sim/engine.ts';
import { collectAirportComplexes, isAirportPieceOperating, isAirportStructure } from '../../sim/aviation.ts';
import { isMultiTilePrimary } from '../../sim/constants.ts';
import { MAP_SIZE, type Tile } from '../../types.ts';
import { WATER_Y, groundHeightAt, hash01, isWaterTile } from '../coords3d.ts';
import { rgb } from '../geoKit.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { AIRFIELD_LAYOUT, airfieldLightSpots, type AirfieldLightSpot } from '../buildings/aviationBuildings.ts';
import { resolveRideLotFrame } from '../buildings/ridePaths.ts';
import { getDynamicDepthMaterial, getDynamicVehicleMaterial } from './materials.ts';
import { VehicleGeoBuilder } from './models.ts';
import {
  DEFAULT_FLIGHT_GEOM,
  PLANE_CYCLE_SEC,
  createPlaneSample,
  planesForTier,
  samplePlane,
  type AirfieldFlightGeom,
} from './aviationLogic.ts';
import { LIVING_WORLD_RESCAN, RescanGate, type RescanFrameBudget } from './kineticInfra.ts';
import type { DynamicEmitter } from './types.ts';

export const AVIATION_PLANE_CAP = 24;
export const AVIATION_LOD = { nearDist: 22 } as const;
/** Seconds between tier re-evaluations from the cached airport tiles (power or road changes, no map scan). */
export const AVIATION_TIER_REFRESH_SEC = 2;

/** Runway light dot diameter (world units): just above the beacon threshold so it keeps a minimum pixel size. */
export const RUNWAY_LIGHT_SIZE = 0.04; // [ad11] was 0.037: runway lights are beacons, not car lamps (see LIGHT_LAMP_MAX_SIZE)

const LIVERIES = [0x1d4ed8, 0xc42636, 0x0f766e, 0xd97706, 0x6d28d9, 0x0284c7] as const;

const BODY = rgb('#eef1f4');
const BELLY = rgb('#c9d1da');
const WING = rgb('#d3d9df');
const ENGINE = rgb('#59626d');
const COCKPIT = rgb('#243648');
const WINDOWS = rgb('#2c3b4c');
const NAV_RED = rgb('#ff2a2a');
const NAV_GREEN = rgb('#28e35a');
const NAV_WHITE = rgb('#ffffff');

/** Radius of the plane shadow blob's ground footprint (x = span half, z = length half) before the height growth. */
const SHADOW_HALF_X = 0.23;
const SHADOW_HALF_Z = 0.25;
const SHADOW_SEGMENTS = 14;
/** Peak shadow strength on the ground and the height (world units) over which it fades down to SHADOW_MIN. */
const SHADOW_MAX = 0.5;
const SHADOW_MIN = 0.1;
const SHADOW_FADE_HEIGHT = 0.9;

/** Flat soft disc: centre vertex colour 1, rim 0 (the red channel is the shadow alpha, see shadowMaterial). */
export function buildPlaneShadowGeo(): THREE.BufferGeometry {
  const pos: number[] = [0, 0, 0];
  const col: number[] = [1, 1, 1];
  for (let i = 0; i < SHADOW_SEGMENTS; i++) {
    const a = (i / SHADOW_SEGMENTS) * Math.PI * 2;
    pos.push(Math.cos(a), 0, Math.sin(a));
    col.push(0, 0, 0);
  }
  const idx: number[] = [];
  for (let i = 0; i < SHADOW_SEGMENTS; i++) idx.push(0, 1 + ((i + 1) % SHADOW_SEGMENTS), 1 + i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

function createShadowMaterial(): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: 0x000000, vertexColors: true, transparent: true, depthWrite: false, fog: false });
  m.polygonOffset = true;
  m.polygonOffsetFactor = -2;
  m.polygonOffsetUnits = -2;
  // vColor = vertex colour x instance colour: its red channel is the alpha (soft rim x height fade).
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.a *= vColor.r;');
  };
  m.customProgramCacheKey = () => 'iso-plane-shadow-v1';
  return m;
}

/** Near model: forward +Z, port (left) wing +X, length ~0.46, span ~0.44, wheels at y = 0. */
export function buildAviationPlaneGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Fuselage, belly, nose and tail cone
  b.box(0, 0.03, 0.0, 0.06, 0.05, 0.34, BODY, { top: BODY });
  b.box(0, 0.022, 0.0, 0.056, 0.01, 0.3, BELLY);
  b.taperedBox(0, 0.03, 0.2, 0.06, 0.06, 0.03, 0.03, 0.045, 0.012, BODY);
  b.taperedBox(0, 0.036, -0.2, 0.05, 0.06, 0.02, 0.03, 0.035, -0.012, BODY);
  // Cockpit glass and a cabin window band (night-warm windows band 0.01..1.05)
  b.box(0, 0.062, 0.178, 0.044, 0.012, 0.03, COCKPIT);
  b.box(0.0305, 0.05, 0.0, 0.002, 0.012, 0.26, WINDOWS, { e: 0.55 });
  b.box(-0.0305, 0.05, 0.0, 0.002, 0.012, 0.26, WINDOWS, { e: 0.55 });
  // Livery cheat line (tinted)
  b.box(0.0306, 0.036, 0.0, 0.002, 0.008, 0.3, BODY, { t: 1 });
  b.box(-0.0306, 0.036, 0.0, 0.002, 0.008, 0.3, BODY, { t: 1 });
  // Wings, tailplane, fin (fin tinted)
  b.box(0, 0.04, 0.01, 0.44, 0.008, 0.085, WING);
  b.box(0, 0.062, -0.2, 0.17, 0.006, 0.045, WING);
  b.box(0, 0.068, -0.205, 0.008, 0.09, 0.06, BODY, { t: 1 });
  // Engines under the wings
  b.box(0.1, 0.018, 0.03, 0.03, 0.026, 0.07, ENGINE);
  b.box(-0.1, 0.018, 0.03, 0.03, 0.026, 0.07, ENGINE);
  // Gear
  b.box(0, 0.0, 0.15, 0.008, 0.022, 0.008, ENGINE);
  b.box(0.04, 0.0, -0.01, 0.01, 0.022, 0.01, ENGINE);
  b.box(-0.04, 0.0, -0.01, 0.01, 0.022, 0.01, ENGINE);
  // Nav lights: red port (+X), green starboard (-X), white tail. Band 1.05..2.85: night only.
  b.box(0.222, 0.04, 0.0, 0.01, 0.01, 0.014, NAV_RED, { e: 2.35 });
  b.box(-0.222, 0.04, 0.0, 0.01, 0.01, 0.014, NAV_GREEN, { e: 2.35 });
  b.box(0, 0.04, -0.235, 0.01, 0.01, 0.01, NAV_WHITE, { e: 2.35 });
  return b.toGeometry();
}

/** Far model: fuselage, wing and fin only, plus the two wingtip nav lights. */
export function buildAviationPlaneFarGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  b.box(0, 0.02, 0, 0.06, 0.06, 0.44, BODY);
  b.box(0, 0.04, 0.01, 0.44, 0.01, 0.09, WING);
  b.box(0, 0.06, -0.2, 0.01, 0.09, 0.06, BODY, { t: 1 });
  b.box(0.222, 0.04, 0.0, 0.012, 0.012, 0.016, NAV_RED, { e: 2.35 });
  b.box(-0.222, 0.04, 0.0, 0.012, 0.012, 0.016, NAV_GREEN, { e: 2.35 });
  return b.toGeometry();
}

interface Pool {
  mesh: THREE.InstancedMesh;
  geo: THREE.BufferGeometry;
  count: number;
}

function createPool(parent: THREE.Group, name: string, geo: THREE.BufferGeometry, cap: number): Pool {
  const swing = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
  swing.setUsage(THREE.StaticDrawUsage);
  geo.setAttribute('aSwing', swing);
  const mesh = new THREE.InstancedMesh(geo, getDynamicVehicleMaterial(), cap);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.customDepthMaterial = getDynamicDepthMaterial();
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color(0xffffff));
  if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.visible = false;
  parent.add(mesh);
  return { mesh, geo, count: 0 };
}

/** One airport the pool flies planes for. */
export interface AviationSite {
  /** Airfield anchor tile and owner (for live operating checks). */
  tx: number;
  ty: number;
  civId: number;
  /** Canonical frame: runway along U. */
  cx: number;
  cz: number;
  y0: number;
  Ux: number;
  Uz: number;
  Vx: number;
  Vz: number;
  geom: AirfieldFlightGeom;
  planes: number;
  seed: number;
  operating: boolean;
}

export interface AviationActiveCounts {
  near: number;
  far: number;
  sites: number;
}

/** Which side of the runway (local v) has more water within a few tiles: the circuit flies over the bay. */
function pickCircuitSide(tiles: Tile[][], s: { cx: number; cz: number; Ux: number; Uz: number; Vx: number; Vz: number }): 1 | -1 {
  let plus = 0;
  let minus = 0;
  for (let du = -3; du <= 3; du++) {
    for (let dv = 1; dv <= 5; dv++) {
      for (const sgn of [1, -1]) {
        const x = Math.floor(s.cx + du * s.Ux + sgn * dv * s.Vx);
        const z = Math.floor(s.cz + du * s.Uz + sgn * dv * s.Vz);
        if (isWaterTile(tiles[z]?.[x])) {
          if (sgn > 0) plus++;
          else minus++;
        }
      }
    }
  }
  return plus > minus ? 1 : -1;
}

/** Builds the flight site for an airfield primary tile (exported for tests). */
export function makeAviationSite(tiles: Tile[][], t: Tile, tier: number): AviationSite {
  const fr = resolveRideLotFrame(tiles, t, t.x, t.y);
  let { Ux, Uz, Vx, Vz } = fr;
  if (fr.hu < fr.hv) {
    // Canonical long-U frame (same rule as aviationBuildings.ts ctxOf): rotate one quarter turn.
    const r = (fr.rot + 1) % 4;
    const V = [[0, 1], [1, 0], [0, -1], [-1, 0]][r];
    const U = [[1, 0], [0, -1], [-1, 0], [0, 1]][r];
    Ux = U[0];
    Uz = U[1];
    Vx = V[0];
    Vz = V[1];
  }
  const base = { cx: fr.cx, cz: fr.cz, Ux, Uz, Vx, Vz };
  const geom: AirfieldFlightGeom = {
    ...DEFAULT_FLIGHT_GEOM,
    runwayV: AIRFIELD_LAYOUT.runwayV,
    runwayHalfU: AIRFIELD_LAYOUT.runwayHalfU,
    runwayY: AIRFIELD_LAYOUT.runwayY + 0.004,
    taxiV: AIRFIELD_LAYOUT.taxiV,
    apronV: AIRFIELD_LAYOUT.apronV,
    connectorLeftU: AIRFIELD_LAYOUT.connectorU[0],
    connectorRightU: AIRFIELD_LAYOUT.connectorU[1],
    circuitSide: pickCircuitSide(tiles, base),
  };
  return {
    tx: t.x,
    ty: t.y,
    civId: t.ownerCivId ?? -1,
    ...base,
    y0: fr.y0,
    geom,
    planes: planesForTier(tier, AIRFIELD_LAYOUT.standU.length),
    seed: hash01(t.x, t.y, 977),
    operating: tier > 0,
  };
}

export class AviationPlanes3D {
  public readonly group = new THREE.Group();
  private readonly near: Pool;
  private readonly far: Pool;
  private readonly pools: readonly Pool[];
  private readonly shadow: Pool;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  public readonly rescanGate = new RescanGate(100, LIVING_WORLD_RESCAN.minIntervalSec);
  /** Airport-structure tiles found by the last full scan (the tier refresh reads only these). */
  private readonly candidates: Tile[] = [];
  private sites: AviationSite[] = [];
  private lastTierRefresh = -Infinity;
  private disposed = false;

  private readonly _s = createPlaneSample();
  private readonly _mat = new THREE.Matrix4();
  private readonly _basis = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3(1, 1, 1);
  private readonly _col = new THREE.Color();
  private readonly _fwd = new THREE.Vector3();
  private readonly _right0 = new THREE.Vector3();
  private readonly _up0 = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _worldUp = new THREE.Vector3(0, 1, 0);
  private readonly _shQuat = new THREE.Quaternion();
  private readonly _shScale = new THREE.Vector3(1, 1, 1);
  private readonly _lightSpots: readonly AirfieldLightSpot[] = airfieldLightSpots();

  constructor(root: THREE.Group) {
    this.group.name = 'aviation-planes-3d';
    root.add(this.group);
    this.near = createPool(this.group, 'aviation-planes-near', buildAviationPlaneGeo(), AVIATION_PLANE_CAP);
    this.far = createPool(this.group, 'aviation-planes-far', buildAviationPlaneFarGeo(), AVIATION_PLANE_CAP);
    this.pools = [this.near, this.far];
    // [review-fix] blob shadows (own material: black, alpha from the red channel of vertex x instance colour)
    this.shadowMat = createShadowMaterial();
    const shGeo = buildPlaneShadowGeo();
    const shMesh = new THREE.InstancedMesh(shGeo, this.shadowMat, AVIATION_PLANE_CAP);
    shMesh.name = 'aviation-plane-shadows';
    shMesh.frustumCulled = false;
    shMesh.castShadow = false;
    shMesh.receiveShadow = false;
    shMesh.renderOrder = 1;
    shMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    shMesh.setColorAt(0, new THREE.Color(1, 1, 1));
    if (shMesh.instanceColor) shMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    shMesh.count = 0;
    shMesh.visible = false;
    this.group.add(shMesh);
    this.shadow = { mesh: shMesh, geo: shGeo, count: 0 };
  }

  public invalidate(): void {
    this.rescanGate.invalidate();
    this.candidates.length = 0;
    this.sites = [];
    this.lastTierRefresh = -Infinity;
  }

  public getSites(): readonly AviationSite[] {
    return this.sites;
  }

  public getActiveCounts(): AviationActiveCounts {
    return { near: this.near.count, far: this.far.count, sites: this.sites.length };
  }

  private rescan(state: WorldState, timeSec: number, deferRebuild: boolean, budget?: RescanFrameBudget | null): void {
    if (this.rescanGate.check(state, timeSec, deferRebuild, budget)) {
      this.candidates.length = 0;
      const tiles = state.tiles;
      for (let y = 0; y < MAP_SIZE; y++) {
        const row = tiles[y];
        if (!row) continue;
        for (let x = 0; x < MAP_SIZE; x++) {
          const t = row[x];
          if (t && t.ownerCivId !== null && isAirportStructure(t.structure) && isMultiTilePrimary(t)) this.candidates.push(t);
        }
      }
      this.lastTierRefresh = -Infinity;
    }
    // Wall clock when the dynamic layer passes one (keeps refreshing while the animation clock is frozen).
    const clock = budget && Number.isFinite(budget.nowSec) ? budget.nowSec : timeSec;
    if (clock - this.lastTierRefresh < AVIATION_TIER_REFRESH_SEC && clock >= this.lastTierRefresh) {
      this.syncOperating(state.tiles);
      return;
    }
    this.lastTierRefresh = clock;
    this.rebuildSites(state.tiles);
  }

  /** Recompute complexes and tiers from the cached candidate tiles (no map scan). */
  private rebuildSites(tiles: Tile[][]): void {
    const civIds: number[] = [];
    for (const t of this.candidates) {
      if (t.ownerCivId !== null && t.structure === 'airfield' && !civIds.includes(t.ownerCivId)) civIds.push(t.ownerCivId);
    }
    const next: AviationSite[] = [];
    for (const civId of civIds) {
      const complexes = collectAirportComplexes(tiles, civId, this.candidates);
      for (const c of complexes) {
        if (c.kind !== 'modular') continue;
        const t = tiles[c.anchorY]?.[c.anchorX];
        if (!t) continue;
        next.push(makeAviationSite(tiles, t, c.tier));
      }
    }
    this.sites = next;
  }

  private syncOperating(tiles: Tile[][]): void {
    for (const s of this.sites) {
      const t = tiles[s.ty]?.[s.tx];
      s.operating = s.planes > 0 && !!t && t.structure === 'airfield' && isAirportPieceOperating(t);
    }
  }

  public update(
    state: WorldState,
    timeSec: number,
    nightFactor: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter: DynamicEmitter,
    farLod = false,
    deferRebuild = false,
    budget?: RescanFrameBudget | null
  ): void {
    if (this.disposed) return;
    const time = Number.isFinite(timeSec) ? timeSec : 0;
    this.rescan(state, time, deferRebuild, budget);
    this.near.count = 0;
    this.far.count = 0;
    this.shadow.count = 0;
    if (cullR > 0) this.emitPlanes(state.tiles, getTerrainMeshCache(), time, Number.isFinite(nightFactor) ? nightFactor : 0, targetX, targetZ, cullR, emitter, farLod);
    for (let i = 0; i <= this.pools.length; i++) {
      const p = i < this.pools.length ? this.pools[i] : this.shadow;
      p.mesh.count = p.count;
      p.mesh.visible = p.count > 0;
      if (p.count > 0) {
        markUsedRange(p.mesh.instanceMatrix, p.count);
        if (p.mesh.instanceColor) markUsedRange(p.mesh.instanceColor, p.count);
      }
    }
  }

  private emitPlanes(
    tiles: Tile[][],
    mesh: TerrainMeshCache,
    time: number,
    night: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter: DynamicEmitter,
    farLod: boolean
  ): void {
    const siteR = cullR + 14;
    const planeR2 = (cullR + 6) * (cullR + 6);
    const lodR2 = AVIATION_LOD.nearDist * AVIATION_LOD.nearDist;
    const s = this._s;
    for (let i = 0; i < this.sites.length; i++) {
      const site = this.sites[i];
      if (!site.operating || site.planes <= 0) continue;
      const dxs = site.cx - targetX;
      const dzs = site.cz - targetZ;
      if (dxs * dxs + dzs * dzs > siteR * siteR) continue;
      for (let k = 0; k < site.planes; k++) {
        const standU = AIRFIELD_LAYOUT.standU[k % AIRFIELD_LAYOUT.standU.length];
        const offset = (site.seed + k / site.planes) * PLANE_CYCLE_SEC;
        samplePlane(time, site.geom, standU, offset, s);
        const wx = site.cx + s.u * site.Ux + s.v * site.Vx;
        const wz = site.cz + s.u * site.Uz + s.v * site.Vz;
        const wy = site.y0 + s.y;
        const dx = wx - targetX;
        const dz = wz - targetZ;
        const d2 = dx * dx + dz * dz;
        if (d2 > planeR2) continue;
        const pool = farLod || d2 > lodR2 ? this.far : this.near;
        if (pool.count >= AVIATION_PLANE_CAP) continue;
        this.composeMatrix(site, wx, wy, wz);
        const idx = pool.count++;
        pool.mesh.setMatrixAt(idx, this._mat);
        pool.mesh.setColorAt(idx, this._col.setHex(LIVERIES[(i * 3 + k) % LIVERIES.length]));
        if (night > 0.15 && pool === this.near) this.emitNightLights(time, night, k, site.seed, wx, wy, wz, emitter);
        this.emitShadow(site, tiles, mesh, wx, wy, wz, s.airborne);
      }
      if (night > 0.15 && dxs * dxs + dzs * dzs <= (cullR + 4) * (cullR + 4)) this.emitRunwayLights(site, night, emitter);
    }
  }

  /** Soft blob under a plane: stays tight and dark on the ground, grows and fades as the plane climbs. */
  private emitShadow(
    site: AviationSite,
    tiles: Tile[][],
    mesh: TerrainMeshCache,
    wx: number,
    wy: number,
    wz: number,
    airborne: boolean
  ): void {
    const sh = this.shadow;
    if (sh.count >= AVIATION_PLANE_CAP) return;
    const groundY = airborne ? Math.max(WATER_Y, groundHeightAt(mesh, tiles, wx, wz)) : site.y0 + site.geom.runwayY;
    const h = Math.max(0, wy - groundY);
    const a = Math.max(SHADOW_MIN, SHADOW_MAX * (1 - h / SHADOW_FADE_HEIGHT));
    const grow = 1 + h * 0.35;
    const yaw = Math.atan2(this._fwd.x, this._fwd.z);
    this._shQuat.setFromAxisAngle(this._worldUp, yaw);
    this._shScale.set(SHADOW_HALF_X * grow, 1, SHADOW_HALF_Z * grow);
    this._pos.set(wx, groundY + 0.006, wz);
    this._mat.compose(this._pos, this._shQuat, this._shScale);
    const idx = sh.count++;
    sh.mesh.setMatrixAt(idx, this._mat);
    sh.mesh.setColorAt(idx, this._col.setRGB(a, a, a));
  }

  /** Night: runway edge (amber), threshold (green) and connector (blue) lights as beacon-sized glow dots. */
  private emitRunwayLights(site: AviationSite, night: number, emitter: DynamicEmitter): void {
    const g = night > 1 ? 1 : night;
    const y = site.y0 + site.geom.runwayY + 0.016;
    const spots = this._lightSpots;
    for (let i = 0; i < spots.length; i++) {
      const sp = spots[i];
      const wx = site.cx + sp.u * site.Ux + sp.v * site.Vx;
      const wz = site.cz + sp.u * site.Uz + sp.v * site.Vz;
      if (sp.kind === 'edge') emitter.emitLight(wx, y, wz, 1.5 * g, 1.1 * g, 0.5 * g, RUNWAY_LIGHT_SIZE);
      else if (sp.kind === 'green') emitter.emitLight(wx, y, wz, 0.25 * g, 1.6 * g, 0.6 * g, RUNWAY_LIGHT_SIZE);
      else emitter.emitLight(wx, y, wz, 0.2 * g, 0.7 * g, 1.6 * g, RUNWAY_LIGHT_SIZE);
    }
  }

  private composeMatrix(site: AviationSite, wx: number, wy: number, wz: number): void {
    const s = this._s;
    const cp = Math.cos(s.pitch);
    const sp = Math.sin(s.pitch);
    const du = s.hu * cp;
    const dv = s.hv * cp;
    this._fwd.set(du * site.Ux + dv * site.Vx, sp, du * site.Uz + dv * site.Vz);
    if (this._fwd.lengthSq() < 1e-10) this._fwd.set(site.Vx, 0, site.Vz);
    this._fwd.normalize();
    this._right0.crossVectors(this._worldUp, this._fwd);
    if (this._right0.lengthSq() < 1e-8) this._right0.set(1, 0, 0);
    else this._right0.normalize();
    this._up0.crossVectors(this._fwd, this._right0).normalize();
    const cb = Math.cos(s.bank);
    const sb = Math.sin(s.bank);
    this._right.set(
      this._right0.x * cb + this._up0.x * sb,
      this._right0.y * cb + this._up0.y * sb,
      this._right0.z * cb + this._up0.z * sb
    );
    this._up.set(
      -this._right0.x * sb + this._up0.x * cb,
      -this._right0.y * sb + this._up0.y * cb,
      -this._right0.z * sb + this._up0.z * cb
    );
    this._basis.makeBasis(this._right, this._up, this._fwd);
    this._quat.setFromRotationMatrix(this._basis);
    this._pos.set(wx, wy, wz);
    this._mat.compose(this._pos, this._quat, this._scale);
  }

  /** Night-only flashes: white wingtip strobes while airborne, red belly beacon whenever the engines run. */
  private emitNightLights(
    time: number,
    night: number,
    k: number,
    seed: number,
    wx: number,
    wy: number,
    wz: number,
    emitter: DynamicEmitter
  ): void {
    const s = this._s;
    const g = 2.4 * night;
    const phase = (time * 1.3 + k * 0.37 + seed) % 1;
    if (s.airborne && phase < 0.12) {
      const half = 0.222;
      emitter.emitLight(wx + this._right.x * half, wy + 0.04 + this._right.y * half, wz + this._right.z * half, g, g, g * 1.08, 0.05);
      emitter.emitLight(wx - this._right.x * half, wy + 0.04 - this._right.y * half, wz - this._right.z * half, g, g, g * 1.08, 0.05);
    }
    if (s.phase !== 'parked' && phase > 0.5 && phase < 0.62) {
      emitter.emitLight(wx + this._up.x * 0.09, wy + this._up.y * 0.09, wz + this._up.z * 0.09, g * 1.2, g * 0.12, g * 0.1, 0.045);
    }
    if (s.landingLights) {
      emitter.emitLight(wx + this._fwd.x * 0.24, wy + 0.03 + this._fwd.y * 0.24, wz + this._fwd.z * 0.24, 2.2 * g, 2.1 * g, 1.8 * g, 0.06);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const p of [...this.pools, this.shadow]) {
      p.mesh.dispose();
      p.mesh.removeFromParent();
      p.geo.dispose();
    }
    this.shadowMat.dispose();
    this.sites = [];
    this.candidates.length = 0;
    this.rescanGate.invalidate();
    this.group.removeFromParent();
    this.group.clear();
  }
}
