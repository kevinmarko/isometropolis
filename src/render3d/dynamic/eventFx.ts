/**
 * Visuals for `state.events` (sim/events.ts): football, soccer, concerts, parades and exhibitions.
 *
 * What the player sees:
 *  - announced: a pulsing ring on the venue's roof and a light column, bunting going up along a parade route
 *  - arriving / egress: small groups of people walking along the roads toward the venue, and back out afterwards
 *  - live: the floodlit venue (glow on the ground and above the roof), searchlight beams at night, fireworks (concerts,
 *    kickoff and the final quarter of a game, the end of a parade), and a parade train of floats and marchers with
 *    confetti moving along `event.route`
 *  - done: the lights and bunting fade out
 *
 * Everything is drawn from two instanced billboard batches (1 draw call each, no per-object meshes): `alpha`
 * (confetti, bunting) and `add` (glow, rings, beams, sparks). People and floats reuse the dynamic layer's `pedestrian`
 * and `parade_float` archetypes through the emitter. With no events near the camera `update` returns before touching
 * anything and both meshes are hidden, so the layer costs nothing.
 *
 * What each event draws (phase, attendance, route) is decided by the pure functions in `eventFxLogic.ts`.
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { isRoadPassable } from '../../sim/maritime.ts';
import { paradeFloatLineId } from '../../sim/spectacles.ts';
import type { CityEvent } from '../../types.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { terrainSurfaceHeightAt } from '../terrainField.ts';
import { WATER_Y, computeSeaLevelLift } from '../coords3d.ts';
import { measureTopY } from '../inspectHighlight.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { packPersonTint } from './peopleLook.ts';
import type { DynamicEmitter } from './types.ts';
import { beginRegattaFeed, createRegattaFeed, releaseRegattaFeed, MAX_REGATTA_RACES, type RegattaFeed } from './boats.ts';
import {
  type Beam,
  type DronePoint,
  type DroneRoofGrid,
  type DroneSteer,
  type RegattaPose,
  type CrowdState,
  type FireworkShow,
  type Burst,
  type ConfettiPiece,
  type FxEvent,
  type ParadeItem,
  type PolyPose,
  type Polyline,
  type ProgressTrack,
  type Spark,
  type Walker,
  CONFETTI_PER_FLOAT,
  DRONE_COUNT,
  DRONE_CORE_SIZE,
  DRONE_HALO_SIZE,
  REGATTA_FLEET,
  REGATTA_MAX_OFFSET,
  type RegattaGate,
  regattaGateOn,
  droneRoofHeight,
  DRONE_MAX_LIFT,
  DRONE_ROOF_CELLS,
  DRONE_ROOF_CLEARANCE,
  DRONE_ROOF_SCAN_MAX_Y,
  markDroneRoof,
  newDroneRoofGrid,
  newDroneSteer,
  pickFlownDroneShow,
  steerDroneShow,
  CROWD_COATS,
  CROWD_LOOKS,
  EVENT_STYLE,
  FESTIVE,
  PRIDE_RAINBOW,
  FIREWORK_RISE_SEC,
  FIREWORK_SLOTS,
  FIREWORK_SPARKS,
  FIREWORK_SPARK_LIFE,
  MAX_CROWD_PER_EVENT,
  MAX_CROWD_TOTAL,
  crowdBusy,
  droneAscent,
  droneFormationAt,
  droneShowStrength,
  paradeHeading,
  regattaBoatPoseOn,
  regattaLoop,
  regattaRaceProgress,
  regattaWinner,
  PARADE_ITEMS,
  advanceProgress,
  announceRing,
  approachPolyline,
  buntingLayout,
  burstFor,
  confettiPiece,
  crowdProfile,
  crowdSlotWalker,
  easeCrowdCount,
  newCrowdState,
  newFireworkShow,
  paradeProgressAfterLive,
  showActive,
  showLevelAt,
  updateFireworkShow,
  eventFade,
  fallbackPolylines,
  findApproachPaths,
  findBayFireworkPoint,
  fireworkLevel,
  fxHash,
  newProgressTrack,
  paradeItem,
  paradeProgress,
  pickVisibleEvents,
  polylineAt,
  routePolyline,
  searchlightBeam,
  searchlightCount,
  sparkAt,
  venueGlow,
} from './eventFxLogic.ts';

/** Particle shapes (the integer part of the `kind` channel; the fraction carries a per-particle seed). */
export const EVENT_FX_KIND = { disc: 0, spark: 1, flatDisc: 2, flatRing: 3, beam: 4, confetti: 5, pennant: 6, handFlag: 7, transFlag: 8, squareFlag: 9 } as const;

export const EVENT_FX_CFG = {
  /** Instance capacity of the two batches. */
  alphaCap: 700,
  /** A night drone show is 2 sprites per drone (`DRONE_COUNT`), the busiest frame also holds a firework display and a regatta's buoys. */
  addCap: 1500,
  /** Seconds between height re-measures for a venue whose geometry was not built yet. */
  remeasureSec: 0.8,
  /** Seconds between rebuilds of the crowd's road paths (new roads show up in the crowd). */
  pathRefreshSec: 20,
  /** Search depth in road tiles. */
  pathDepth: 14,
  pathCount: 5,
};

const VERT = /* glsl */ `
attribute vec3 aCenter;
attribute vec4 aParam;   // sizeX, sizeY, alpha, kind + seed
attribute vec3 aColor;
attribute vec2 aExtra;   // beam: sideways sway of the tip per unit of height
varying vec2 vUv;
varying vec4 vParam;
varying vec3 vColor;
void main() {
  vUv = position.xy;
  vParam = aParam;
  vColor = aColor;
  float kind = floor(aParam.w);
  vec4 mv = viewMatrix * vec4(aCenter, 1.0);
  if (kind > 1.5 && kind < 3.5) {
    // flat on the ground (or the roof): size is the half extent along world x / z
    vec3 w = aCenter + vec3(position.x * aParam.x, 0.0, position.y * aParam.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  } else {
    if (kind > 3.5 && kind < 4.5) {
      // light beam: anchored at its base, grows upward on screen, the tip sways sideways
      float v = position.y * 0.5 + 0.5;
      mv.xy += vec2(position.x * aParam.x + v * aExtra.x * aParam.y, v * aParam.y);
    } else if (kind > 6.5 && kind < 8.5) {
      // a flag on a stick: stands on its foot, the cloth flies to the right of the stick
      mv.xy += vec2((position.x + 1.0) * aParam.x, (position.y * 0.5 + 0.5) * aParam.y);
    } else if (kind > 5.5) {
      // pennant or square bunting: hangs from its top edge
      mv.xy += vec2(position.x * aParam.x, (position.y * 0.5 - 0.5) * aParam.y);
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
    // soft disc (glow, halo)
    float d = length(uv);
    a = 1.0 - smoothstep(0.1, 1.0, d);
    a *= a;
  } else if (kind < 1.5) {
    // firework spark: hot core with a soft halo
    float d = length(uv);
    a = pow(max(1.0 - smoothstep(0.0, 1.0, d), 1e-5), 2.2);
    col = mix(col, vec3(1.6), (1.0 - smoothstep(0.0, 0.35, d)) * 0.6);
  } else if (kind < 2.5) {
    float d = length(uv);
    a = pow(max(1.0 - smoothstep(0.0, 1.0, d), 1e-5), 1.6);
  } else if (kind < 3.5) {
    // rounded-square ring that matches a footprint
    vec2 a4 = uv * uv;
    a4 *= a4;
    float d = pow(max(a4.x + a4.y, 1e-5), 0.25);
    a = smoothstep(0.80, 0.90, d) * (1.0 - smoothstep(0.93, 1.0, d));
  } else if (kind < 4.5) {
    // searchlight: bright at the base, fading upward and sideways, with a slow shimmer
    float v = uv.y * 0.5 + 0.5;
    float w = 1.0 - smoothstep(0.0, 1.0, abs(uv.x));
    a = w * w * pow(max(1.0 - v, 1e-5), 1.3) * (0.88 + 0.12 * sin(uTime * 3.0 + seed * 9.0 + v * 4.0));
  } else if (kind < 5.5) {
    // confetti: a tumbling paper rectangle
    float flut = max(0.22, abs(sin(uTime * 7.0 + seed * 61.0)));
    float edge = max(abs(uv.x), abs(uv.y) / flut);
    a = 1.0 - smoothstep(0.78, 1.0, edge);
    col *= 0.7 + 0.3 * flut;
  } else if (kind > 8.5) {
    // square bunting
    a = 1.0 - smoothstep(0.84, 1.0, max(abs(uv.x), abs(uv.y)));
    col *= 0.86 + 0.14 * sin(uTime * 3.2 + seed * 20.0 + uv.x * 2.0);
  } else if (kind > 6.5) {
    // hand flag: the stick on the left, the striped cloth over the upper part (aColor is the light on it)
    float x = uv.x * 0.5 + 0.5;
    float v = uv.y * 0.5 + 0.5;
    float d = (0.96 - v + sin(uTime * 5.0 + seed * 20.0 - x * 4.0) * 0.035 * x) / 0.52;
    vec3 stripe;
    if (kind < 7.5) {
      stripe = d < 0.1667 ? vec3(0.78, 0.03, 0.03) : d < 0.3333 ? vec3(0.9, 0.27, 0.02) : d < 0.5 ? vec3(0.95, 0.68, 0.04)
        : d < 0.6667 ? vec3(0.03, 0.34, 0.08) : d < 0.8333 ? vec3(0.03, 0.13, 0.62) : vec3(0.22, 0.05, 0.4);
    } else {
      float k = abs(d - 0.5);
      stripe = k < 0.1 ? vec3(0.95) : k < 0.3 ? vec3(0.92, 0.4, 0.5) : vec3(0.12, 0.6, 0.93);
    }
    float cloth = step(0.0, d) * step(d, 1.0);
    float stick = step(x, 0.07);
    a = max(cloth, stick);
    col *= stick > 0.5 ? vec3(0.8, 0.76, 0.66) : stripe * (0.88 + 0.12 * sin(uTime * 5.0 + seed * 20.0 - x * 4.0));
  } else {
    // pennant: a triangle with its point down, fluttering
    float v = uv.y * 0.5 + 0.5;
    float x = uv.x + sin(uTime * 3.2 + seed * 20.0 + uv.y * 2.4) * 0.12 * (1.0 - v);
    a = 1.0 - smoothstep(v - 0.12, v, abs(x));
    col *= 0.8 + 0.2 * v;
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
  private readonly extra: THREE.InstancedBufferAttribute;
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
    this.extra = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aCenter', this.center);
    this.geo.setAttribute('aParam', this.param);
    this.geo.setAttribute('aColor', this.color);
    this.geo.setAttribute('aExtra', this.extra);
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
    b: number,
    ex = 0
  ): void {
    if (this.count >= this.cap || alpha <= 0.003) return;
    const i = this.count++;
    const c = this.center.array as Float32Array;
    const p = this.param.array as Float32Array;
    const k = this.color.array as Float32Array;
    const e = this.extra.array as Float32Array;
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
    e[i * 2] = ex;
    e[i * 2 + 1] = 0;
  }

  public commit(): void {
    const n = this.count;
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      markUsedRange(this.center, n);
      markUsedRange(this.param, n);
      markUsedRange(this.color, n);
      markUsedRange(this.extra, n);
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

interface EventInfo {
  track: ProgressTrack;
  base: number;
  top: number;
  /** Drone show: the landmark's own roof (`top` is the tallest roof within `DRONE_ROOF_REACH` tiles). */
  ownTop: number;
  /** Drone show: the roofs around the landmark (one-tile cells, measured once with the heights) and how the show is steering round them. */
  roofGrid: DroneRoofGrid | null;
  steer: DroneSteer;
  measured: boolean;
  lastMeasureSec: number;
  tries: number;
  paths: Polyline[] | null;
  pathsAt: number;
  route: Polyline | null;
  /** Regatta: the course the loop was built from (rebuilt if the sim swaps it) and the race track. */
  courseRef: ReadonlyArray<unknown> | null;
  loop: Polyline | null;
  bunting: Float32Array | null;
  crowd: CrowdState;
  /** Real time this info was created (the first frame an event is seen). */
  bornAt: number;
  show: FireworkShow;
  /** Parade: the progress and real time of the last frame drawn while live, and its speed (progress per second). */
  paradeLive: number;
  paradeLiveAt: number;
  paradeRate: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Marching-band coats (red, white, blue, gold) and the floats' tint. */
const BAND_COATS = [0xc0392b, 0xf4f1ea, 0x2c5aa0, 0xe0b030] as const;
const FLOAT_TINT = 0xfff3d6;
/** [feat-pride] What people wear on a Pride parade: bright everyday clothes, no uniform. */
const PRIDE_COATS = [0xe8503f, 0xf09a3a, 0xf4d64a, 0x3fae62, 0x3b78d0, 0x9458b8, 0xf4f1ea, 0xf08fb4, 0x5cc4dc] as const;
/** People walking side by side at each place in a Pride parade (a marching band goes one behind the other). */
const PRIDE_ABREAST = 3;
const PRIDE_RANKS = 2;
/** Where the bearers of the long flag walk: three down each side of it, `[across, along]` in tiles. */
const BANNER_BEARERS: ReadonlyArray<readonly [number, number]> = [[-0.15, -0.22], [-0.15, 0], [-0.15, 0.22], [0.15, -0.22], [0.15, 0], [0.15, 0.22]];
/** Marks lit on a regatta course, and the most drones a show flies (the sprite batch is sized for it; see `EVENT_FX_CFG`). */
const MAX_BUOYS = 24;
/** Dots on a regatta's racing line, lights on its start line and pennants on the gate bunting. */
const MAX_COURSE_DOTS = 72;
/** Buoy lamp colours (linear, over-bright for bloom) and the two sides of the start gate, allocated once. */
const BUOY_START_COLOUR = { r: 0.5, g: 1.9, b: 0.6 };
const BUOY_MARK_COLOUR = { r: 1.9, g: 0.75, b: 0.25 };
const GATE_SIDES: readonly number[] = [-1, 1];
const GATE_LINE_DOTS = 9;
const GATE_BUNTING = 9;
const MAX_DRONES = DRONE_COUNT;
/** Tiles around a drone show's landmark whose roofs the lowest drones must clear. */
const DRONE_ROOF_REACH = 4;

/**
 * Fill `grid` with the roof height over every one-tile cell from the merged chunk geometry in `root`: the same meshes
 * `measureTopY` reads (no trees, dynamics, overlays or LOD stand-ins), but one pass for the whole grid, and by triangle so
 * the middle of a wide tower counts too (a vertex-only scan sees only its corners). Walls are skipped (no area seen from
 * above); a slanted face counts at its highest corner. Triangles with a corner above `maxY` are left out.
 */
function scanRoofGrid(root: THREE.Object3D, grid: DroneRoofGrid, maxY: number): void {
  const gx0 = grid.x0;
  const gz0 = grid.z0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh) return;
    if (m.userData.lod !== undefined || m.name.startsWith('overlay-') || m.name.startsWith('dynamic')) return;
    const geo = m.geometry as THREE.BufferGeometry | undefined;
    const pos = geo?.getAttribute('position');
    if (!geo || !pos || pos.count < 3) return;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    if (bb.max.x < gx0 || bb.min.x > gx0 + DRONE_ROOF_CELLS || bb.max.z < gz0 || bb.min.z > gz0 + DRONE_ROOF_CELLS) return;
    const index = geo.index;
    const tris = Math.floor((index ? index.count : pos.count) / 3);
    for (let t = 0; t < tris; t++) {
      const a = index ? index.getX(t * 3) : t * 3;
      const b = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const c = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      const ax = pos.getX(a);
      const bx = pos.getX(b);
      const cx = pos.getX(c);
      const minX = Math.min(ax, bx, cx);
      const maxX = Math.max(ax, bx, cx);
      if (maxX < gx0 || minX > gx0 + DRONE_ROOF_CELLS) continue;
      const az = pos.getZ(a);
      const bz = pos.getZ(b);
      const cz = pos.getZ(c);
      const minZ = Math.min(az, bz, cz);
      const maxZ = Math.max(az, bz, cz);
      if (maxZ < gz0 || minZ > gz0 + DRONE_ROOF_CELLS) continue;
      // a wall seen edge-on has no area from above: its roof (or the ground) is another triangle
      if (Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) < 1e-6) continue;
      const y = Math.max(pos.getY(a), pos.getY(b), pos.getY(c));
      if (y > maxY) continue;
      markDroneRoof(grid, minX, maxX, minZ, maxZ, y);
    }
  });
}

export class EventFx {
  private readonly alpha: ParticleBatch;
  private readonly add: ParticleBatch;
  private readonly uTime = { value: 0 };
  private readonly info = new Map<number, EventInfo>();
  private readonly visible: CityEvent[] = [];
  private readonly view: FxEvent = { id: 0, kind: 'concert', x: 0, y: 0, w: 1, h: 1, phase: 'announced', phaseProgress: 0, fill: 0, attendance: 0 };
  private readonly walker: Walker = { x: 0, z: 0, hx: 0, hz: 1, swing: 0, scale: 1 };
  private readonly pose: PolyPose = { x: 0, z: 0, hx: 0, hz: 1 };
  private readonly item: ParadeItem = { kind: 'walker', dist: 0, weight: 0 };
  private readonly burst: Burst = { dx: 0, dz: 0, top: 1, age: 0, colour: 0, seed: 0 };
  private readonly spark: Spark = { dx: 0, dy: 0, dz: 0, alpha: 0 };
  private readonly beam: Beam = { dx: 0, dz: 0, sway: 0 };
  private readonly piece: ConfettiPiece = { dx: 0, dy: 0, dz: 0, alpha: 0, colour: 0, size: 0.01 };
  private readonly regattaPose: RegattaPose = { x: 0, z: 0, heading: 0, heel: 0 };
  private readonly gate: RegattaGate = { x: 0, z: 0, ax: 1, az: 0 };
  private readonly gatePose: PolyPose = { x: 0, z: 0, hx: 0, hz: 1 };
  private readonly drone: DronePoint = { x: 0, y: 0, z: 0, colour: 0 };
  private readonly headingOut = { hx: 0, hz: 1 };
  /** The drone formation as laid out this frame: tile-plane position, height above the show's roof, final world height and colour, per drone. */
  private readonly dronePx = new Float32Array(MAX_DRONES);
  private readonly dronePz = new Float32Array(MAX_DRONES);
  private readonly dronePh = new Float32Array(MAX_DRONES);
  private readonly dronePy = new Float32Array(MAX_DRONES);
  private readonly droneRgb = new Uint32Array(MAX_DRONES);
  /** Id of the drone show being flown (-1 = none): it keeps the sky until another is clearly nearer (`pickFlownDroneShow`). */
  private flownShowId = -1;
  /** This instance's hand-off of race boats to the boat fleet (own feed: two layers never clobber each other). */
  private readonly feed: RegattaFeed = createRegattaFeed();
  private lastTiles: unknown = null;
  private wasActive = false;
  private crowdLeft = 0;
  /** Counts from the last frame (for tests / debugging). */
  public lastEvents = 0;
  public lastParticles = 0;
  public lastPeople = 0;
  /** Drones drawn last frame, and sprites in the additive batch (for tests / the perf budget). */
  public lastDrones = 0;
  public lastAddParticles = 0;

  constructor(parent: THREE.Object3D, private readonly sceneRoot: THREE.Object3D) {
    this.alpha = new ParticleBatch(parent, 'dynamic-event-fx-alpha', EVENT_FX_CFG.alphaCap, THREE.NormalBlending, 6, this.uTime);
    this.add = new ParticleBatch(parent, 'dynamic-event-fx-add', EVENT_FX_CFG.addCap, THREE.AdditiveBlending, 7, this.uTime);
  }

  public invalidate(): void {
    this.info.clear();
    this.lastTiles = null;
    this.flownShowId = -1;
  }

  private infoFor(ev: CityEvent, timeSec: number): EventInfo {
    let f = this.info.get(ev.id);
    if (!f) {
      f = {
        track: newProgressTrack(ev, timeSec),
        base: 0,
        top: 0.5,
        ownTop: 0.5,
        roofGrid: null,
        steer: newDroneSteer(),
        measured: false,
        lastMeasureSec: -Infinity,
        tries: 0,
        paths: null,
        pathsAt: -Infinity,
        route: null,
        courseRef: null,
        loop: null,
        bunting: null,
        crowd: newCrowdState(timeSec),
        bornAt: timeSec,
        show: newFireworkShow(),
        paradeLive: 0,
        paradeLiveAt: -1,
        paradeRate: 0,
      };
      this.info.set(ev.id, f);
    }
    if (ev.kind !== 'parade' && ev.kind !== 'regatta' && !f.measured && f.tries < 6 && timeSec - f.lastMeasureSec >= EVENT_FX_CFG.remeasureSec) {
      f.lastMeasureSec = timeSec;
      f.tries++;
      // a drone show flies over the roofs around its landmark too: measure the roofs within a few tiles of it
      const pad = ev.kind === 'drone_show' ? DRONE_ROOF_REACH : 0;
      // (measureTopY stops at 8 world units unless told otherwise, which left very tall towers unmeasured)
      const maxY = pad > 0 ? DRONE_ROOF_SCAN_MAX_Y : undefined;
      const m = measureTopY(this.sceneRoot, { x: ev.x - pad, z: ev.y - pad, w: ev.w + 2 * pad, d: ev.h + 2 * pad }, maxY);
      // measureTopY falls back to (0.4, 0) when no chunk geometry covers the footprint yet
      if (!(m.top === 0.4 && m.base === 0) || f.tries >= 6) {
        f.base = m.base;
        f.top = Math.max(m.base + 0.25, m.top);
        f.ownTop = f.top;
        if (pad > 0) {
          // the landmark's own roof, apart from its taller neighbours (the show rises only part of the way to those)
          const own = measureTopY(this.sceneRoot, { x: ev.x, z: ev.y, w: ev.w, d: ev.h }, maxY);
          f.ownTop = Math.min(f.top, Math.max(m.base + 0.25, own.top));
          // ...and the roof over every tile the drones can reach, so no light is ever flown into a tower
          f.roofGrid = newDroneRoofGrid(ev.x + ev.w / 2, ev.y + ev.h / 2);
          scanRoofGrid(this.sceneRoot, f.roofGrid, DRONE_ROOF_SCAN_MAX_Y);
        }
        f.measured = true;
      }
    }
    return f;
  }

  private hideAll(): void {
    this.alpha.hide();
    this.add.hide();
    this.wasActive = false;
    this.lastEvents = 0;
    this.lastParticles = 0;
    this.lastPeople = 0;
    this.lastDrones = 0;
    this.lastAddParticles = 0;
    // nothing is on screen any more: the next show to appear is chosen afresh
    this.flownShowId = -1;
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
    // a regatta writes its race boats into this feed each frame for the boat fleet to draw; nothing stale may survive
    beginRegattaFeed(this.feed);
    this.lastDrones = 0;
    const events = state.events;
    if (!events || events.length === 0 || cullR <= 0) {
      if (this.wasActive) {
        this.hideAll();
        this.info.clear();
      }
      return;
    }
    if (this.lastTiles !== state.tiles) {
      this.lastTiles = state.tiles;
      this.info.clear();
    }
    const vis = pickVisibleEvents(events, tx, tz, cullR, this.visible);
    this.lastEvents = vis.length;
    if (vis.length === 0) {
      if (this.wasActive) this.hideAll();
      return;
    }
    this.wasActive = true;
    this.uTime.value = timeSec;

    // Forget progress / paths of events that are gone
    if (this.info.size > events.length + 6) {
      const live = new Set<number>();
      for (const e of events) live.add(e.id);
      for (const id of this.info.keys()) if (!live.has(id)) this.info.delete(id);
    }

    // Only one drone show is flown: two at once would double the sprite load and fill the same sky. It is the nearest to
    // the camera, but the one already flown keeps the sky until another is clearly nearer, so two shows at about the same
    // distance do not flicker as the camera moves. A show that ended or was culled is not in `vis`: the choice starts afresh.
    const flownShow = pickFlownDroneShow(vis, tx, tz, this.flownShowId);
    this.flownShowId = flownShow ? flownShow.id : -1;

    this.alpha.begin();
    this.add.begin();
    this.crowdLeft = MAX_CROWD_TOTAL;
    let people = 0;
    for (let n = 0; n < vis.length; n++) {
      const ev = vis[n];
      const info = this.infoFor(ev, timeSec);
      const shown = advanceProgress(info.track, ev, timeSec);
      // The pure functions read progress from the event: give them the smoothed value
      const v = this.view;
      v.id = ev.id;
      v.kind = ev.kind;
      v.x = ev.x;
      v.y = ev.y;
      v.w = ev.w;
      v.h = ev.h;
      v.phase = ev.phase;
      v.phaseProgress = shown;
      v.fill = ev.fill;
      v.attendance = ev.attendance;
      v.doneSec = ev.doneSec;
      v.phaseTicksTotal = ev.phaseTicksTotal;
      v.route = ev.route;
      v.course = ev.course;
      v.winner = ev.winner;
      v.isBlockbuster = ev.isBlockbuster;
      v.exhibitionTheme = ev.exhibitionTheme;
      v.theme = ev.theme;
      if (ev.kind === 'parade') people += this.drawParade(state, mesh, v, info, timeSec, nightFactor, tx, tz, cullR, emitter);
      else if (ev.kind === 'regatta') this.drawRegatta(state, mesh, v, info, timeSec, nightFactor);
      else if (ev.kind === 'drone_show') {
        if (ev === flownShow) this.drawDroneShow(state, mesh, v, info, timeSec, nightFactor);
      }
      else people += this.drawVenue(state, mesh, v, info, timeSec, nightFactor, emitter);
    }
    this.alpha.commit();
    this.add.commit();
    this.lastPeople = people;
    this.lastAddParticles = this.add.count;
    this.lastParticles = this.alpha.count + this.add.count;
  }

  // ---- venues ---------------------------------------------------------------------------------------------------

  private drawVenue(
    state: WorldState,
    mesh: TerrainMeshCache,
    ev: FxEvent,
    info: EventInfo,
    t: number,
    nf: number,
    emitter: DynamicEmitter
  ): number {
    const { add } = this;
    const tiles = state.tiles;
    const style = EVENT_STYLE[ev.kind];
    const g = style.glow;
    const cx = ev.x + ev.w / 2;
    const cz = ev.y + ev.h / 2;
    const gy = terrainSurfaceHeightAt(mesh, tiles, cx, cz);
    const fade = eventFade(ev);
    const glow = venueGlow(ev) * fade;

    // -- the floodlit venue: a pool of light on the ground, a halo over the roof and a lamp at each corner
    if (glow > 0.02) {
      const flick = 0.94 + 0.06 * Math.sin(t * 7 + ev.id) + 0.03 * Math.sin(t * 19 + ev.id * 2);
      add.add(cx, gy + 0.03, cz, ev.w / 2 + 1.5, ev.h / 2 + 1.5, (0.07 + 0.25 * nf) * glow * flick, EVENT_FX_KIND.flatDisc, 0, g.r * 0.8, g.g * 0.8, g.b * 0.8);
      add.add(cx, info.top + 0.14, cz, ev.w * 0.55 + 0.45, ev.h * 0.4 + 0.3, (0.04 + 0.15 * nf) * glow * flick, EVENT_FX_KIND.disc, 0, g.r, g.g, g.b);
      const lamp = (0.05 + 0.2 * nf) * glow;
      const inset = 0.18;
      for (let k = 0; k < 4; k++) {
        const lx = ev.x + (k & 1 ? ev.w - inset : inset);
        const lz = ev.y + (k & 2 ? ev.h - inset : inset);
        add.add(lx, gy + 0.034, lz, 0.75, 0.75, lamp, EVENT_FX_KIND.flatDisc, 0, 1.5, 1.4, 1.15);
      }
    }

    // -- announced: a ring on the roof and a ground ripple, plus a column of light
    const ring = announceRing(ev, t) * fade;
    if (ring > 0.02) {
      const ph = (t * 0.45 + fxHash(ev.id, 0, 3)) % 1;
      add.add(cx, info.top + 0.035, cz, ev.w * 0.575, ev.h * 0.575, 0.85 * ring, EVENT_FX_KIND.flatRing, 0, g.r * 1.2, g.g * 1.2, g.b * 1.2);
      add.add(cx, gy + 0.036, cz, (ev.w / 2 + 0.25 + ph * 1.5) / 0.87, (ev.h / 2 + 0.25 + ph * 1.5) / 0.87, 0.55 * ring * (1 - ph), EVENT_FX_KIND.flatRing, 0, g.r, g.g, g.b);
      add.add(cx, info.top, cz, 0.05, 0.95, 0.5 * ring, EVENT_FX_KIND.beam, 0.3, g.r, g.g, g.b);
    }

    // -- searchlights sweeping the sky (night only)
    const beams = searchlightCount(ev);
    const beamStrength = smooth(0.15, 0.6, nf) * glow;
    if (beams > 0 && beamStrength > 0.02) {
      for (let i = 0; i < beams; i++) {
        const b = searchlightBeam(ev, i, beams, t, this.beam);
        const bx = cx + b.dx;
        const bz = cz + b.dz;
        const by = terrainSurfaceHeightAt(mesh, tiles, bx, bz);
        const mix = i % 2 === 0 ? 0.6 : 0.2;
        add.add(bx, by + 0.02, bz, 0.05, 1.9, 0.5 * beamStrength, EVENT_FX_KIND.beam, i * 0.13, g.r * (1 - mix) + 1.2 * mix, g.g * (1 - mix) + 1.3 * mix, g.b * (1 - mix) + 1.5 * mix, b.sway);
        add.add(bx, by + 0.03, bz, 0.12, 0.12, 0.5 * beamStrength, EVENT_FX_KIND.disc, 0, 1.4, 1.4, 1.5);
      }
    }

    // -- fireworks
    updateFireworkShow(info.show, fireworkLevel(ev, ev.phaseProgress), t, t === info.bornAt);
    if (showActive(info.show, t)) {
      if (ev.kind === 'harbor_fireworks') {
        const bay = findBayFireworkPoint(tiles, ev.x, ev.y, ev.w, ev.h);
        const bayWaterY = WATER_Y + computeSeaLevelLift(state.seaLevelCm);
        this.drawFireworks(ev.id, bay.wx, bay.overWater ? bayWaterY : gy, bay.wz, info.show, fade, t, nf, bay.overWater);
      } else {
        this.drawFireworks(ev.id, cx, gy, cz, info.show, fade, t, nf, false);
      }
    }

    // -- the crowd walking along the roads
    return this.drawCrowd(state, mesh, ev, info, t, emitter);
  }

  private pathsFor(state: WorldState, ev: FxEvent, info: EventInfo, t: number): Polyline[] {
    if (info.paths && t - info.pathsAt < EVENT_FX_CFG.pathRefreshSec) return info.paths;
    const tiles = state.tiles;
    const isRoad = (x: number, y: number): boolean => {
      const tl = tiles[y]?.[x];
      return !!tl && isRoadPassable(tl);
    };
    const raw = findApproachPaths(isRoad, ev.x, ev.y, ev.w, ev.h, EVENT_FX_CFG.pathCount, EVENT_FX_CFG.pathDepth);
    info.paths = raw.length > 0 ? raw.map((p) => approachPolyline(p, ev.x, ev.y, ev.w, ev.h)) : fallbackPolylines(ev.x, ev.y, ev.w, ev.h);
    info.pathsAt = t;
    return info.paths;
  }

  private drawCrowd(state: WorldState, mesh: TerrainMeshCache, ev: FxEvent, info: EventInfo, t: number, emitter: DynamicEmitter): number {
    const prof = crowdProfile(ev);
    const cs = info.crowd;
    const count = easeCrowdCount(cs, prof.count, t);
    if (count < 0.05 && !crowdBusy(cs)) return 0;
    const paths = this.pathsFor(state, ev, info, t);
    if (paths.length === 0) return 0;
    const tiles = state.tiles;
    const w = this.walker;
    let drawn = 0;
    // A finished event is dropped when its fade ends: walkers still out shrink away over its last quarter
    const endK = Math.min(1, eventFade(ev) * 4);
    // Every slot is stepped so surplus walkers can finish their walk; only the budget limits what is drawn
    for (let i = 0; i < MAX_CROWD_PER_EVENT; i++) {
      if (crowdSlotWalker(cs, ev.id, i, paths.length, count, prof.dir, t, paths[i % paths.length], w) === null) continue;
      w.scale *= endK;
      if (this.crowdLeft <= 0 || w.scale < 0.03) continue;
      const coat = CROWD_COATS[Math.floor(fxHash(ev.id, i, 21) * CROWD_COATS.length) % CROWD_COATS.length];
      const skin = Math.floor(fxHash(ev.id, i, 22) * 8);
      const hair = Math.floor(fxHash(ev.id, i, 23) * 8);
      const look = CROWD_LOOKS[Math.floor(fxHash(ev.id, i, 24) * CROWD_LOOKS.length) % CROWD_LOOKS.length];
      const y = terrainSurfaceHeightAt(mesh, tiles, w.x, w.z) + 0.014;
      emitter.emitVehicle('pedestrian', w.x, y, w.z, w.hx, 0, w.hz, packPersonTint(coat, skin, hair, look), w.scale, w.swing);
      drawn++;
      this.crowdLeft--;
    }
    return drawn;
  }

  // ---- fireworks ------------------------------------------------------------------------------------------------

  /**
   * A rocket is decided when it launches (`t - age`): if the show was on then it flies its whole climb and burst, even
   * if the show's level has dropped since (sports windows are shorter than one rocket's life).
   */
  private drawFireworks(
    id: number,
    ax: number,
    ay: number,
    az: number,
    show: FireworkShow,
    fade: number,
    t: number,
    nf: number,
    overWater = false
  ): void {
    const add = this.add;
    const day = 0.4 + 0.6 * nf;
    for (let slot = 0; slot < FIREWORK_SLOTS; slot++) {
      const b = burstFor(id, slot, t, this.burst);
      if (b.age >= FIREWORK_RISE_SEC + FIREWORK_SPARK_LIFE) continue;
      const level = showLevelAt(show, t - b.age) * fade;
      if (level <= 0.02) continue;
      const c = FESTIVE[b.colour];
      if (b.age < FIREWORK_RISE_SEC) {
        // the rocket climbing, with a short tail
        const u = b.age / FIREWORK_RISE_SEC;
        for (let k = 0; k < 4; k++) {
          const uk = Math.max(0, u - k * 0.07);
          const e = 1 - (1 - uk) * (1 - uk);
          add.add(ax + b.dx * (0.3 + 0.7 * uk), ay + 0.25 + (b.top - 0.25) * e, az + b.dz * (0.3 + 0.7 * uk), 0.03 - k * 0.005, 0.03 - k * 0.005, 0.9 * (1 - k * 0.25) * level * day, EVENT_FX_KIND.spark, 0.2, 1.8, 1.4, 0.8);
        }
        if (overWater) {
          add.add(ax + b.dx * (0.3 + 0.7 * u), ay + 0.024, az + b.dz * (0.3 + 0.7 * u), 0.28, 0.28, (0.12 + 0.1 * nf) * level, EVENT_FX_KIND.flatDisc, 0, 1.4, 1.1, 0.65);
        }
        continue;
      }
      const a = b.age - FIREWORK_RISE_SEC;
      if (a >= FIREWORK_SPARK_LIFE) continue;
      const ex = ax + b.dx;
      const ey = ay + b.top;
      const ez = az + b.dz;
      if (a < 0.2) add.add(ex, ey, ez, 0.45 * (1 - a / 0.2) + 0.1, 0.45 * (1 - a / 0.2) + 0.1, 0.7 * level * day * (1 - a / 0.2), EVENT_FX_KIND.disc, 0, c.r, c.g, c.b);
      // a faint wash of coloured light on the roofs or bay water below
      add.add(ex, ey - 0.1, ez, 0.8, 0.8, 0.07 * level * day * (1 - a / FIREWORK_SPARK_LIFE), EVENT_FX_KIND.disc, 0, c.r, c.g, c.b);
      if (overWater) {
        const lifeT = 1 - a / FIREWORK_SPARK_LIFE;
        const shimAlpha = (0.24 + 0.18 * nf) * level * lifeT;
        add.add(ex, ay + 0.025, ez, 1.35, 1.35, shimAlpha, EVENT_FX_KIND.flatDisc, 0, c.r * 1.15, c.g * 1.15, c.b * 1.15);
        // Rippling harbor-water spark reflection glints beneath the main burst (reuses additive batch, 0 extra draw calls)
        for (let r = 0; r < 3; r++) {
          const ang = r * 2.094 + slot * 0.7 + t * 0.9;
          const dist = 0.35 + 0.45 * (1 - lifeT) + 0.12 * Math.sin(t * 7.0 + r * 2.1);
          const wave = 0.72 + 0.28 * Math.sin(t * 7.0 + r * 1.9 + slot);
          add.add(
            ex + Math.cos(ang) * dist,
            ay + 0.024,
            ez + Math.sin(ang) * dist,
            0.48 + r * 0.12,
            0.22 + r * 0.05,
            shimAlpha * 0.55 * wave,
            EVENT_FX_KIND.flatDisc,
            0,
            c.r * 1.1,
            c.g * 1.1,
            c.b * 1.1
          );
        }
      }
      for (let k = 0; k < FIREWORK_SPARKS; k++) {
        const s = sparkAt(b, k, a, this.spark);
        const size = 0.03 + 0.016 * (1 - a / FIREWORK_SPARK_LIFE);
        add.add(ex + s.dx, ey + s.dy, ez + s.dz, size, size, s.alpha * level * day, EVENT_FX_KIND.spark, k / 16, c.r, c.g, c.b);
        if (a > 0.1) {
          const s2 = sparkAt(b, k, a - 0.09, this.spark);
          add.add(ex + s2.dx, ey + s2.dy, ez + s2.dz, size * 0.7, size * 0.7, s2.alpha * 0.45 * level * day, EVENT_FX_KIND.spark, k / 16, c.r, c.g, c.b);
        }
      }
    }
  }

  // ---- parades ------------------------------------------------------------------------------------------------

  private drawParade(
    state: WorldState,
    mesh: TerrainMeshCache,
    ev: FxEvent,
    info: EventInfo,
    t: number,
    nf: number,
    tx: number,
    tz: number,
    cullR: number,
    emitter: DynamicEmitter
  ): number {
    const route = ev.route;
    if (!route || route.length < 2) return 0;
    if (!info.route) {
      info.route = routePolyline(route);
      info.bunting = buntingLayout(info.route);
    }
    const poly = info.route;
    const tiles = state.tiles;
    const g = EVENT_STYLE.parade.glow;
    const fade = eventFade(ev);
    const pride = ev.theme === 'pride';
    const colours = pride ? PRIDE_RAINBOW : FESTIVE;

    // -- bunting goes up along both sides of the route when the parade is announced
    const bunting = info.bunting;
    if (bunting && fade > 0.02) {
      const up = ev.phase === 'announced' ? 0.35 + 0.65 * clamp01(ev.phaseProgress) : 1;
      const dim = 0.5 * (0.62 + 0.38 * (1 - nf));
      const lim = (cullR + 3) * (cullR + 3);
      for (let i = 0; i + 3 < bunting.length; i += 4) {
        const x = bunting[i];
        const z = bunting[i + 1];
        if ((x - tx) * (x - tx) + (z - tz) * (z - tz) > lim) continue;
        const c = colours[bunting[i + 3] % colours.length];
        const y = terrainSurfaceHeightAt(mesh, tiles, x, z) + bunting[i + 2];
        if (pride) this.alpha.add(x, y, z, 0.036, 0.058, 0.95 * fade * up, EVENT_FX_KIND.squareFlag, (i / 4) * 0.037, c.r * dim, c.g * dim, c.b * dim);
        else this.alpha.add(x, y, z, 0.034, 0.075, 0.95 * fade * up, EVENT_FX_KIND.pennant, (i / 4) * 0.037, c.r * dim, c.g * dim, c.b * dim);
        // the poles that hold the string up (the layout sags between them; see buntingLayout)
        if (Math.floor(i / 8) % 6 === 0) this.alpha.add(x, y + 0.02, z, 0.006, bunting[i + 2] + 0.02, 0.95 * fade * up, EVENT_FX_KIND.squareFlag, 0, 0.5 * dim, 0.48 * dim, 0.44 * dim);
      }
    }

    // -- the start line: a ring and a light column while the parade forms up
    const ring = announceRing(ev, t) * fade;
    const sx = route[0].x + 0.5;
    const sz = route[0].y + 0.5;
    const sy = terrainSurfaceHeightAt(mesh, tiles, sx, sz);
    if (ring > 0.02) {
      this.add.add(sx, sy + 0.035, sz, 0.6, 0.6, 0.85 * ring, EVENT_FX_KIND.flatRing, 0, g.r * 1.2, g.g * 1.2, g.b * 1.2);
      this.add.add(sx, sy + 0.03, sz, 0.55, 0.55, 0.3 * ring, EVENT_FX_KIND.flatDisc, 0, g.r, g.g, g.b);
      this.add.add(sx, sy + 0.02, sz, 0.05, 0.9, 0.5 * ring, EVENT_FX_KIND.beam, 0.3, g.r, g.g, g.b);
    }

    // -- fireworks over the end of the route for the finale
    updateFireworkShow(info.show, fireworkLevel(ev, ev.phaseProgress), t, t === info.bornAt);
    if (showActive(info.show, t)) {
      const end = route[route.length - 1];
      const ex = end.x + 0.5;
      const ez = end.y + 0.5;
      this.drawFireworks(ev.id, ex, terrainSurfaceHeightAt(mesh, tiles, ex, ez), ez, info.show, fade, t, nf);
    }

    // -- the train of marchers and floats
    let prog: number;
    if (ev.phase === 'live') {
      prog = paradeProgress(ev, ev.phaseProgress);
      info.paradeLive = prog;
      info.paradeLiveAt = t;
      info.paradeRate = 1 / Math.max(1, ev.phaseTicksTotal ?? 3) / Math.max(0.2, info.track.tickSec);
    } else if (ev.phase === 'egress' || ev.phase === 'done') {
      // keep marching at the speed it had until the last item has left the route
      prog = info.paradeLiveAt < 0 ? 1 : paradeProgressAfterLive(info.paradeLive, info.paradeRate, t - info.paradeLiveAt);
    } else return 0;
    if (prog >= 1) return 0;
    const item = this.item;
    const pose = this.pose;
    let drawn = 0;
    let floatIdx = 0;
    // The simulation puts real parade floats on this route (they draw through the people layer): then only the confetti and
    // lamps ride the procedural train, so a float is never drawn twice.
    const simFloatLine = paradeFloatLineId(ev.id);
    let simFloats = false;
    for (const u of state.units) {
      if (u.role === 'parade_float' && u.hp > 0 && u.lineId === simFloatLine) {
        simFloats = true;
        break;
      }
    }
    for (let k = 0; k < PARADE_ITEMS; k++) {
      if (!paradeItem(poly.length, prog, k, item)) continue;
      polylineAt(poly, item.dist, pose);
      if ((pose.x - tx) * (pose.x - tx) + (pose.z - tz) * (pose.z - tz) > (cullR + 3) * (cullR + 3)) continue;
      if (item.kind === 'float') {
        const y = terrainSurfaceHeightAt(mesh, tiles, pose.x, pose.z) + 0.014;
        // on a plaza the route turns on the spot: ease the heading, the position stays on the route line
        const head = paradeHeading(poly, item.dist, this.headingOut);
        if (item.weight > 0.04 && !simFloats) emitter.emitVehicle(pride ? (floatIdx % 2 ? 'pride_float_trans' : 'pride_float') : 'parade_float', pose.x, y, pose.z, head.hx, 0, head.hz, FLOAT_TINT, (pride ? 1 : 1.35) * item.weight, 0);
        // confetti thrown from the float, and a warm lamp on it at night
        for (let c = 0; c < CONFETTI_PER_FLOAT; c++) {
          const p = confettiPiece(ev.id, floatIdx, c, t, this.piece);
          const col = colours[p.colour];
          this.alpha.add(pose.x + p.dx, y + 0.1 + p.dy, pose.z + p.dz, p.size, p.size, p.alpha * item.weight, EVENT_FX_KIND.confetti, c * 0.11, col.r * 0.5, col.g * 0.5, col.b * 0.5);
        }
        this.add.add(pose.x, y + 0.14, pose.z, 0.16, 0.16, (0.04 + 0.2 * nf) * item.weight, EVENT_FX_KIND.disc, 0, 1.7, 1.2, 0.5);
        // Subtle colored harbor-water reflection when a coastal parade float passes near water
        const ptx = Math.floor(pose.x);
        const ptz = Math.floor(pose.z);
        for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]] as const) {
          const wt = tiles[ptz + oz]?.[ptx + ox];
          if (wt && wt.elevation === 0 && (wt.terrain === 'water' || wt.terrain === 'deep_water')) {
            const pc = colours[floatIdx % colours.length];
            const ripple = 0.72 + 0.28 * Math.sin(t * 4.5 + floatIdx);
            this.add.add(
              ptx + ox + 0.5,
              WATER_Y + computeSeaLevelLift(state.seaLevelCm) + 0.025,
              ptz + oz + 0.5,
              0.72,
              0.38,
              (0.14 + 0.16 * nf) * ripple * item.weight,
              EVENT_FX_KIND.flatDisc,
              0,
              pc.r,
              pc.g,
              pc.b
            );
            break;
          }
        }
        floatIdx++;
        drawn++;
      } else if (pride) {
        // the head of the parade carries the long flag; behind it people walk and dance side by side with small ones
        const lead = k === 0;
        if (lead && item.weight > 0.04) {
          const y = terrainSurfaceHeightAt(mesh, tiles, pose.x, pose.z) + 0.014;
          const head = paradeHeading(poly, item.dist, this.headingOut);
          emitter.emitVehicle('pride_banner', pose.x, y, pose.z, head.hx, 0, head.hz, 0xffffff, item.weight, 0);
        }
        const count = lead ? BANNER_BEARERS.length : PRIDE_ABREAST * PRIDE_RANKS;
        for (let n = 0; n < count; n++) {
          const who = k * PRIDE_ABREAST * PRIDE_RANKS + n;
          let lat: number;
          let back: number;
          if (lead) [lat, back] = BANNER_BEARERS[n];
          else {
            lat = ((n % PRIDE_ABREAST) - (PRIDE_ABREAST - 1) / 2) * 0.13 + Math.sin(who * 2.1 + t * 1.3) * 0.02;
            back = (Math.floor(n / PRIDE_ABREAST) - 0.5) * 0.2 + (fxHash(ev.id, who, 34) - 0.5) * 0.08;
          }
          const x = pose.x - pose.hz * lat - pose.hx * back;
          const z = pose.z + pose.hx * lat - pose.hz * back;
          const y = terrainSurfaceHeightAt(mesh, tiles, x, z) + 0.014 + (lead ? 0 : Math.abs(Math.sin(t * 4.5 + who)) * 0.008);
          const sc = (0.98 + 0.14 * fxHash(ev.id, who, 33)) * item.weight;
          if (sc <= 0.03) continue;
          const coat = PRIDE_COATS[Math.floor(fxHash(ev.id, who, 35) * PRIDE_COATS.length) % PRIDE_COATS.length];
          const skin = Math.floor(fxHash(ev.id, who, 31) * 8);
          const hair = Math.floor(fxHash(ev.id, who, 32) * 8);
          const look = CROWD_LOOKS[Math.floor(fxHash(ev.id, who, 36) * CROWD_LOOKS.length) % CROWD_LOOKS.length];
          emitter.emitVehicle('pedestrian', x, y, z, pose.hx, 0, pose.hz, packPersonTint(coat, skin, hair, look), sc, Math.sin(t * 7 + who * 1.3));
          drawn++;
          if (lead) continue;
          // about one in three waves a flag on a stick, held up beside the head so it never covers a face
          if (fxHash(ev.id, who, 37) > 0.36) continue;
          const light = 1.15 - 0.6 * nf;
          const kind = fxHash(ev.id, who, 38) < 0.2 ? EVENT_FX_KIND.transFlag : EVENT_FX_KIND.handFlag;
          this.alpha.add(x - pose.hz * 0.03, y + 0.075 * sc, z + pose.hx * 0.03, 0.036, 0.13, item.weight, kind, fxHash(ev.id, who, 39), light, light, light);
        }
      } else {
        // marchers zig-zag a little across the road
        const lat = Math.sin(k * 2.1 + t * 0.7) * 0.12;
        const x = pose.x - pose.hz * lat;
        const z = pose.z + pose.hx * lat;
        const y = terrainSurfaceHeightAt(mesh, tiles, x, z) + 0.014;
        const coat = BAND_COATS[k % BAND_COATS.length];
        const skin = Math.floor(fxHash(ev.id, k, 31) * 8);
        const hair = Math.floor(fxHash(ev.id, k, 32) * 8);
        const sc = (0.95 + 0.1 * fxHash(ev.id, k, 33)) * item.weight;
        if (sc > 0.03) {
          emitter.emitVehicle('pedestrian', x, y, z, pose.hx, 0, pose.hz, packPersonTint(coat, skin, hair, 2), sc, Math.sin(t * 9 + k * 1.3));
          drawn++;
        }
      }
    }
    return drawn;
  }

  // ---- regatta (feat-living-waterfronts) --------------------------------------------------------------------------

  /**
   * The race: buoys at every mark and a lit start / finish gate as point sprites, the boats' poses handed to the boat
   * fleet (which draws them on its shared sail mesh), and a firework salute over the finish line. Boats sit on the start
   * line until the race goes live and are home when it is over.
   */
  private drawRegatta(state: WorldState, mesh: TerrainMeshCache, ev: FxEvent, info: EventInfo, t: number, nf: number): void {
    const course = ev.course;
    if (!course || course.length < 2) return;
    if (info.courseRef !== course) {
      info.courseRef = course;
      info.loop = regattaLoop(course);
    }
    const loop = info.loop;
    if (!loop) return;
    const fade = eventFade(ev);
    // the fleet appears over the announcement and shrinks away with the fade
    const weight = (ev.phase === 'announced' ? 0.3 + 0.7 * smooth(0, 0.6, ev.phaseProgress) : 1) * fade;
    const g = EVENT_STYLE.regatta.glow;
    const add = this.add;
    const waterY = WATER_Y + computeSeaLevelLift(state.seaLevelCm);

    const alpha = this.alpha;
    // -- the racing line: a faint dotted track between the marks with a light running along it in the race direction, so the
    //    course reads as a route to sail (not just scattered dots) while it is announced and while the boats are out
    const spacing = Math.max(0.8, loop.length / MAX_COURSE_DOTS);
    const dots = Math.min(MAX_COURSE_DOTS, Math.floor(loop.length / spacing));
    const lineA = (0.1 + 0.1 * nf) * weight;
    for (let i = 0; i < dots; i++) {
      const d = (i + 0.5) * spacing;
      polylineAt(loop, d, this.gatePose);
      const run = 0.55 + 0.45 * Math.sin(d * 1.1 - t * 3);
      add.add(this.gatePose.x, waterY + 0.025, this.gatePose.z, 0.04, 0.04, lineA * run, EVENT_FX_KIND.flatDisc, 0, g.r, g.g, g.b);
    }
    // -- buoys: a lit float with a mast, a pennant and a ring round the mark where boats turn (blinking at night); the
    //    start mark is green, the others orange so the line of buoys reads as a course
    const marks = Math.min(course.length, MAX_BUOYS);
    for (let i = 0; i < marks; i++) {
      const bx = course[i].x + 0.5;
      const bz = course[i].y + 0.5;
      const start = i === 0;
      const blink = 0.72 + 0.28 * Math.sin(t * 2.4 + i * 1.7);
      const lamp = (0.6 + 0.4 * nf) * blink * weight;
      const c = start ? BUOY_START_COLOUR : BUOY_MARK_COLOUR;
      // the float on the water (this is the marker at the mark's tile centre) and a lamp on top of its mast
      add.add(bx, waterY + 0.05, bz, 0.09, 0.09, lamp, EVENT_FX_KIND.disc, 0, c.r, c.g, c.b);
      add.add(bx, waterY + 0.02, bz, 0.016, 0.3, 0.55 * weight, EVENT_FX_KIND.beam, 0, c.r, c.g, c.b);
      add.add(bx, waterY + 0.33, bz, 0.05, 0.05, lamp, EVENT_FX_KIND.disc, 0, c.r, c.g, c.b);
      alpha.add(bx, waterY + 0.33, bz, 0.05, 0.1, 0.95 * weight, EVENT_FX_KIND.pennant, (i % 5) * 0.2, c.r * 0.55, c.g * 0.55, c.b * 0.55);
      // the turning zone on the surface
      add.add(bx, waterY + 0.03, bz, 0.42, 0.42, (0.16 + 0.2 * nf) * blink * weight, EVENT_FX_KIND.flatRing, 0, g.r, g.g, g.b);
      add.add(bx, waterY + 0.03, bz, 0.3, 0.3, (0.1 + 0.2 * nf) * blink * weight, EVENT_FX_KIND.flatDisc, 0, g.r, g.g, g.b);
    }
    // -- the start / finish gate on course[0]: two lit posts a little wider than the fleet, a line of light on the water
    //    between them and a string of bunting across the top
    const gate = regattaGateOn(loop, this.gate);
    const sx = gate.x;
    const sz = gate.z;
    const half = REGATTA_MAX_OFFSET + 0.3;
    const postLit = (0.75 + 0.25 * Math.sin(t * 3 + ev.id)) * weight;
    for (const side of GATE_SIDES) {
      const px = sx + gate.ax * half * side;
      const pz = sz + gate.az * half * side;
      add.add(px, waterY + 0.02, pz, 0.026, 0.62, 0.8 * weight, EVENT_FX_KIND.beam, 0, 0.9, 1.9, 0.9);
      add.add(px, waterY + 0.63, pz, 0.075, 0.075, postLit, EVENT_FX_KIND.disc, 0, 0.9, 1.9, 0.9);
      add.add(px, waterY + 0.03, pz, 0.26, 0.26, (0.25 + 0.2 * nf) * weight, EVENT_FX_KIND.flatDisc, 0, 0.5, 1.9, 0.6);
      if (nf > 0.15) {
        const gw = 0.75 + 0.25 * Math.sin(t * 5.2 + side * 1.4);
        add.add(px, waterY + 0.024, pz, 0.56, 0.26, 0.24 * nf * gw * weight, EVENT_FX_KIND.flatDisc, 0, 0.45, 1.65, 0.75);
      }
    }
    for (let i = 0; i < GATE_LINE_DOTS; i++) {
      const l = ((i + 0.5) / GATE_LINE_DOTS - 0.5) * 2 * half;
      add.add(sx + gate.ax * l, waterY + 0.03, sz + gate.az * l, 0.045, 0.045, (0.3 + 0.3 * nf) * weight, EVENT_FX_KIND.flatDisc, 0, 0.8, 1.9, 0.9);
    }
    for (let i = 0; i < GATE_BUNTING; i++) {
      const u = (i + 0.5) / GATE_BUNTING;
      const l = (u - 0.5) * 2 * half;
      const sag = Math.sin(u * Math.PI);
      const c = FESTIVE[i % FESTIVE.length];
      const dim = 0.55 + 0.1 * nf;
      alpha.add(sx + gate.ax * l, waterY + 0.63 - 0.07 * sag, sz + gate.az * l, 0.05, 0.1, 0.95 * weight, EVENT_FX_KIND.pennant, (i % 5) * 0.2, c.r * dim, c.g * dim, c.b * dim);
    }

    // -- the boats: poses for the fleet to draw this frame
    const raceP = regattaRaceProgress(ev.phase, ev.phaseProgress);
    const winner = regattaWinner(ev.id, ev.winner);
    const pose = this.regattaPose;
    const feed = this.feed;
    if (feed.count + REGATTA_FLEET <= REGATTA_FLEET * MAX_REGATTA_RACES) {
      for (let b = 0; b < REGATTA_FLEET; b++) {
        regattaBoatPoseOn(loop, b, raceP, winner, pose);
        const fb = feed.boats[feed.count + b];
        fb.x = pose.x;
        fb.z = pose.z;
        fb.heading = pose.heading;
        fb.heel = pose.heel;
        fb.scale = weight;
      }
      feed.count += REGATTA_FLEET;
    }

    // -- fireworks over the finish line
    updateFireworkShow(info.show, fireworkLevel(ev, ev.phaseProgress), t, t === info.bornAt);
    if (showActive(info.show, t)) {
      const bay = findBayFireworkPoint(state.tiles, course[0].x, course[0].y, 1, 1);
      this.drawFireworks(
        ev.id,
        bay.wx,
        bay.overWater ? WATER_Y + computeSeaLevelLift(state.seaLevelCm) : terrainSurfaceHeightAt(mesh, state.tiles, sx, sz),
        bay.wz,
        info.show,
        fade,
        t,
        nf,
        bay.overWater
      );
    }
  }

  // ---- drone show (feat-living-waterfronts) -----------------------------------------------------------------------

  /**
   * An illuminated drone show over a landmark: `DRONE_COUNT` lights (a bright core and a halo each) flying ring -> ship
   * -> heart -> city-name arc, a new shape every 6 s. A night event: by day (`nightFactor` under 0.3) nothing is drawn at
   * all. The drones lift off the landmark's roof while the show arrives and come down at the end; a firework finale
   * bursts over the nearest bay (or the roof) in sync with the last formation.
   */
  private drawDroneShow(state: WorldState, mesh: TerrainMeshCache, ev: FxEvent, info: EventInfo, t: number, nf: number): void {
    const night = droneShowStrength(nf);
    if (night <= 0) return;
    const add = this.add;
    const tiles = state.tiles;
    const fade = eventFade(ev);
    const cx = ev.x + ev.w / 2;
    const cz = ev.y + ev.h / 2;
    const gy = terrainSurfaceHeightAt(mesh, tiles, cx, cz);
    // the show is flown over the landmark's own roof, lifted part of the way to any taller roof within reach (at most
    // `DRONE_MAX_LIFT` in all); the drones themselves are then steered clear of any roof that still stands under them
    const own = Math.max(info.ownTop, gy + 0.25);
    const roof = droneRoofHeight(own, Math.max(info.top, gy + 0.25));
    const g = EVENT_STYLE.drone_show.glow;

    // -- the launch pad: a ring on the ground at the landmark while the show is announced and the drones lift off
    const ring = (announceRing(ev, t) + (ev.phase === 'arriving' ? 0.4 : 0)) * fade * night;
    if (ring > 0.02) add.add(cx, gy + 0.036, cz, ev.w * 0.6 + 0.4, ev.h * 0.6 + 0.4, 0.6 * ring, EVENT_FX_KIND.flatRing, 0, g.r * 1.2, g.g * 1.2, g.b * 1.2);

    const ascent = droneAscent(ev.phase, ev.phaseProgress);
    if (ascent > 0.01) {
      const anchor = { x: cx, y: cz };
      const d = this.drone;
      const lit = night * fade * smooth(0, 0.3, ascent);
      const n = Math.min(DRONE_COUNT, MAX_DRONES);
      // the show clock runs from when the renderer first saw this event (the announce phase included), so a reload
      // restarts the formations from the first shape rather than picking up mid-show
      const showT = t - info.bornAt;
      const px = this.dronePx;
      const pz = this.dronePz;
      const ph = this.dronePh;
      for (let i = 0; i < n; i++) {
        droneFormationAt(showT, i, n, anchor, d);
        px[i] = cx + (d.x - cx) * ascent;
        pz[i] = cz + (d.y - cz) * ascent;
        ph[i] = 0.05 + (d.z - 0.05) * ascent;
        this.droneRgb[i] = d.colour;
      }
      // rise, slide or lift individual lights so none sits inside a taller neighbour (the clearance grows as they leave the pad)
      steerDroneShow(
        info.steer,
        info.roofGrid,
        n,
        px,
        pz,
        ph,
        this.dronePy,
        roof,
        Math.max(0, DRONE_MAX_LIFT - (roof - own)),
        0.04 + (DRONE_ROOF_CLEARANCE - 0.04) * ascent,
        cx,
        cz,
        t
      );
      for (let i = 0; i < n; i++) {
        const x = px[i];
        const y = this.dronePy[i];
        const z = pz[i];
        const rgb = this.droneRgb[i];
        const r = ((rgb >> 16) & 255) / 255;
        const gg = ((rgb >> 8) & 255) / 255;
        const b = (rgb & 255) / 255;
        const twinkle = 0.82 + 0.18 * Math.sin(t * 9 + i * 1.7);
        add.add(x, y, z, DRONE_CORE_SIZE, DRONE_CORE_SIZE, 0.95 * lit * twinkle, EVENT_FX_KIND.spark, (i % 10) / 10, r * 1.7 + 0.2, gg * 1.7 + 0.2, b * 1.7 + 0.2);
        add.add(x, y, z, DRONE_HALO_SIZE, DRONE_HALO_SIZE, 0.2 * lit, EVENT_FX_KIND.disc, 0, r * 1.2, gg * 1.2, b * 1.2);
      }
      this.lastDrones += n;
      // tie the show to the landmark: a pale column of light up from its roof and a soft pool on the roof under the
      // formation (the normal-blend batch, so the 480 additive sprites of the show itself are untouched)
      const col = this.alpha;
      col.add(cx, roof + 0.02, cz, 0.12, 0.8 + 1.6 * ascent, 0.22 * lit, EVENT_FX_KIND.beam, 0, g.r * 0.5, g.g * 0.5, g.b * 0.5);
      col.add(cx, roof + 0.04, cz, 3.0, 3.0, 0.1 * lit, EVENT_FX_KIND.flatDisc, 0, g.r * 0.5, g.g * 0.5, g.b * 0.5);
    }

    // -- the finale, fired from the bay (or over the landmark) in time with the last formation
    updateFireworkShow(info.show, fireworkLevel(ev, ev.phaseProgress) * night, t, t === info.bornAt);
    if (showActive(info.show, t)) {
      const bay = findBayFireworkPoint(tiles, ev.x, ev.y, ev.w, ev.h);
      this.drawFireworks(ev.id, bay.wx, bay.overWater ? WATER_Y + computeSeaLevelLift(state.seaLevelCm) : roof, bay.wz, info.show, fade, t, nf, bay.overWater);
    }
  }


  public dispose(): void {
    releaseRegattaFeed(this.feed);
    this.alpha.dispose();
    this.add.dispose();
    this.info.clear();
    this.visible.length = 0;
  }
}
