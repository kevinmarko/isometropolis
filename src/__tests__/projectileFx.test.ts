/**
 * The 3D projectile layer (render3d/fx/projectileFx.ts): arrows, stones, shells, cannonballs, bolts and spells flying
 * from a shooter to a target as instanced meshes.
 *
 * The pure maths (heading and pitch) is tested directly; the layer itself is run in node against a real `WorldState`
 * and a `TerrainMeshCache` (no WebGL needed: an InstancedMesh is just buffers until a renderer draws it).
 *
 * Conventions every expectation below is derived from, not invented:
 *  - World axes: X = sim x, Z = sim y, Y = up (coords3d.ts header). A unit at `u.x, u.y` is drawn at world
 *    `(u.x, ?, u.y)` (pedestrians.ts `placeAtDrawbridge`: `let x = u.x; let z = u.y`), and effects carry the same kind of
 *    coordinates (units.ts spawns them with `x: u.x, y: u.y`), so there is no +-0.5 shift between sim and world.
 *  - Every model in the dynamic layer points along local +Z (models.ts: "+Z forward, +Y up"). Rotating by `yaw` about
 *    +Y therefore sends +Z to `(sin yaw, 0, cos yaw)`.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { WorldState } from '../sim/engine.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { ELEV_UNIT, groundHeightAt } from '../render3d/coords3d.ts';
import type { ProjectileKind, VisualEffect } from '../types.ts';
import { ARC_APEX, MAX_BATTLE_FX, effectProgress, flightEnd, flightProgressAt, projectilePoint } from '../render3d/fx/battleFxLogic.ts';
import type { BattleFxFrame } from '../render3d/fx/battleLayers.ts';
import {
  PROJECTILE_END_LIFT,
  PROJECTILE_START_LIFT,
  ProjectileFx,
  projectilePitch,
  projectileYaw,
} from '../render3d/fx/projectileFx.ts';

const ALL_KINDS: ProjectileKind[] = ['arrow', 'bolt', 'stone', 'shell', 'spell', 'cannonball'];
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);

let nextId = 1;
/**
 * A projectile effect `t` of the way through its FLIGHT (0 = just launched, 1 = touching down). The rest of its life is
 * the landing, which impactFx.ts draws: this layer draws the shot only while it is in the air.
 */
function shot(p: Partial<VisualEffect> & { t?: number } = {}): VisualEffect {
  const { t = 0, ...rest } = p;
  const maxTimer = 0.4;
  const fx: VisualEffect = {
    id: nextId++,
    type: 'projectile',
    x: 100.5,
    y: 100.5,
    x2: 106.5,
    y2: 100.5,
    timer: maxTimer,
    maxTimer,
    ...rest,
  };
  fx.timer = fx.maxTimer * (1 - t * flightEnd(fx));
  return fx;
}

/** World direction a model's local +Z is turned to by a yaw about +Y. */
function headingOf(yaw: number): THREE.Vector3 {
  return FORWARD.clone().applyAxisAngle(Y_AXIS, yaw);
}

describe('projectileYaw', () => {
  it('points along world +x for a shot toward larger sim x (sim x is world x)', () => {
    const h = headingOf(projectileYaw(shot({ x: 0, y: 0, x2: 5, y2: 0 }), 0));
    expect(h.x).toBeCloseTo(1, 6);
    expect(h.y).toBeCloseTo(0, 6);
    expect(h.z).toBeCloseTo(0, 6);
  });

  it('points along world +z for a shot toward larger sim y (sim y is world z)', () => {
    const h = headingOf(projectileYaw(shot({ x: 0, y: 0, x2: 0, y2: 5 }), 0));
    expect(h.x).toBeCloseTo(0, 6);
    expect(h.z).toBeCloseTo(1, 6);
  });

  it('turns half a circle when the shot is reversed', () => {
    const fwd = projectileYaw(shot({ x: 0, y: 0, x2: 5, y2: 0 }), 0);
    const back = projectileYaw(shot({ x: 5, y: 0, x2: 0, y2: 0 }), 0);
    const turn = Math.abs(Math.atan2(Math.sin(back - fwd), Math.cos(back - fwd)));
    expect(turn).toBeCloseTo(Math.PI, 6);
    const h = headingOf(back);
    expect(h.x).toBeCloseTo(-1, 6);
  });

  it('is a plain compass heading in the sim plane: a diagonal shot splits x and z equally (no isometric skew)', () => {
    const h = headingOf(projectileYaw(shot({ x: 10, y: 10, x2: 13, y2: 13 }), 0));
    expect(h.x).toBeCloseTo(Math.SQRT1_2, 6);
    expect(h.z).toBeCloseTo(Math.SQRT1_2, 6);
    const w = headingOf(projectileYaw(shot({ x: 10, y: 10, x2: 8, y2: 13 }), 0));
    expect(w.x).toBeLessThan(0);
    expect(w.z).toBeGreaterThan(0);
    expect(w.x / w.z).toBeCloseTo(-2 / 3, 6);
  });

  it('does not depend on the camera: it takes only the effect and t, and is the same at every t', () => {
    // A camera rotation changes the view matrix, never an instance's world transform, so there is nothing to feed in.
    // Guard the shape of the function so nobody adds a camera argument later.
    expect(projectileYaw.length).toBe(2);
    const s = shot({ x: 3, y: 4, x2: 9, y2: -2 });
    const yaw0 = projectileYaw(s, 0);
    for (const t of [0.1, 0.25, 0.5, 0.75, 0.999, 1]) expect(projectileYaw(s, t)).toBe(yaw0);
  });

  it('has a defined heading for a shot with no horizontal length', () => {
    expect(projectileYaw(shot({ x: 5, y: 5, x2: 5, y2: 5 }), 0.5)).toBe(0);
    expect(projectileYaw(shot({ x: 5, y: 5, x2: undefined, y2: undefined }), 0.5)).toBe(0);
  });
});

describe('projectilePitch', () => {
  it('rises at the start, is level at the apex and falls at the end for a stone', () => {
    const s = shot({ projectileKind: 'stone' });
    expect(projectilePitch(s, 0)).toBeGreaterThan(0);
    expect(projectilePitch(s, 0.5)).toBeCloseTo(0, 6);
    expect(projectilePitch(s, 1)).toBeLessThan(0);
    expect(projectilePitch(s, 0)).toBeCloseTo(-projectilePitch(s, 1), 6);
  });

  it('is the slope of the arc: atan(4 * apex * (1 - 2t)), whatever the range', () => {
    for (const kind of ['arrow', 'stone', 'shell', 'cannonball', 'spell'] as const) {
      for (const len of [2, 20]) {
        const s = shot({ projectileKind: kind, x: 0, y: 0, x2: len, y2: 0 });
        expect(projectilePitch(s, 0)).toBeCloseTo(Math.atan(4 * ARC_APEX[kind]), 6);
        expect(projectilePitch(s, 0.25)).toBeCloseTo(Math.atan(2 * ARC_APEX[kind]), 6);
      }
    }
  });

  it('agrees with a finite difference of the arc height from projectilePoint', () => {
    const s = shot({ projectileKind: 'arrow', x: 0, y: 0, x2: 6, y2: 8 }); // length 10
    for (const t of [0.1, 0.3, 0.6, 0.9]) {
      const e = 1e-4;
      const a = projectilePoint(s, t - e);
      const b = projectilePoint(s, t + e);
      const run = Math.hypot(b.x - a.x, b.y - a.y);
      expect(Math.tan(projectilePitch(s, t))).toBeCloseTo((b.h - a.h) / run, 3);
    }
  });

  it('is zero throughout for a bolt (it flies flat)', () => {
    const s = shot({ projectileKind: 'bolt' });
    for (const t of [0, 0.2, 0.5, 0.8, 1]) expect(projectilePitch(s, t)).toBe(0);
  });
});

describe('ProjectileFx layer', () => {
  let state: WorldState;
  let mesh: TerrainMeshCache;
  let root: THREE.Group;
  let layer: ProjectileFx;

  function frame(over: Partial<BattleFxFrame> = {}): BattleFxFrame {
    return {
      state,
      mesh,
      timeSec: 1,
      nightFactor: 0,
      camX: 100,
      camZ: 100,
      cullR: 60,
      farLod: false,
      ...over,
    };
  }
  const meshes = (): THREE.InstancedMesh[] => root.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);
  const meshOf = (kind: ProjectileKind): THREE.InstancedMesh => {
    const m = root.getObjectByName(`projectile-${kind}`);
    if (!(m instanceof THREE.InstancedMesh)) throw new Error(`no mesh for ${kind}`);
    return m;
  };
  const drawn = (m: THREE.InstancedMesh): number => (m.visible ? m.count : 0);
  const totalDrawn = (): number => meshes().reduce((n, m) => n + drawn(m), 0);

  beforeAll(() => {
    state = new WorldState('living_pantheon', 4242);
    mesh = new TerrainMeshCache();
    // Solid raised land around the test corridor, so ground height is not zero and not water.
    mesh.vertexH.fill(2);
    for (let y = 90; y < 112; y++) {
      for (let x = 90; x < 125; x++) {
        const t = state.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 2;
      }
    }
  });

  beforeEach(() => {
    state.effects.length = 0;
    root = new THREE.Group();
    layer = new ProjectileFx(root, new THREE.Scene());
  });

  it('builds one hidden instanced mesh per projectile kind, with fixed capacity and vertex colours', () => {
    const ms = meshes();
    expect(ms.map((m) => m.name).sort()).toEqual(ALL_KINDS.map((k) => `projectile-${k}`).sort());
    for (const m of ms) {
      expect(m.visible).toBe(false);
      expect(m.count).toBe(0);
      expect(m.frustumCulled).toBe(false);
      expect(m.instanceMatrix.count).toBe(MAX_BATTLE_FX);
      expect(m.instanceColor?.count).toBe(MAX_BATTLE_FX);
      expect((m.material as THREE.MeshStandardMaterial).vertexColors).toBe(true);
      const geo = m.geometry;
      expect(geo.getAttribute('color')).toBeDefined();
      expect(geo.getAttribute('position').count % 3).toBe(0); // non-indexed triangles
      expect(geo.getAttribute('position').count).toBeGreaterThan(0);
    }
  });

  it('keeps each model small: at most 120 triangles, so 160 of one kind stay cheap', () => {
    const tris: Record<string, number> = {};
    for (const k of ALL_KINDS) tris[k] = meshOf(k).geometry.getAttribute('position').count / 3;
    for (const k of ALL_KINDS) expect(tris[k], k).toBeLessThanOrEqual(120);
  });

  it('models an arrow about 0.3 tile long, pointing along +Z', () => {
    const geo = meshOf('arrow').geometry;
    geo.computeBoundingBox();
    const box = geo.boundingBox as THREE.Box3;
    expect(box.max.z - box.min.z).toBeGreaterThan(0.26);
    expect(box.max.z - box.min.z).toBeLessThan(0.34);
    // The head sits ahead of the origin, the fletching behind it.
    expect(box.max.z).toBeGreaterThan(0.1);
    expect(box.min.z).toBeLessThan(-0.1);
  });

  it('winds the faces of the solid shots outward (a back-facing triangle is culled and the shape would vanish)', () => {
    for (const kind of ['stone', 'shell', 'cannonball'] as const) {
      const geo = meshOf(kind).geometry;
      const pos = geo.getAttribute('position');
      const nor = geo.getAttribute('normal');
      let inward = 0;
      for (let i = 0; i < pos.count; i += 3) {
        const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
        const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
        const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
        if (nor.getX(i) * cx + nor.getY(i) * cy + nor.getZ(i) * cz <= 0) inward++;
      }
      expect(inward, kind).toBe(0);
    }
  });

  it('draws one instance per live projectile, in the mesh for its kind', () => {
    state.effects.push(shot({ projectileKind: 'arrow', t: 0.3 }), shot({ projectileKind: 'arrow', t: 0.6 }), shot({ projectileKind: 'stone', t: 0.5 }));
    layer.update(frame());
    expect(totalDrawn()).toBe(3);
    expect(drawn(meshOf('arrow'))).toBe(2);
    expect(drawn(meshOf('stone'))).toBe(1);
    for (const k of ['bolt', 'shell', 'spell', 'cannonball'] as const) expect(drawn(meshOf(k))).toBe(0);
    expect(meshOf('arrow').visible).toBe(true);
    expect(meshOf('bolt').visible).toBe(false);
  });

  it('draws every kind in its own mesh', () => {
    for (const k of ALL_KINDS) state.effects.push(shot({ projectileKind: k, t: 0.4 }));
    layer.update(frame());
    expect(totalDrawn()).toBe(ALL_KINDS.length);
    for (const k of ALL_KINDS) expect(drawn(meshOf(k))).toBe(1);
  });

  it('draws an untyped projectile with a target as an arrow, and ignores effects that are not flying shots', () => {
    state.effects.push(
      shot({ projectileKind: undefined, t: 0.5 }), // arrow by default
      shot({ projectileKind: undefined, x2: undefined, y2: undefined, t: 0.5 }), // no target, no kind: impact only
      { id: nextId++, type: 'shockwave', x: 100.5, y: 100.5, timer: 0.4, maxTimer: 0.8, battle: true },
      { id: nextId++, type: 'lightning', x: 100.5, y: 100.5, x2: 104, y2: 100.5, timer: 0.2, maxTimer: 0.4 }
    );
    layer.update(frame());
    expect(totalDrawn()).toBe(1);
    expect(drawn(meshOf('arrow'))).toBe(1);
  });

  it('places the instance at (shooter-to-target point, ground + lift + arc height, ...) in world space', () => {
    const s = shot({ projectileKind: 'stone', x: 100.5, y: 99.5, x2: 108.5, y2: 103.5, t: 0.5 });
    state.effects.push(s);
    layer.update(frame());
    const m = new THREE.Matrix4();
    meshOf('stone').getMatrixAt(0, m);
    const pos = new THREE.Vector3().setFromMatrixPosition(m);
    const p = projectilePoint(s, flightProgressAt(s, effectProgress(s)));
    const ground = groundHeightAt(mesh, state.tiles, p.x, p.y);
    expect(ground).toBeGreaterThan(ELEV_UNIT); // the corridor really is raised land
    const lift = PROJECTILE_START_LIFT + (PROJECTILE_END_LIFT - PROJECTILE_START_LIFT) * 0.5;
    expect(pos.x).toBeCloseTo(104.5, 5); // halfway in sim x: world x is sim x
    expect(pos.z).toBeCloseTo(101.5, 5); // halfway in sim y: world z is sim y
    expect(p.h).toBeGreaterThan(1); // a long stone lob really is high
    expect(pos.y).toBeCloseTo(ground + lift + p.h, 5);
  });

  it('starts just above the shooter and ends just above the target, with no arc height at either end', () => {
    const start = shot({ projectileKind: 'arrow', t: 0 });
    const end = shot({ projectileKind: 'arrow', t: 1 });
    state.effects.push(start, end);
    layer.update(frame());
    const m = new THREE.Matrix4();
    const ys: THREE.Vector3[] = [];
    for (let i = 0; i < 2; i++) {
      meshOf('arrow').getMatrixAt(i, m);
      ys.push(new THREE.Vector3().setFromMatrixPosition(m));
    }
    // selectLiveFx returns newest first: index 0 is `end`, index 1 is `start`.
    expect(ys[1].y).toBeCloseTo(groundHeightAt(mesh, state.tiles, 100.5, 100.5) + PROJECTILE_START_LIFT, 5);
    expect(ys[0].y).toBeCloseTo(groundHeightAt(mesh, state.tiles, 106.5, 100.5) + PROJECTILE_END_LIFT, 5);
    expect(PROJECTILE_START_LIFT).toBeGreaterThan(PROJECTILE_END_LIFT);
  });

  it('turns the model so its nose follows the arc: up at launch, level at the apex, down on landing', () => {
    const s0 = shot({ projectileKind: 'stone', x: 100.5, y: 100.5, x2: 106.5, y2: 100.5, t: 0 });
    const s5 = shot({ projectileKind: 'stone', x: 100.5, y: 100.5, x2: 106.5, y2: 100.5, t: 0.5 });
    const s1 = shot({ projectileKind: 'stone', x: 100.5, y: 100.5, x2: 106.5, y2: 100.5, t: 1 });
    state.effects.push(s0, s5, s1);
    layer.update(frame());
    const m = new THREE.Matrix4();
    const noses = new Map<number, THREE.Vector3>();
    // newest first: index 0 = s1, 1 = s5, 2 = s0
    for (const [i, key] of [[0, 1], [1, 0.5], [2, 0]] as const) {
      meshOf('stone').getMatrixAt(i, m);
      noses.set(key, FORWARD.clone().transformDirection(m));
    }
    const up = noses.get(0) as THREE.Vector3;
    const mid = noses.get(0.5) as THREE.Vector3;
    const down = noses.get(1) as THREE.Vector3;
    expect(up.y).toBeGreaterThan(0.5);
    expect(mid.y).toBeCloseTo(0, 5);
    expect(down.y).toBeLessThan(-0.5);
    // all three still head along +x (sim x)
    for (const n of [up, mid, down]) expect(n.x).toBeGreaterThan(0.4);
    for (const n of [up, mid, down]) expect(n.z).toBeCloseTo(0, 5);
  });

  it('heads along the sim-space direction of travel: a (4, 3) shot has its nose along world (4, 3) / 5', () => {
    state.effects.push(shot({ projectileKind: 'bolt', x: 100.5, y: 100.5, x2: 104.5, y2: 103.5, t: 0.4 }));
    layer.update(frame());
    const m = new THREE.Matrix4();
    meshOf('bolt').getMatrixAt(0, m);
    const nose = FORWARD.clone().transformDirection(m);
    expect(nose.x).toBeCloseTo(0.8, 5);
    expect(nose.y).toBeCloseTo(0, 5); // a bolt flies flat
    expect(nose.z).toBeCloseTo(0.6, 5);
  });

  it('keeps every instance orientation the same wherever the camera looks (cull centre only decides what is drawn)', () => {
    state.effects.push(shot({ projectileKind: 'arrow', x: 100.5, y: 100.5, x2: 104.5, y2: 103.5, t: 0.2 }));
    layer.update(frame());
    const a = new THREE.Matrix4();
    meshOf('arrow').getMatrixAt(0, a);
    layer.update(frame({ camX: 112, camZ: 94, cullR: 40 }));
    const b = new THREE.Matrix4();
    meshOf('arrow').getMatrixAt(0, b);
    expect(b.elements).toEqual(a.elements);
  });

  it('tints the instance with the effect colour, and falls back to a kind colour when there is none', () => {
    state.effects.push(shot({ projectileKind: 'spell', color: '#ff0000', t: 0.3 }), shot({ projectileKind: 'arrow', t: 0.3 }), shot({ projectileKind: 'arrow', color: 'rgba(1,2,3,1)', t: 0.3 }));
    layer.update(frame());
    const spell = meshOf('spell').instanceColor as THREE.InstancedBufferAttribute;
    const red = new THREE.Color('#ff0000');
    expect(spell.getX(0)).toBeCloseTo(red.r, 5);
    expect(spell.getY(0)).toBeCloseTo(red.g, 5);
    expect(spell.getZ(0)).toBeCloseTo(red.b, 5);
    const arrow = meshOf('arrow').instanceColor as THREE.InstancedBufferAttribute;
    // untinted and unparsable colours both get the same, non-black default
    expect([arrow.getX(0), arrow.getY(0), arrow.getZ(0)]).toEqual([arrow.getX(1), arrow.getY(1), arrow.getZ(1)]);
    expect(arrow.getX(0) + arrow.getY(0) + arrow.getZ(0)).toBeGreaterThan(0.3);
  });

  it('hides every mesh and counts nothing when there are no effects', () => {
    layer.update(frame());
    expect(totalDrawn()).toBe(0);
    for (const m of meshes()) {
      expect(m.visible).toBe(false);
      expect(m.count).toBe(0);
    }
  });

  it('draws no shot once it has landed: the landing belongs to impactFx, so a stone does not sit in the dust', () => {
    const flying = shot({ projectileKind: 'stone', t: 0.9 });
    const landed = shot({ projectileKind: 'stone', t: 1 });
    landed.timer = landed.maxTimer * (1 - flightEnd(landed) - 0.05); // 5% of the life past touchdown
    state.effects.push(flying, landed);
    layer.update(frame());
    expect(drawn(meshOf('stone'))).toBe(1);
  });

  it('flies the whole flight in the first part of the life: halfway through the FLIGHT is not halfway through the life', () => {
    const s = shot({ projectileKind: 'stone', x: 100.5, y: 100.5, x2: 108.5, y2: 100.5, t: 0.5 });
    expect(effectProgress(s)).toBeCloseTo(0.5 * flightEnd(s), 9);
    expect(flightEnd(s)).toBeLessThan(1);
    state.effects.push(s);
    layer.update(frame());
    const m = new THREE.Matrix4();
    meshOf('stone').getMatrixAt(0, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).x).toBeCloseTo(104.5, 5);
  });

  it('hides the meshes again once the last projectile has landed', () => {
    state.effects.push(shot({ projectileKind: 'cannonball', t: 0.5 }));
    layer.update(frame());
    expect(totalDrawn()).toBe(1);
    state.effects.length = 0;
    layer.update(frame());
    expect(totalDrawn()).toBe(0);
    for (const m of meshes()) expect(m.visible).toBe(false);
  });

  it('does not touch GPU buffers while nothing is flying', () => {
    state.effects.push(shot({ projectileKind: 'arrow', t: 0.5 }));
    layer.update(frame());
    state.effects.length = 0;
    layer.update(frame()); // goes from drawn to hidden
    const before = meshes().map((m) => [m.instanceMatrix.version, m.instanceColor?.version]);
    for (let i = 0; i < 5; i++) layer.update(frame());
    expect(meshes().map((m) => [m.instanceMatrix.version, m.instanceColor?.version])).toEqual(before);
  });

  it('draws only the effects near the camera target', () => {
    state.effects.push(shot({ projectileKind: 'arrow', x: 100.5, y: 100.5, x2: 104.5, y2: 100.5, t: 0.5 }));
    state.effects.push(shot({ projectileKind: 'arrow', x: 200.5, y: 200.5, x2: 204.5, y2: 200.5, t: 0.5 }));
    layer.update(frame({ camX: 100, camZ: 100, cullR: 30 }));
    expect(drawn(meshOf('arrow'))).toBe(1);
  });

  it('draws at most MAX_BATTLE_FX instances for 400 effects, without throwing', () => {
    // Pushed straight into the array: `spawnEffect` itself caps the list at 160.
    for (let i = 0; i < 400; i++) {
      state.effects.push(shot({ projectileKind: ALL_KINDS[i % ALL_KINDS.length], x: 100.5 + (i % 7), t: (i % 10) / 10 }));
    }
    expect(() => layer.update(frame())).not.toThrow();
    expect(totalDrawn()).toBeLessThanOrEqual(MAX_BATTLE_FX);
    expect(totalDrawn()).toBeGreaterThan(0);
    for (const m of meshes()) expect(m.count).toBeLessThanOrEqual(MAX_BATTLE_FX);
  });

  it('caps one kind at its own capacity when all 400 effects are the same kind', () => {
    for (let i = 0; i < 400; i++) state.effects.push(shot({ projectileKind: 'arrow', t: (i % 10) / 10 }));
    expect(() => layer.update(frame())).not.toThrow();
    expect(drawn(meshOf('arrow'))).toBe(MAX_BATTLE_FX);
    expect(totalDrawn()).toBe(MAX_BATTLE_FX);
  });

  it('draws nothing when the camera is far out (farLod), even with live effects', () => {
    state.effects.push(shot({ projectileKind: 'arrow', t: 0.5 }), shot({ projectileKind: 'spell', t: 0.5 }));
    layer.update(frame({ farLod: true }));
    expect(totalDrawn()).toBe(0);
    for (const m of meshes()) expect(m.visible).toBe(false);
    // ...and zooming back in brings them back
    layer.update(frame({ farLod: false }));
    expect(totalDrawn()).toBe(2);
    // ...and zooming out again hides them
    layer.update(frame({ farLod: true }));
    expect(totalDrawn()).toBe(0);
  });

  it('skips a projectile kind it does not know instead of throwing mid-frame', () => {
    state.effects.push(shot({ projectileKind: 'laser' as unknown as ProjectileKind, t: 0.5 }), shot({ projectileKind: 'arrow', t: 0.5 }));
    expect(() => layer.update(frame())).not.toThrow();
    expect(totalDrawn()).toBe(1);
    expect(projectilePitch(shot({ projectileKind: 'laser' as unknown as ProjectileKind }), 0)).toBe(0);
  });

  it('survives a shot with non-finite coordinates', () => {
    state.effects.push(shot({ projectileKind: 'arrow', x: Number.NaN, t: 0.5 }), shot({ projectileKind: 'arrow', t: 0.5 }));
    expect(() => layer.update(frame())).not.toThrow();
    expect(drawn(meshOf('arrow'))).toBe(1);
  });

  it('invalidate hides everything and resets the counts', () => {
    state.effects.push(shot({ projectileKind: 'stone', t: 0.5 }));
    layer.update(frame());
    expect(totalDrawn()).toBe(1);
    layer.invalidate();
    for (const m of meshes()) {
      expect(m.visible).toBe(false);
      expect(m.count).toBe(0);
    }
  });

  it('dispose frees every geometry and removes the meshes from the parent', () => {
    const ms = meshes();
    expect(ms.length).toBe(ALL_KINDS.length);
    const spies = ms.map((m) => vi.spyOn(m.geometry, 'dispose'));
    layer.dispose();
    for (const s of spies) expect(s).toHaveBeenCalledTimes(1);
    expect(meshes().length).toBe(0);
    expect(root.children.length).toBe(0);
    for (const m of ms) expect(m.parent).toBeNull();
  });

  it('dispose is safe to call twice and update after dispose draws nothing', () => {
    layer.dispose();
    expect(() => layer.dispose()).not.toThrow();
    state.effects.push(shot({ projectileKind: 'arrow', t: 0.5 }));
    expect(() => layer.update(frame())).not.toThrow();
    expect(root.children.length).toBe(0);
  });
});
