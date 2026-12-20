import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { groundHeightAt } from '../render3d/coords3d.ts';
import { terrainSurfaceHeightAt } from '../render3d/terrainField.ts';
import { LANDING_SEC, MAX_BATTLE_FX, flightEnd } from '../render3d/fx/battleFxLogic.ts';
import { shotLifeSec } from '../sim/war/shotTiming.ts';
import type { BattleFxFrame } from '../render3d/fx/battleLayers.ts';
import { IMPACT_FX_CFG, IMPACT_FX_KIND, ImpactFx } from '../render3d/fx/impactFx.ts';
import type { VisualEffect } from '../types.ts';

/** Centre of a 17 x 17 hill plateau (see beforeAll): the camera and every effect sit here. */
const CX = 100.5;
const CZ = 100.5;

let world: WorldState;
let mesh: TerrainMeshCache;
let nextId = 1000;

beforeAll(() => {
  world = new WorldState('living_pantheon', 4242);
  // A natural elevation-3 plateau: the rendered surface is relief-lifted well above the linear `groundHeightAt`.
  for (let y = 92; y <= 108; y++) {
    for (let x = 92; x <= 108; x++) {
      const t = world.tiles[y][x];
      t.elevation = 3;
      t.terrain = 'hill';
      t.zone = 'none';
      t.structure = 'none';
    }
  }
  mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
});

beforeEach(() => {
  world.effects.length = 0;
});

function frame(over: Partial<BattleFxFrame> = {}): BattleFxFrame {
  return {
    state: world,
    mesh,
    timeSec: 5,
    nightFactor: 0,
    camX: CX,
    camZ: CZ,
    cullR: 40,
    farLod: false,
    ...over,
  };
}

/** An effect `progress` (0..1) of the way through its life. */
function eff(p: Partial<VisualEffect> & Pick<VisualEffect, 'type'>, progress: number, life = 0.4): VisualEffect {
  return {
    id: nextId++,
    x: CX - 2,
    y: CZ,
    timer: life * (1 - progress),
    maxTimer: life,
    battle: true,
    ...p,
  } as VisualEffect;
}

function stone(progress: number, p: Partial<VisualEffect> = {}): VisualEffect {
  return eff({ type: 'projectile', projectileKind: 'stone', x2: CX + 2, y2: CZ, ...p }, progress);
}

function newLayer(): { layer: ImpactFx; root: THREE.Group } {
  const root = new THREE.Group();
  const layer = new ImpactFx(root, new THREE.Scene());
  return { layer, root };
}

interface Inst {
  batch: 'alpha' | 'add';
  kind: number;
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  alpha: number;
  r: number;
  g: number;
  b: number;
}

function readMesh(mesh3: THREE.Mesh, batch: 'alpha' | 'add'): Inst[] {
  const g = mesh3.geometry as THREE.InstancedBufferGeometry;
  const c = g.getAttribute('aCenter').array as Float32Array;
  const p = g.getAttribute('aParam').array as Float32Array;
  const k = g.getAttribute('aColor').array as Float32Array;
  const out: Inst[] = [];
  for (let i = 0; i < g.instanceCount; i++) {
    out.push({
      batch,
      kind: Math.floor(p[i * 4 + 3]),
      x: c[i * 3],
      y: c[i * 3 + 1],
      z: c[i * 3 + 2],
      sx: p[i * 4],
      sy: p[i * 4 + 1],
      alpha: p[i * 4 + 2],
      r: k[i * 3],
      g: k[i * 3 + 1],
      b: k[i * 3 + 2],
    });
  }
  return out;
}

function readAll(layer: ImpactFx): Inst[] {
  return [...readMesh(layer.alphaMesh, 'alpha'), ...readMesh(layer.addMesh, 'add')];
}

function ofKind(list: Inst[], kind: number): Inst[] {
  return list.filter((i) => i.kind === kind);
}

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

function drawOne(effect: VisualEffect, over: Partial<BattleFxFrame> = {}): { layer: ImpactFx; inst: Inst[] } {
  world.effects.length = 0;
  world.effects.push(effect);
  const { layer } = newLayer();
  layer.update(frame(over));
  return { layer, inst: readAll(layer) };
}

describe('ImpactFx: what a shot leaves where it lands', () => {
  it('a stone in its impact window throws 10 dust and one ground ring', () => {
    for (const kind of ['stone', 'shell', 'cannonball'] as const) {
      const { layer, inst } = drawOne(stone(0.8, { projectileKind: kind }));
      expect(layer.lastDust).toBe(10);
      expect(layer.lastRings).toBe(1);
      expect(layer.lastSparks).toBe(0);
      expect(layer.lastFlashes).toBe(0);
      expect(ofKind(inst, IMPACT_FX_KIND.disc)).toHaveLength(10);
      expect(ofKind(inst, IMPACT_FX_KIND.flatRing)).toHaveLength(1);
      expect(layer.lastParticles).toBe(inst.length);
    }
  });

  it('puts the impact at the target (x2, y2), not at the shooter', () => {
    const { inst } = drawOne(stone(0.8));
    const ring = ofKind(inst, IMPACT_FX_KIND.flatRing)[0];
    expect(ring.x).toBeCloseTo(CX + 2, 5);
    expect(ring.z).toBeCloseTo(CZ, 5);
    for (const d of ofKind(inst, IMPACT_FX_KIND.disc)) {
      expect(Math.hypot(d.x - (CX + 2), d.z - CZ)).toBeLessThan(0.6);
    }
  });

  it('an arrow or bolt makes 2 sparks and nothing else', () => {
    for (const kind of ['arrow', 'bolt'] as const) {
      const { layer, inst } = drawOne(eff({ type: 'projectile', projectileKind: kind, x2: CX + 2, y2: CZ }, 0.8));
      expect(layer.lastSparks).toBe(2);
      expect(layer.lastDust).toBe(0);
      expect(layer.lastRings).toBe(0);
      expect(ofKind(inst, IMPACT_FX_KIND.spark)).toHaveLength(2);
      expect(inst).toHaveLength(2);
    }
  });

  it('a projectile with no kind but a target is an arrow', () => {
    const { layer } = drawOne(eff({ type: 'projectile', x2: CX + 2, y2: CZ }, 0.8));
    expect(layer.lastSparks).toBe(2);
  });

  it('a spell makes an arcane flash and a glow, with no dust, rings or sparks', () => {
    const { layer, inst } = drawOne(eff({ type: 'projectile', projectileKind: 'spell', x2: CX + 2, y2: CZ }, 0.8));
    expect(layer.lastFlashes).toBe(1);
    expect(layer.lastDust).toBe(0);
    expect(layer.lastRings).toBe(0);
    expect(layer.lastSparks).toBe(0);
    expect(inst.length).toBeGreaterThanOrEqual(2);
    // violet-white and additive: blue is the strongest channel
    for (const i of inst) {
      expect(i.batch).toBe('add');
      expect(i.b).toBeGreaterThan(i.g);
    }
  });

  it('draws no impact while the shot is still in the air, and the landing starts the moment it arrives', () => {
    for (const kind of ['stone', 'arrow', 'spell', 'bolt'] as const) {
      const fx = eff({ type: 'projectile', projectileKind: kind, x2: CX + 2, y2: CZ }, 0);
      const end = flightEnd(fx);
      expect(end).toBeLessThan(1); // every shot has a landing after its flight
      for (const p of [0, 0.2, end - 0.01]) {
        const { layer, inst } = drawOne(eff({ type: 'projectile', projectileKind: kind, x2: CX + 2, y2: CZ }, p));
        expect(inst).toHaveLength(0);
        expect(layer.lastParticles).toBe(0);
        expect(layer.alphaMesh.visible).toBe(false);
        expect(layer.addMesh.visible).toBe(false);
      }
    }
    // ... and just after touchdown it is there
    const inside = drawOne(stone(flightEnd(stone(0)) + 0.01));
    expect(inside.layer.lastDust).toBe(10);
  });

  it('a heavy shot keeps its landing on screen for its landing time, not a blink: dust is still up 0.4 s after a stone arrives', () => {
    const flight = 0.42; // what the sim gives a siege shot
    const life = shotLifeSec('stone', flight);
    expect(life).toBeCloseTo(flight + LANDING_SEC.stone, 9);
    const at = (secAfterLanding: number): VisualEffect =>
      eff({ type: 'projectile', projectileKind: 'stone', x2: CX + 2, y2: CZ }, (flight + secAfterLanding) / life, life);
    expect(flightEnd(at(0))).toBeCloseTo(flight / life, 9); // the effect really lands where the sim says
    const early = drawOne(at(0.02));
    const late = drawOne(at(0.4));
    expect(early.layer.lastDust).toBe(10);
    expect(late.layer.lastDust).toBe(10);
    // the late puffs are fainter and the ring is wider than just after landing: the landing is playing out, not frozen
    const ringEarly = ofKind(early.inst, IMPACT_FX_KIND.flatRing)[0];
    const ringLate = ofKind(late.inst, IMPACT_FX_KIND.flatRing)[0];
    expect(ringLate.sx).toBeGreaterThan(ringEarly.sx);
    expect(ringLate.alpha).toBeLessThan(ringEarly.alpha);
    // an arrow's landing is brief: gone well before that
    const arrowLife = shotLifeSec('arrow', 0.26);
    const arrow = drawOne(eff({ type: 'projectile', projectileKind: 'arrow', x2: CX + 2, y2: CZ }, 0.9, arrowLife));
    expect(arrow.layer.lastSparks).toBe(2);
    expect(LANDING_SEC.arrow).toBeLessThan(LANDING_SEC.stone / 3);
  });

  it('a shockwave that is still waiting for its shell (timer above maxTimer) draws nothing until it starts', () => {
    const waiting = eff({ type: 'shockwave', x: CX, y: CZ, color: '#fb923c' }, 0, 0.38);
    waiting.timer = 0.38 + 0.42; // spawned together with the shell: it begins when the shell lands
    expect(drawOne(waiting).inst).toHaveLength(0);
    const begun = eff({ type: 'shockwave', x: CX, y: CZ, color: '#fb923c' }, 0.1, 0.38);
    expect(drawOne(begun).layer.lastRings).toBe(1);
  });

  it('a melee hit (battle spark with no label) throws 3 sparks over its WHOLE life, tinted by fx.color', () => {
    for (const p of [0.02, 0.3, 0.6, 0.9]) {
      const { layer, inst } = drawOne(eff({ type: 'spark', x: CX, y: CZ, color: '#ef4444' }, p, 0.45));
      expect(layer.lastSparks).toBe(3);
      expect(ofKind(inst, IMPACT_FX_KIND.spark)).toHaveLength(3);
      for (const s of inst) {
        expect(Math.hypot(s.x - CX, s.z - CZ)).toBeLessThan(0.5);
        expect(s.r).toBeGreaterThan(s.b); // red stays red
      }
    }
  });

  it('a labelled spark (floating text) and a spark the combat code did not flag draw nothing', () => {
    expect(drawOne(eff({ type: 'spark', x: CX, y: CZ, label: '+15' }, 0.3, 0.9)).inst).toHaveLength(0);
    expect(drawOne(eff({ type: 'spark', x: CX, y: CZ, battle: false }, 0.3, 0.9)).inst).toHaveLength(0);
  });
});

describe('ImpactFx: ground-level effects', () => {
  it("a shockwave ring's radius grows with progress while its alpha fades out", () => {
    const radii: number[] = [];
    const alphas: number[] = [];
    for (let p = 0.05; p < 0.96; p += 0.1) {
      const { inst } = drawOne(eff({ type: 'shockwave', x: CX, y: CZ, color: '#f97316' }, p));
      const rings = ofKind(inst, IMPACT_FX_KIND.flatRing);
      expect(rings).toHaveLength(1);
      expect(rings[0].x).toBeCloseTo(CX, 5);
      expect(rings[0].z).toBeCloseTo(CZ, 5);
      radii.push(rings[0].sx);
      alphas.push(rings[0].alpha);
    }
    for (let i = 1; i < radii.length; i++) {
      expect(radii[i]).toBeGreaterThan(radii[i - 1]);
      expect(alphas[i]).toBeLessThanOrEqual(alphas[i - 1]);
    }
    expect(alphas[alphas.length - 1]).toBeLessThan(alphas[0] * 0.4);
  });

  it('a shockwave uses fx.color (orange stays orange) and falls back to gold', () => {
    const orange = ofKind(drawOne(eff({ type: 'shockwave', x: CX, y: CZ, color: '#f97316' }, 0.3)).inst, IMPACT_FX_KIND.flatRing)[0];
    expect(orange.r).toBeGreaterThan(orange.g);
    expect(orange.g).toBeGreaterThan(orange.b);
    const gold = ofKind(drawOne(eff({ type: 'shockwave', x: CX, y: CZ }, 0.3)).inst, IMPACT_FX_KIND.flatRing)[0];
    expect(gold.r).toBeGreaterThan(gold.b * 3);
    expect(gold.g).toBeGreaterThan(gold.b * 3);
  });

  it('the ring of a stone impact also grows monotonically through the window', () => {
    const radii: number[] = [];
    for (const p of [0.66, 0.72, 0.8, 0.88, 0.96]) {
      const ring = ofKind(drawOne(stone(p)).inst, IMPACT_FX_KIND.flatRing)[0];
      radii.push(ring.sx);
    }
    for (let i = 1; i < radii.length; i++) expect(radii[i]).toBeGreaterThan(radii[i - 1]);
  });

  it('a banner pulse is a glow column in fx.color that rises', () => {
    const early = drawOne(eff({ type: 'banner_pulse', x: CX, y: CZ, color: '#38bdf8' }, 0.15, 1.2)).inst;
    const later = drawOne(eff({ type: 'banner_pulse', x: CX, y: CZ, color: '#38bdf8' }, 0.55, 1.2)).inst;
    const colA = ofKind(early, IMPACT_FX_KIND.ray);
    const colB = ofKind(later, IMPACT_FX_KIND.ray);
    expect(colA).toHaveLength(1);
    expect(colB).toHaveLength(1);
    expect(colB[0].sy).toBeGreaterThan(colA[0].sy); // taller = risen
    expect(colA[0].b).toBeGreaterThan(colA[0].r); // sky blue
    expect(colA[0].x).toBeCloseTo(CX, 5);
  });

  it('a fire cone is a chain of flames from the source to the target, wider toward the target', () => {
    const { inst, layer } = drawOne(eff({ type: 'fire_breath', x: CX - 3, y: CZ, x2: CX + 3, y2: CZ, color: '#f97316' }, 0.45, 0.45));
    const flames = ofKind(inst, IMPACT_FX_KIND.flame);
    expect(flames.length).toBeGreaterThanOrEqual(12);
    expect(layer.lastFlames).toBe(flames.length);
    for (const f of flames) {
      expect(f.batch).toBe('add');
      expect(f.x).toBeGreaterThanOrEqual(CX - 3.5);
      expect(f.x).toBeLessThanOrEqual(CX + 3.5);
    }
    const byDist = [...flames].sort((a, b) => a.x - b.x);
    const half = Math.floor(byDist.length / 2);
    const nearSize = mean(byDist.slice(0, half).map((f) => f.sx));
    const farSize = mean(byDist.slice(half).map((f) => f.sx));
    expect(farSize).toBeGreaterThan(nearSize * 1.3);
  });

  it('steam is grey-white puffs that rise and grow', () => {
    const at = (p: number): Inst[] => drawOne(eff({ type: 'steam', x: CX, y: CZ }, p, 0.8)).inst;
    const a = at(0.3);
    const b = at(0.75);
    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBeGreaterThan(0);
    expect(mean(b.map((i) => i.y))).toBeGreaterThan(mean(a.map((i) => i.y)));
    expect(mean(b.map((i) => i.sx))).toBeGreaterThan(mean(a.map((i) => i.sx)));
    for (const i of a) {
      expect(i.batch).toBe('alpha');
      expect(Math.abs(i.r - i.b)).toBeLessThan(0.2); // grey, not coloured
      expect(i.r).toBeGreaterThan(0.6); // and pale
    }
  });

  it('muzzle smoke is a white puff that rises and grows for its whole 1.2 s life', () => {
    const at = (p: number): Inst[] => drawOne(eff({ type: 'muzzle_smoke', x: CX, y: CZ, color: '#e0f2fe' }, p, 1.2)).inst;
    const samples = [0.03, 0.2, 0.5, 0.8, 0.9].map(at);
    for (const s of samples) expect(s.length).toBeGreaterThan(0);
    const heights = samples.map((s) => mean(s.map((i) => i.y)));
    const sizes = samples.map((s) => Math.max(...s.map((i) => i.sx)));
    for (let i = 1; i < samples.length; i++) {
      expect(heights[i]).toBeGreaterThan(heights[i - 1]);
      expect(sizes[i]).toBeGreaterThan(sizes[i - 1]);
    }
    for (const i of samples[1]) expect(i.r).toBeGreaterThan(0.7);
  });

  it('dims the normal-blended smoke and dust at night so they do not glow', () => {
    const day = drawOne(eff({ type: 'muzzle_smoke', x: CX, y: CZ }, 0.3, 1.2), { nightFactor: 0 }).inst;
    const night = drawOne(eff({ type: 'muzzle_smoke', x: CX, y: CZ }, 0.3, 1.2), { nightFactor: 1 }).inst;
    expect(mean(night.map((i) => i.r))).toBeLessThan(mean(day.map((i) => i.r)) * 0.7);
  });
});

describe('ImpactFx: placement', () => {
  it('sits on the rendered (relief-lifted) hill surface, not the linear ground height', () => {
    const linear = groundHeightAt(mesh, world.tiles, CX + 2, CZ);
    const surface = terrainSurfaceHeightAt(mesh, world.tiles, CX + 2, CZ);
    // the premise: on this plateau the two differ a lot (that is what burying an impact would look like)
    expect(surface).toBeGreaterThan(linear + 0.2);
    const { inst } = drawOne(stone(0.8));
    const ring = ofKind(inst, IMPACT_FX_KIND.flatRing)[0];
    expect(ring.y).toBeGreaterThan(surface);
    expect(ring.y).toBeLessThan(surface + 0.1);
    for (const d of ofKind(inst, IMPACT_FX_KIND.disc)) expect(d.y).toBeGreaterThan(surface - 0.001);
  });

  it('is deterministic: the same state writes the same instance data, from a fresh layer or the same one', () => {
    world.effects.length = 0;
    world.effects.push(
      stone(0.8),
      eff({ type: 'projectile', projectileKind: 'arrow', x2: CX + 1, y2: CZ + 1 }, 0.9),
      eff({ type: 'projectile', projectileKind: 'spell', x2: CX - 1, y2: CZ + 1 }, 0.7),
      eff({ type: 'shockwave', x: CX, y: CZ + 2, color: '#fb923c' }, 0.4),
      eff({ type: 'banner_pulse', x: CX + 3, y: CZ, color: '#fde047' }, 0.4, 1.2),
      eff({ type: 'fire_breath', x: CX - 3, y: CZ - 2, x2: CX + 2, y2: CZ - 2 }, 0.5, 0.45),
      eff({ type: 'steam', x: CX, y: CZ - 3 }, 0.5, 0.8),
      eff({ type: 'muzzle_smoke', x: CX - 2, y: CZ + 3 }, 0.5, 1.2),
      eff({ type: 'spark', x: CX + 2, y: CZ - 3, color: '#fde047' }, 0.5, 0.45)
    );
    // three.js itself calls Math.random for object uuids when a layer is built, so only watch the updates
    const a = newLayer().layer;
    const b = newLayer().layer;
    const random = vi.spyOn(Math, 'random');
    a.update(frame());
    const first = readAll(a);
    expect(first.length).toBeGreaterThan(40);
    b.update(frame({ timeSec: 77 }));
    expect(readAll(b)).toEqual(first);
    a.update(frame({ timeSec: 123.4 }));
    expect(readAll(a)).toEqual(first);
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
  });

  it('gives different effects different dust (the hash depends on the effect id)', () => {
    const a = ofKind(drawOne(stone(0.8)).inst, IMPACT_FX_KIND.disc).map((d) => d.x.toFixed(4));
    const b = ofKind(drawOne(stone(0.8)).inst, IMPACT_FX_KIND.disc).map((d) => d.x.toFixed(4));
    expect(a).not.toEqual(b);
  });
});

describe('ImpactFx: budget, culling and teardown', () => {
  it('draws nothing and keeps both meshes hidden when there are no effects', () => {
    const { layer, root } = newLayer();
    expect(root.children).toHaveLength(2);
    layer.update(frame());
    expect(layer.lastParticles).toBe(0);
    expect(layer.lastEffects).toBe(0);
    expect(layer.alphaMesh.visible).toBe(false);
    expect(layer.addMesh.visible).toBe(false);
    // draw something, then clear the list: the meshes hide again
    world.effects.push(stone(0.8));
    layer.update(frame());
    expect(layer.alphaMesh.visible).toBe(true);
    world.effects.length = 0;
    layer.update(frame());
    expect(layer.alphaMesh.visible).toBe(false);
    expect(layer.lastParticles).toBe(0);
  });

  it('does not touch the instance buffers when there is nothing to draw', () => {
    const { layer } = newLayer();
    const attr = layer.alphaMesh.geometry.getAttribute('aCenter') as THREE.InstancedBufferAttribute;
    const before = attr.version;
    layer.update(frame());
    world.effects.push(eff({ type: 'steam', x: CX, y: CZ, battle: false }, 0.5, 0.8));
    layer.update(frame());
    expect(attr.version).toBe(before);
  });

  it('ignores labelled effects and effects the combat code did not flag', () => {
    world.effects.push(
      eff({ type: 'shockwave', x: CX, y: CZ, label: 'SIEGE!' }, 0.4),
      eff({ type: 'banner_pulse', x: CX, y: CZ, label: 'X' }, 0.4, 1.2),
      eff({ type: 'projectile', projectileKind: 'stone', x2: CX + 1, y2: CZ, label: 'x' }, 0.8),
      eff({ type: 'shockwave', x: CX, y: CZ, battle: false }, 0.4),
      eff({ type: 'steam', x: CX, y: CZ, battle: false }, 0.4, 0.8),
      eff({ type: 'muzzle_smoke', x: CX, y: CZ, battle: undefined }, 0.4, 1.2),
      eff({ type: 'lightning', x: CX, y: CZ, x2: CX + 1, y2: CZ }, 0.4)
    );
    const { layer } = newLayer();
    layer.update(frame());
    expect(layer.lastParticles).toBe(0);
    expect(layer.alphaMesh.visible).toBe(false);
    expect(layer.addMesh.visible).toBe(false);
  });

  it('skips effects beyond the cull radius', () => {
    world.effects.push(stone(0.8, { x: 10, y: 10, x2: 12, y2: 10 }));
    const { layer } = newLayer();
    layer.update(frame());
    expect(layer.lastParticles).toBe(0);
  });

  it('survives 400 effects: never past buffer capacity, live count bounded, never throws', () => {
    const kinds = ['stone', 'shell', 'cannonball'] as const;
    for (let i = 0; i < 400; i++) world.effects.push(stone(0.8, { projectileKind: kinds[i % 3], x2: CX + (i % 7) - 3, y2: CZ + (i % 5) - 2 }));
    const { layer } = newLayer();
    expect(() => layer.update(frame())).not.toThrow();
    expect(layer.lastEffects).toBeLessThanOrEqual(MAX_BATTLE_FX);
    expect(layer.lastAlpha).toBeLessThanOrEqual(IMPACT_FX_CFG.alphaCap);
    expect(layer.lastAdd).toBeLessThanOrEqual(IMPACT_FX_CFG.addCap);
    // 160 live * 11 instances is more than the cap, so the cap was really reached (and effects are kept whole)
    expect(layer.lastAlpha).toBeGreaterThan(IMPACT_FX_CFG.alphaCap - 11);
    expect(layer.lastAlpha % 11).toBe(0); // whole impacts only: 10 dust + 1 ring each, never half of one
    const geo = layer.alphaMesh.geometry as THREE.InstancedBufferGeometry;
    expect(geo.instanceCount).toBe(layer.lastAlpha);
    expect(geo.getAttribute('aCenter').array.length).toBe(IMPACT_FX_CFG.alphaCap * 3);

    // and the additive batch: 400 dragons' breath
    world.effects.length = 0;
    for (let i = 0; i < 400; i++) world.effects.push(eff({ type: 'fire_breath', x: CX - 3, y: CZ, x2: CX + 3, y2: CZ + (i % 5) }, 0.5, 0.45));
    expect(() => layer.update(frame())).not.toThrow();
    expect(layer.lastAdd).toBeLessThanOrEqual(IMPACT_FX_CFG.addCap);
    expect(layer.lastAdd).toBeGreaterThan(IMPACT_FX_CFG.addCap - 30);
    expect(layer.lastAdd % 24).toBe(0); // whole cones only: 12 flames * (tongue + core)
    expect(layer.lastEffects).toBeLessThanOrEqual(MAX_BATTLE_FX);
  });

  it('survives a mixed storm of every effect type, with stray values', () => {
    const types = ['shockwave', 'banner_pulse', 'fire_breath', 'steam', 'muzzle_smoke', 'spark', 'projectile'] as const;
    for (let i = 0; i < 400; i++) {
      world.effects.push(
        eff({ type: types[i % types.length], projectileKind: i % 2 ? 'spell' : 'cannonball', x: CX + (i % 9) - 4, y: CZ + (i % 11) - 5, x2: CX + 1, y2: CZ - 1 }, (i % 20) / 20 + 0.01, 0.1 + (i % 13) / 10)
      );
    }
    world.effects.push(eff({ type: 'shockwave', x: Number.NaN, y: CZ }, 0.4));
    world.effects.push({ ...eff({ type: 'steam', x: CX, y: CZ }, 0.4), maxTimer: 0, timer: 0 });
    const { layer } = newLayer();
    expect(() => layer.update(frame())).not.toThrow();
    expect(layer.lastAlpha).toBeLessThanOrEqual(IMPACT_FX_CFG.alphaCap);
    expect(layer.lastAdd).toBeLessThanOrEqual(IMPACT_FX_CFG.addCap);
    for (const i of readAll(layer)) {
      expect(Number.isFinite(i.x + i.y + i.z + i.sx + i.sy + i.alpha)).toBe(true);
    }
  });

  it('draws nothing when the camera is far out (farLod), and hides what it drew before', () => {
    world.effects.push(stone(0.8), eff({ type: 'shockwave', x: CX, y: CZ }, 0.3));
    const { layer } = newLayer();
    layer.update(frame());
    expect(layer.lastParticles).toBeGreaterThan(0);
    layer.update(frame({ farLod: true }));
    expect(layer.lastParticles).toBe(0);
    expect(layer.lastEffects).toBe(0);
    expect(layer.alphaMesh.visible).toBe(false);
    expect(layer.addMesh.visible).toBe(false);
    layer.update(frame());
    expect(layer.lastParticles).toBeGreaterThan(0);
  });

  it('invalidate() hides everything; dispose() frees the GPU objects and removes the meshes', () => {
    world.effects.push(stone(0.8));
    const { layer, root } = newLayer();
    layer.update(frame());
    expect(layer.alphaMesh.visible).toBe(true);
    layer.invalidate();
    expect(layer.alphaMesh.visible).toBe(false);
    expect(layer.addMesh.visible).toBe(false);

    const disposed: string[] = [];
    for (const m of [layer.alphaMesh, layer.addMesh]) {
      m.geometry.addEventListener('dispose', () => disposed.push('geometry'));
      (m.material as THREE.Material).addEventListener('dispose', () => disposed.push('material'));
    }
    layer.dispose();
    expect(disposed.filter((d) => d === 'geometry')).toHaveLength(2);
    expect(disposed.filter((d) => d === 'material')).toHaveLength(2);
    expect(root.children).toHaveLength(0);
  });
});
