/**
 * Flying shots for the 3D battle effects: arrows, stones, shells, cannonballs, bolts and spells travelling along an arc
 * from the shooter to the target (the `projectile` records in `state.effects`; the legacy 2D renderer draws them in
 * `render/sprites.ts`).
 *
 * One `InstancedMesh` per `ProjectileKind`, each with a fixed capacity of `MAX_BATTLE_FX` and a geometry built once
 * (vertex colours, flat shading, no per-shot mesh). They share the dynamic layer's vehicle material, so they are lit
 * like every unit and use its two shader bands instead of a shader of their own:
 *  - `aTint = 1` parts take the per-instance colour (`fx.color`): the arrow's fletching, the shell's band, the bolt's
 *    sleeve, the spell's body, the cannonball's ember tail. Everything else keeps its vertex colour.
 *  - `aEmis` 1.05..2.85 glows in its own colour at night only (the arrow's fletching, so a shot is still readable in the
 *    dark); `aEmis > 4.5` is the arcane band that glows by day too (bolts, spells, the cannonball's tail).
 *
 * Every model points along local +Z (the dynamic layer's convention), so a shot's heading is a rotation about +Y.
 * `projectileYaw` and `projectilePitch` are pure functions of the effect, so a camera rotation (which only changes the
 * view matrix) cannot change them.
 *
 * With nothing flying `update` returns before touching a buffer and the meshes stay hidden.
 */
import * as THREE from 'three';
import type { ProjectileKind, VisualEffect } from '../../types.ts';
import { groundHeightAt, hash01 } from '../coords3d.ts';
import { type RGB, type V3, rgb, shade } from '../geoKit.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { acquireDynamicMaterials, getDynamicVehicleMaterial, releaseDynamicMaterials } from '../dynamic/materials.ts';
import { VehicleGeoBuilder } from '../dynamic/models.ts';
import {
  ARC_APEX,
  MAX_BATTLE_FX,
  effectProgress,
  flightEnd,
  flightProgressAt,
  projectileKindOf,
  projectilePoint,
  selectLiveFx,
  type ProjectilePoint,
} from './battleFxLogic.ts';
import type { BattleFxFrame, BattleFxLayer } from './battleLayers.ts';

/** Height above the ground (tiles) of a shot as it leaves the shooter: about a bow arm, not the soles of the feet. */
export const PROJECTILE_START_LIFT = 0.38;
/** Height above the ground (tiles) of a shot as it reaches the target: about chest height of a unit. */
export const PROJECTILE_END_LIFT = 0.22;

export const PROJECTILE_KINDS: readonly ProjectileKind[] = ['arrow', 'bolt', 'stone', 'shell', 'spell', 'cannonball'];

/** Uniform instance scale per kind, on top of the sizes the geometries are authored at. The knob to tune the look. */
export const PROJECTILE_SCALE: Record<ProjectileKind, number> = {
  arrow: 1,
  bolt: 1,
  stone: 1,
  shell: 1,
  spell: 1,
  cannonball: 1,
};

/** Full turns about the flight axis between launch and landing (a stone tumbles, a spell spins; the rest fly true). */
const SPIN_TURNS: Record<ProjectileKind, number> = {
  arrow: 0,
  bolt: 0,
  stone: 1.5,
  shell: 0,
  spell: 2.5,
  cannonball: 0,
};

// ---------------------------------------------------------------------------------------------------------------------
// Pure maths
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Heading of a shot in the horizontal world plane, as a rotation about +Y that turns a model's local +Z (its nose) to
 * the direction of travel: `(sin yaw, 0, cos yaw)`.
 *
 * Sim tile coordinates map straight onto world axes (world X = sim x, world Z = sim y; a unit at `u.x, u.y` is drawn at
 * `(u.x, ?, u.y)` and effects are spawned with the same numbers), so the heading comes from the sim-space direction
 * `(x2 - x, y2 - y)` alone. It takes no camera: rotating the view changes the view matrix, not this. The arc only bends
 * a shot in the vertical plane, so the heading is the same at every `t01` (the parameter is kept so a future curved
 * path can change it without touching callers).
 */
export function projectileYaw(fx: VisualEffect, _t01: number): number {
  const dx = (fx.x2 ?? fx.x) - fx.x;
  const dz = (fx.y2 ?? fx.y) - fx.y;
  if (dx === 0 && dz === 0) return 0;
  return Math.atan2(dx, dz);
}

/**
 * Nose-up angle (radians) of a shot at `t01`: the slope of its arc, so it climbs at launch, is level at the apex and
 * dives on landing. The arc height is `4 * apex * len * t * (1 - t)` over a run of `len * t` (`battleFxLogic.ts`), so the
 * slope is `4 * apex * (1 - 2t)`: it depends on the apex fraction only, not on how far the shot goes. 0 for flat kinds
 * (a bolt) and for a shot with no length. The start / end lift (0.16 tile in all) and the slope of the ground under the
 * path are left out of the angle, so on a steep hillside a shot can look a few degrees off its true line: cosmetic.
 */
export function projectilePitch(fx: VisualEffect, t01: number): number {
  const kind = projectileKindOf(fx);
  const apex = kind ? ARC_APEX[kind] : 0;
  if (!(apex > 0)) return 0; // flat kinds, impact-only effects and an unknown kind all stay level
  const dx = (fx.x2 ?? fx.x) - fx.x;
  const dy = (fx.y2 ?? fx.y) - fx.y;
  if (dx * dx + dy * dy < 1e-9) return 0;
  const t = t01 < 0 ? 0 : t01 > 1 ? 1 : t01;
  return Math.atan(4 * apex * (1 - 2 * t));
}

// ---------------------------------------------------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------------------------------------------------

const WOOD = rgb('#a9783f');
const STEEL = rgb('#c3ccd6');
const ROCK = rgb('#8b8176');
const IRON = rgb('#272b31');
const GUNMETAL = rgb('#343a43');
const WHITE_HOT = rgb('#ffffff');
const SPELL_CORE = rgb('#f5f3ff');

/** Colour a kind's tinted part takes when the effect carries no usable `color`. */
const DEFAULT_TINT: Record<ProjectileKind, RGB> = {
  arrow: rgb('#f1ece1'),
  bolt: rgb('#7dd3fc'),
  stone: rgb('#ffffff'),
  shell: rgb('#fbbf24'),
  spell: rgb('#a78bfa'),
  cannonball: rgb('#fb923c'),
};

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const TINT_CACHE_MAX = 64;
const tintCache = new Map<string, RGB | null>();

/** Linear RGB of an effect's CSS hex colour (parsed once per distinct string), or `fallback` when missing or not hex. */
function tintOf(color: string | undefined, fallback: RGB): RGB {
  if (color === undefined) return fallback;
  let c = tintCache.get(color);
  if (c === undefined) {
    if (tintCache.size >= TINT_CACHE_MAX) tintCache.clear();
    c = HEX_COLOR.test(color) ? rgb(color) : null;
    tintCache.set(color, c);
  }
  return c ?? fallback;
}

// ---------------------------------------------------------------------------------------------------------------------
// Geometry (tile units, +Z forward, +Y up, origin at the middle of the shot)
// ---------------------------------------------------------------------------------------------------------------------

/** `t` = 1 takes the per-instance tint; `e` is the emissive band (see the file header). */
interface Paint {
  e?: number;
  t?: number;
}

/** A triangle wound so its normal points away from `center` (a point inside the solid it belongs to). */
function tri3(b: VehicleGeoBuilder, p0: V3, p1: V3, p2: V3, center: V3, color: RGB, p: Paint): void {
  const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
  const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const out = nx * (p0[0] - center[0]) + ny * (p0[1] - center[1]) + nz * (p0[2] - center[2]);
  if (out >= 0) b.tri(p0, p1, p2, color, p.e ?? 0, p.t ?? 0);
  else b.tri(p0, p2, p1, color, p.e ?? 0, p.t ?? 0);
}

/** A flat shape seen from both sides (fletching): the same triangle wound both ways. */
function tri2Sided(b: VehicleGeoBuilder, p0: V3, p1: V3, p2: V3, color: RGB, p: Paint): void {
  b.tri(p0, p1, p2, color, p.e ?? 0, p.t ?? 0);
  b.tri(p0, p2, p1, color, p.e ?? 0, p.t ?? 0);
}

/** Point on the ring of radius `r` at axial position `z`; `phase` turns the ring (a 4-sided ring at 0.5 is a square). */
function ring(z: number, r: number, i: number, sides: number, phase: number): V3 {
  const a = ((i + phase) / sides) * Math.PI * 2;
  return [Math.cos(a) * r, Math.sin(a) * r, z];
}

/** A rod along Z from `z0` to `z1` (radius `r0` to `r1`), closed at both ends. */
function rod(b: VehicleGeoBuilder, z0: number, z1: number, r0: number, r1: number, sides: number, color: RGB, p: Paint): void {
  const c: V3 = [0, 0, (z0 + z1) / 2];
  const phase = sides === 4 ? 0.5 : 0;
  for (let i = 0; i < sides; i++) {
    const a0 = ring(z0, r0, i, sides, phase), a1 = ring(z0, r0, i + 1, sides, phase);
    const b0 = ring(z1, r1, i, sides, phase), b1 = ring(z1, r1, i + 1, sides, phase);
    tri3(b, a0, a1, b1, c, color, p);
    tri3(b, a0, b1, b0, c, color, p);
    tri3(b, [0, 0, z0], a1, a0, c, color, p);
    tri3(b, [0, 0, z1], b0, b1, c, color, p);
  }
}

/** A cone along Z from a base ring at `zBase` to a point at `zTip` (either way round). `cap` closes the base. */
function cone(b: VehicleGeoBuilder, zBase: number, rBase: number, zTip: number, sides: number, color: RGB, p: Paint, cap = true): void {
  const c: V3 = [0, 0, (zBase + zTip) / 2];
  const tip: V3 = [0, 0, zTip];
  const phase = sides === 4 ? 0.5 : 0;
  for (let i = 0; i < sides; i++) {
    const a0 = ring(zBase, rBase, i, sides, phase), a1 = ring(zBase, rBase, i + 1, sides, phase);
    tri3(b, a0, a1, tip, c, color, p);
    if (cap) tri3(b, [0, 0, zBase], a1, a0, c, color, p);
  }
}

/** Two cones back to back: a point at `zTail`, a widest ring at `zMid`, a point at `zNose`. */
function spindle(b: VehicleGeoBuilder, zTail: number, zMid: number, zNose: number, r: number, sides: number, color: RGB, p: Paint): void {
  const c: V3 = [0, 0, zMid];
  for (let i = 0; i < sides; i++) {
    const a0 = ring(zMid, r, i, sides, 0), a1 = ring(zMid, r, i + 1, sides, 0);
    tri3(b, a0, a1, [0, 0, zNose], c, color, p);
    tri3(b, a1, a0, [0, 0, zTail], c, color, p);
  }
}

/** Octahedron with its points on the axes, then turned `turn` radians about Z (a second one turned 45 degrees makes a star). */
function octa(b: VehicleGeoBuilder, rx: number, rz: number, turn: number, color: RGB, p: Paint): void {
  const c = Math.cos(turn), s = Math.sin(turn);
  const at = (x: number, y: number, z: number): V3 => [x * c - y * s, x * s + y * c, z];
  const ctr: V3 = [0, 0, 0];
  const eq: V3[] = [at(rx, 0, 0), at(0, rx, 0), at(-rx, 0, 0), at(0, -rx, 0)];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    tri3(b, [0, 0, rz], eq[i], eq[j], ctr, color, p);
    tri3(b, [0, 0, -rz], eq[j], eq[i], ctr, color, p);
  }
}

/** UV sphere with its poles on the Z axis. `look` styles each band of faces by its height `zn` (-1..1) and segment. */
function sphere(
  b: VehicleGeoBuilder,
  rxy: number,
  rz: number,
  segs: number,
  rings: number,
  look: (zn: number, seg: number) => { color: RGB } & Paint
): void {
  const pt = (r: number, s: number): V3 => {
    const lat = -Math.PI / 2 + (r / rings) * Math.PI;
    const a = (s / segs) * Math.PI * 2;
    const rr = Math.cos(lat) * rxy;
    return [Math.cos(a) * rr, Math.sin(a) * rr, Math.sin(lat) * rz];
  };
  const ctr: V3 = [0, 0, 0];
  for (let r = 0; r < rings; r++) {
    const zn = (Math.sin(-Math.PI / 2 + ((r + 0.5) / rings) * Math.PI));
    for (let s = 0; s < segs; s++) {
      const l = look(zn, s);
      const a = pt(r, s), bb = pt(r, s + 1), c = pt(r + 1, s + 1), d = pt(r + 1, s);
      if (r === 0) tri3(b, a, c, d, ctr, l.color, l);
      else if (r === rings - 1) tri3(b, a, bb, c, ctr, l.color, l);
      else {
        tri3(b, a, bb, c, ctr, l.color, l);
        tri3(b, a, c, d, ctr, l.color, l);
      }
    }
  }
}

/** A rough boulder: an 80-face icosphere with every vertex pushed in or out by a hash of where it is (so edges stay shut). */
function rock(b: VehicleGeoBuilder, radius: number): void {
  const ico = new THREE.IcosahedronGeometry(1, 1);
  const pos = ico.getAttribute('position');
  const vert = (i: number): V3 => {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = hash01(Math.round(x * 1000), Math.round(y * 1000), Math.round(z * 1000));
    const rr = radius * (0.8 + 0.4 * k);
    return [x * rr, y * rr * 0.86, z * rr * 1.05];
  };
  const ctr: V3 = [0, 0, 0];
  for (let f = 0; f < pos.count / 3; f++) {
    const color = shade(ROCK, 0.78 + 0.32 * hash01(f, 17));
    tri3(b, vert(f * 3), vert(f * 3 + 1), vert(f * 3 + 2), ctr, color, {});
  }
  ico.dispose();
}

/** Thin shaft, steel head and crossed fletching (the only tinted, night-glowing part), about 0.3 tile nock to tip. */
function buildArrow(b: VehicleGeoBuilder): void {
  rod(b, -0.13, 0.095, 0.012, 0.012, 4, WOOD, {});
  cone(b, 0.09, 0.026, 0.15, 4, STEEL, {});
  const fletch: Paint = { t: 1, e: 1.4 };
  const white = rgb('#ffffff'); // the instance colour paints it
  // vertical vane, then horizontal vane: short edge at the shaft, long edge at the nock
  tri2Sided(b, [0, -0.012, -0.095], [0, -0.034, -0.15], [0, 0.034, -0.15], white, fletch);
  tri2Sided(b, [0, -0.012, -0.095], [0, 0.034, -0.15], [0, 0.012, -0.095], white, fletch);
  tri2Sided(b, [-0.012, 0, -0.095], [-0.034, 0, -0.15], [0.034, 0, -0.15], white, fletch);
  tri2Sided(b, [-0.012, 0, -0.095], [0.034, 0, -0.15], [0.012, 0, -0.095], white, fletch);
}

/** A tracer: a long white-hot core inside a tinted glowing sleeve, both bright by day (arcane band). */
function buildBolt(b: VehicleGeoBuilder): void {
  spindle(b, -0.28, 0.06, 0.28, 0.026, 6, rgb('#ffffff'), { e: 4.9, t: 1 });
  spindle(b, -0.2, 0.05, 0.27, 0.011, 6, WHITE_HOT, { e: 5.4 });
}

function buildStone(b: VehicleGeoBuilder): void {
  rock(b, 0.075);
}

/** A dark shell, longer than it is wide, with a bright band round its middle in the effect colour. */
function buildShell(b: VehicleGeoBuilder): void {
  const white = rgb('#ffffff');
  sphere(b, 0.062, 0.08, 8, 8, (zn) => (Math.abs(zn) < 0.26 ? { color: white, t: 1 } : { color: GUNMETAL }));
}

/** A star-shaped crystal (two octahedra, one turned 45 degrees) with a short glowing tail. All arcane band. */
function buildSpell(b: VehicleGeoBuilder): void {
  const white = rgb('#ffffff');
  octa(b, 0.07, 0.09, 0, white, { e: 5.0, t: 1 });
  octa(b, 0.062, 0.06, Math.PI / 4, SPELL_CORE, { e: 5.4 });
  cone(b, -0.05, 0.03, -0.2, 5, white, { e: 4.7, t: 1 }, false);
}

/** An iron ball trailing a short glowing ember tail in the effect colour (so a dark ball can be followed by eye). */
function buildCannonball(b: VehicleGeoBuilder): void {
  sphere(b, 0.052, 0.052, 8, 6, () => ({ color: IRON }));
  cone(b, -0.04, 0.03, -0.17, 5, rgb('#ffffff'), { e: 4.9, t: 1 }, false);
}

const BUILDERS: Record<ProjectileKind, (b: VehicleGeoBuilder) => void> = {
  arrow: buildArrow,
  bolt: buildBolt,
  stone: buildStone,
  shell: buildShell,
  spell: buildSpell,
  cannonball: buildCannonball,
};

function buildGeometry(kind: ProjectileKind): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  BUILDERS[kind](b);
  const geo = b.toGeometry();
  // The vehicle shader reads a per-instance `aSwing` (limb animation). Zeros: nothing here swings. Without the
  // attribute WebGL would feed a leftover constant, so give it a real one like every other pool does.
  const swing = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BATTLE_FX), 1);
  geo.setAttribute('aSwing', swing);
  return geo;
}

// ---------------------------------------------------------------------------------------------------------------------
// The layer
// ---------------------------------------------------------------------------------------------------------------------

interface Slot {
  kind: ProjectileKind;
  mesh: THREE.InstancedMesh;
  colors: Float32Array;
  count: number;
}

const _pt: ProjectilePoint = { x: 0, y: 0, h: 0 };
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _mat = new THREE.Matrix4();

export class ProjectileFx implements BattleFxLayer {
  private readonly slots: Slot[] = [];
  private readonly slotByKind = {} as Record<ProjectileKind, Slot>;
  private disposed = false;

  constructor(root: THREE.Object3D, _scene: THREE.Scene) {
    // Hold the shared vehicle material while this layer exists (the dynamic layer holds it too; the count is shared).
    acquireDynamicMaterials();
    const material = getDynamicVehicleMaterial();
    for (const kind of PROJECTILE_KINDS) {
      const mesh = new THREE.InstancedMesh(buildGeometry(kind), material, MAX_BATTLE_FX);
      mesh.name = `projectile-${kind}`;
      mesh.frustumCulled = false; // the instances move all over the map
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const colors = new Float32Array(MAX_BATTLE_FX * 3).fill(1);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      root.add(mesh);
      const slot: Slot = { kind, mesh, colors, count: 0 };
      this.slots.push(slot);
      this.slotByKind[kind] = slot;
    }
  }

  update(frame: BattleFxFrame): void {
    if (this.disposed) return;
    const effects = frame.state.effects;
    // Far out a shot is ~2 px: skip it all. With nothing in the list there is nothing to do either.
    if (frame.farLod || effects.length === 0) {
      this.hideAll();
      return;
    }
    const live = selectLiveFx(effects, frame.camX, frame.camZ, frame.cullR);
    if (live.length === 0) {
      this.hideAll();
      return;
    }

    for (const slot of this.slots) slot.count = 0;
    const tiles = frame.state.tiles;
    const lift = PROJECTILE_END_LIFT - PROJECTILE_START_LIFT;
    for (let i = 0; i < live.length; i++) {
      const fx = live[i];
      const kind = projectileKindOf(fx);
      if (kind === null) continue; // a battle effect that is not a flying shot (impacts have their own layer)
      const slot = this.slotByKind[kind];
      if (slot === undefined) continue; // a kind this build does not know: skip it rather than throw mid-frame
      const n = slot.count;
      if (n >= MAX_BATTLE_FX) continue;

      // The shot flies for the first part of its life; the rest is its landing, drawn by impactFx.ts. Once it has
      // arrived it is gone (an arrow that stopped in the dust would hang there for a tenth of a second).
      const life = effectProgress(fx);
      if (life > flightEnd(fx) + 1e-9) continue; // (the touchdown frame itself still draws the shot at its target)
      const t = flightProgressAt(fx, life);
      const p = projectilePoint(fx, t, _pt);
      if (!Number.isFinite(p.x + p.y + p.h)) continue;
      // World x = sim x, world z = sim y. The ground is read under the shot, so it follows hills; `h` is the arc.
      const y = groundHeightAt(frame.mesh, tiles, p.x, p.y) + PROJECTILE_START_LIFT + lift * t + p.h;

      const turns = SPIN_TURNS[kind];
      const spin = turns === 0 ? 0 : (turns * t + (fx.id % 8) / 8) * Math.PI * 2;
      // Heading about +Y, then nose-up about X (a positive rotation about +X tips +Z down, hence the minus), then roll.
      _euler.set(-projectilePitch(fx, t), projectileYaw(fx, t), spin, 'YXZ');
      _quat.setFromEuler(_euler);
      const s = PROJECTILE_SCALE[kind];
      _mat.compose(_pos.set(p.x, y, p.y), _quat, _scale.set(s, s, s));
      slot.mesh.setMatrixAt(n, _mat);

      const c = tintOf(fx.color, DEFAULT_TINT[kind]);
      slot.colors[n * 3] = c[0];
      slot.colors[n * 3 + 1] = c[1];
      slot.colors[n * 3 + 2] = c[2];
      slot.count = n + 1;
    }

    for (const slot of this.slots) {
      const mesh = slot.mesh;
      mesh.count = slot.count;
      mesh.visible = slot.count > 0;
      if (slot.count > 0) {
        markUsedRange(mesh.instanceMatrix, slot.count);
        if (mesh.instanceColor) markUsedRange(mesh.instanceColor, slot.count);
      }
    }
  }

  invalidate(): void {
    this.hideAll();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const slot of this.slots) {
      slot.mesh.removeFromParent();
      slot.mesh.dispose();
      slot.mesh.geometry.dispose();
      slot.count = 0;
    }
    // The material is shared with the dynamic layer, so it is released (freed when the last holder lets go), not disposed.
    releaseDynamicMaterials();
  }

  private hideAll(): void {
    for (const slot of this.slots) {
      slot.count = 0;
      if (slot.mesh.visible) slot.mesh.visible = false;
      if (slot.mesh.count !== 0) slot.mesh.count = 0;
    }
  }
}
