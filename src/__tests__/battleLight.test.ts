import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { groundHeightAt } from '../render3d/coords3d.ts';
import { terrainSurfaceHeightAt } from '../render3d/terrainField.ts';
import type { BattleFxFrame } from '../render3d/fx/battleLayers.ts';
import {
  BATTLE_LIGHT_CAPACITY,
  BattleLight,
  CROWD_CAP,
  IMPACT_GLOW_SEC,
  IMPACT_RISE_SEC,
  MIN_FLASH_NIGHT,
  flashIntensity,
  impactFlashIntensity,
  muzzleFlashIntensity,
} from '../render3d/fx/battleLight.ts';
import { LANDING_SEC, shotLifeSec } from '../sim/war/shotTiming.ts';
import { MAP_SIZE, type EffectType, type ProjectileKind, type VisualEffect } from '../types.ts';

let nextId = 1;
function shot(kind: ProjectileKind | undefined, t01: number, over: Partial<VisualEffect> = {}): VisualEffect {
  const maxTimer = over.maxTimer ?? 0.42;
  return {
    id: nextId++,
    type: 'projectile',
    projectileKind: kind,
    x: 100.5,
    y: 100.5,
    x2: 104.5,
    y2: 101.5,
    timer: maxTimer * (1 - t01),
    maxTimer,
    battle: true,
    ...over,
  };
}
/**
 * A shot `sec` seconds AFTER it touched down, with the life the sim gives it (a 0.42 s flight plus its landing time), so
 * its impact is where the sim puts it. A shot in the air is `shot(kind, t01)`.
 */
function landed(kind: ProjectileKind, sec: number, over: Partial<VisualEffect> = {}): VisualEffect {
  const flight = 0.42;
  const maxTimer = shotLifeSec(kind, flight);
  return shot(kind, (flight + sec) / maxTimer, { maxTimer, ...over });
}
/** How far through its life an effect is (0..1), the same number the layer reads. */
function effectAt(fx: VisualEffect): number {
  return 1 - fx.timer / fx.maxTimer;
}
function other(type: EffectType, t01: number, over: Partial<VisualEffect> = {}): VisualEffect {
  const maxTimer = over.maxTimer ?? 0.38;
  return { id: nextId++, type, x: 100.5, y: 100.5, timer: maxTimer * (1 - t01), maxTimer, battle: true, ...over };
}

const KINDS: ProjectileKind[] = ['arrow', 'bolt', 'stone', 'shell', 'spell', 'cannonball'];
/** One effect per thing the combat code can spawn, at a given point in its life. */
function everyEffect(t01: number): VisualEffect[] {
  return [
    ...KINDS.map((k) => shot(k, t01)),
    other('muzzle_smoke', t01, { maxTimer: 1.2 }),
    other('shockwave', t01),
    other('spark', t01),
    shot(undefined, t01), // an arrow (it has a target)
  ];
}
const T_GRID = [0, 0.01, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 0.97, 0.999, 1];

describe('flashIntensity (pure)', () => {
  it('is 0 whenever it is not night, for every kind', () => {
    for (const nf of [0, 0.01, MIN_FLASH_NIGHT - 0.001]) {
      for (const t of T_GRID) {
        for (const fx of everyEffect(t)) {
          expect(flashIntensity(fx, nf, t), `${fx.type}/${fx.projectileKind} nf=${nf} t=${t}`).toBe(0);
        }
      }
    }
  });

  it('flashes at the shooter right after a cannonball shot, and the muzzle part is gone after 0.25 s', () => {
    const fx = shot('cannonball', 0.01, { maxTimer: 0.42 });
    expect(muzzleFlashIntensity(fx, 1, 0.01)).toBeGreaterThan(0.8);
    expect(flashIntensity(fx, 1, 0.01)).toBeGreaterThan(0);
    // 0.25 s of a 0.42 s effect is t01 = 0.595
    expect(muzzleFlashIntensity(fx, 1, 0.5)).toBeGreaterThan(0);
    expect(muzzleFlashIntensity(fx, 1, 0.6)).toBe(0);
    expect(muzzleFlashIntensity(fx, 1, 0.9)).toBe(0);
    // a long effect (the rifle's 1.2 s puff): the flash is still only 0.25 s
    const puff = other('muzzle_smoke', 0, { maxTimer: 1.2 });
    expect(muzzleFlashIntensity(puff, 1, 0.1)).toBeGreaterThan(0); // 0.12 s
    expect(muzzleFlashIntensity(puff, 1, 0.25)).toBe(0); // 0.30 s
    expect(flashIntensity(puff, 1, 0.5)).toBe(0); // and no impact light for a puff
  });

  it('shells, bolts and spells flash at the muzzle too; stones and arrows do not', () => {
    for (const k of ['shell', 'bolt', 'spell', 'cannonball'] as const) {
      expect(muzzleFlashIntensity(shot(k, 0), 1, 0), k).toBeGreaterThan(0);
    }
    for (const k of ['stone', 'arrow'] as const) {
      expect(muzzleFlashIntensity(shot(k, 0), 1, 0), k).toBe(0);
    }
  });

  it('lights the target of a stone, shell or cannonball only once the shot has landed, never early in its flight', () => {
    for (const kind of ['stone', 'shell', 'cannonball'] as const) {
      const inAir = shot(kind, 0, { maxTimer: shotLifeSec(kind, 0.42) });
      const label = `projectile/${kind}`;
      expect(impactFlashIntensity(inAir, 1, 0.2), label).toBe(0);
      expect(impactFlashIntensity(inAir, 1, 0.4), label).toBe(0);
      expect(impactFlashIntensity(landed(kind, 0.01), 1, effectAt(landed(kind, 0.01))), `${label} just landed`).toBeGreaterThan(0);
      expect(impactFlashIntensity(landed(kind, 0.1), 1, effectAt(landed(kind, 0.1))), `${label} 0.1 s on`).toBeGreaterThan(0.25);
    }
    // a shockwave is a blast at its target from its first frames (nothing flies)
    const wave = other('shockwave', 0, { maxTimer: 0.38 });
    expect(impactFlashIntensity(wave, 1, 0)).toBe(0); // the very first frame is the start of the rise
    expect(impactFlashIntensity(wave, 1, 0.1)).toBeGreaterThan(0);
    // stone: nothing at the catapult at all
    const stone = shot('stone', 0, { maxTimer: 0.97 });
    expect(muzzleFlashIntensity(stone, 1, 0.01)).toBe(0);
    expect(flashIntensity(stone, 1, 0.01)).toBe(0);
    expect(flashIntensity(stone, 1, 0.3)).toBe(0);
    expect(flashIntensity(stone, 1, 0.5)).toBeGreaterThan(0);
  });

  it('gives arrows and non-battle effects no light, ever', () => {
    for (const t of T_GRID) {
      expect(flashIntensity(shot('arrow', t), 1, t)).toBe(0);
      expect(flashIntensity(shot(undefined, t), 1, t)).toBe(0); // no kind + a target = arrow
      expect(flashIntensity(shot(undefined, t, { x2: undefined, y2: undefined }), 1, t)).toBe(0); // impact-only, no look
      expect(flashIntensity(other('spark', t), 1, t)).toBe(0);
      expect(flashIntensity(other('lightning', t), 1, t)).toBe(0);
      // a miracle shockwave or a tour bus puff that the combat code did not flag as battle
      expect(flashIntensity(other('shockwave', t, { battle: false }), 1, t)).toBe(0);
      expect(flashIntensity(other('muzzle_smoke', t, { battle: undefined }), 1, t)).toBe(0);
    }
  });

  it('never goes above 1 and never below 0, whatever it is fed', () => {
    for (const nf of [0, 0.05, 0.5, 1, 1.7, 40]) {
      for (const t of [-0.5, ...T_GRID, 1.5]) {
        for (const fx of everyEffect(0.5)) {
          for (const v of [flashIntensity(fx, nf, t), muzzleFlashIntensity(fx, nf, t), impactFlashIntensity(fx, nf, t)]) {
            expect(Number.isFinite(v)).toBe(true);
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(1);
          }
        }
      }
    }
    // the strongest muzzle flash is a little under full white even at full night: it is a flash, not a floodlight
    expect(muzzleFlashIntensity(shot('cannonball', 0), 1, 0)).toBeCloseTo(0.85, 6);
  });

  it('the impact glow is dark in flight, pops up as the shot lands, then only fades, and is gone after IMPACT_GLOW_SEC', () => {
    for (const kind of ['stone', 'shell', 'cannonball'] as const) {
      const label = `projectile/${kind}`;
      const life = shotLifeSec(kind, 0.42);
      const fx = shot(kind, 0, { maxTimer: life });
      const landedAt = 0.42 / life;
      let peak = 0;
      let peakAt = 0;
      let prev = 0;
      for (let i = 0; i <= 400; i++) {
        const t = i / 400;
        const v = impactFlashIntensity(fx, 1, t);
        if (t < landedAt - 1e-9) expect(v, `${label} in flight @${t}`).toBe(0);
        if (v > peak) {
          peak = v;
          peakAt = t;
        }
        // after the peak it never rises again
        if (t > peakAt + 1e-9) expect(v, `${label} @${t}`).toBeLessThanOrEqual(prev + 1e-12);
        prev = v;
      }
      // the peak is within the rise time of touchdown, and it is the spec's strength (not a floodlight)
      expect((peakAt - landedAt) * life, `${label} peak time`).toBeLessThanOrEqual(IMPACT_RISE_SEC + 0.01);
      expect(peak, `${label} peak`).toBeGreaterThan(0.4); // the spec's strength, less a little fade by the time it has risen
      expect(peak, `${label} peak`).toBeLessThan(0.7);
      // gone after the glow time, even though the effect (and its dust) lives on
      const gone = landedAt + (IMPACT_GLOW_SEC + 0.01) / life;
      expect(gone, `${label} the dust outlives the light`).toBeLessThan(1);
      expect(impactFlashIntensity(fx, 1, gone), `${label} after the glow`).toBe(0);
      // and it is already fading while the dust is still thick
      expect(impactFlashIntensity(fx, 1, landedAt + 0.2 / life)).toBeLessThan(peak * 0.5);
    }
  });

  it('a landing rises from 0 over IMPACT_RISE_SEC instead of switching on, even for an effect with a short life', () => {
    const fx = shot('stone', 0, { maxTimer: 0.2 });
    const end = 1 - Math.min(0.65, LANDING_SEC.stone / 0.2); // where the sim's rule puts touchdown
    expect(impactFlashIntensity(fx, 1, end)).toBe(0);
    expect(impactFlashIntensity(fx, 1, end + 0.005 / 0.2)).toBeGreaterThan(0);
    expect(impactFlashIntensity(fx, 1, end + 0.005 / 0.2)).toBeLessThan(impactFlashIntensity(fx, 1, end + IMPACT_RISE_SEC / 0.2));
  });

  it('the muzzle part only ever falls, and both parts scale with how dark it is', () => {
    const fx = shot('shell', 0, { maxTimer: 0.5 });
    let prev = Infinity;
    for (let i = 0; i <= 100; i++) {
      const v = muzzleFlashIntensity(fx, 1, i / 100);
      expect(v).toBeLessThanOrEqual(prev + 1e-12);
      prev = v;
    }
    expect(muzzleFlashIntensity(fx, 0.5, 0.05)).toBeLessThan(muzzleFlashIntensity(fx, 1, 0.05));
    expect(muzzleFlashIntensity(fx, 0.5, 0.05)).toBeGreaterThan(0);
    expect(impactFlashIntensity(fx, 0.5, 0.5)).toBeLessThan(impactFlashIntensity(fx, 1, 0.5));
    expect(impactFlashIntensity(fx, 0.5, 0.5)).toBeGreaterThan(0);
  });

  it('flashIntensity is the larger of the muzzle and the impact part (a short shot has both at once)', () => {
    const fx = shot('cannonball', 0, { maxTimer: 0.34 });
    for (const t of T_GRID) {
      expect(flashIntensity(fx, 1, t)).toBe(Math.max(muzzleFlashIntensity(fx, 1, t), impactFlashIntensity(fx, 1, t)));
    }
    // 0.34 s: the muzzle window ends at t01 0.735 and the landing starts at 0.35, so both are on in between
    expect(muzzleFlashIntensity(fx, 1, 0.5)).toBeGreaterThan(0);
    expect(impactFlashIntensity(fx, 1, 0.5)).toBeGreaterThan(0);
  });
});

describe('BattleLight (layer)', () => {
  let state: WorldState;
  let mesh: TerrainMeshCache;
  const FRAME_BASE = { timeSec: 10, camX: 100, camZ: 100, cullR: 40, farLod: false };

  beforeAll(() => {
    state = new WorldState('living_pantheon', 4242);
    mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
  });

  function frame(nightFactor: number, over: Partial<BattleFxFrame> = {}): BattleFxFrame {
    return { state, mesh, nightFactor, ...FRAME_BASE, ...over };
  }
  function make(): { root: THREE.Group; layer: BattleLight } {
    const root = new THREE.Group();
    const layer = new BattleLight(root, new THREE.Scene());
    return { root, layer };
  }
  function threeFlashes(): VisualEffect[] {
    return [
      shot('cannonball', 0.04, { x: 98.5, y: 98.5, x2: 120.5, y2: 98.5 }), // muzzle pool at the gun
      landed('cannonball', 0.04, { x: 90.5, y: 90.5, x2: 104.5, y2: 106.5 }), // impact pool at the target
      shot('spell', 0.02, { x: 106.5, y: 94.5, x2: 110.5, y2: 94.5 }), // violet muzzle pool
      shot('stone', 0.2, { maxTimer: 0.8 }), // mid flight: nothing
      shot('arrow', 0.5), // never
    ];
  }

  it('draws no pools by day and hides its mesh', () => {
    const { layer } = make();
    state.effects = threeFlashes();
    layer.update(frame(0));
    expect(layer.lastPools).toBe(0);
    expect(layer.mesh.visible).toBe(false);
    expect(layer.mesh.count).toBe(0);
    layer.update(frame(MIN_FLASH_NIGHT - 0.01));
    expect(layer.lastPools).toBe(0);
    expect(layer.mesh.visible).toBe(false);
    layer.dispose();
  });

  it('draws one pool per flash at night: a muzzle near the start of a shot, an impact near its end', () => {
    const { root, layer } = make();
    expect(root.children).toContain(layer.mesh);
    state.effects = threeFlashes();
    layer.update(frame(1));
    expect(layer.lastMuzzlePools).toBe(2); // cannon + spell
    expect(layer.lastImpactPools).toBe(1);
    expect(layer.lastPools).toBe(3);
    expect(layer.mesh.visible).toBe(true);
    expect(layer.mesh.count).toBe(3);
    expect(layer.mesh.frustumCulled).toBe(false);

    // each cannonball alone: 1 pool
    state.effects = [shot('cannonball', 0.02)];
    layer.update(frame(1));
    expect(layer.lastPools).toBe(1);
    expect(layer.lastMuzzlePools).toBe(1);
    expect(layer.lastImpactPools).toBe(0);
    state.effects = [landed('cannonball', 0.03)];
    layer.update(frame(1));
    expect(layer.lastPools).toBe(1);
    expect(layer.lastMuzzlePools).toBe(0);
    expect(layer.lastImpactPools).toBe(1);
    layer.dispose();
  });

  it('puts each pool on the ground under the shooter / the impact, at world x = tile x, z = tile y', () => {
    const { layer } = make();
    const gun = shot('cannonball', 0.02, { x: 98.5, y: 99.25, x2: 120.5, y2: 80.5 });
    state.effects = [gun];
    layer.update(frame(1));
    const m = layer.mesh.instanceMatrix.array;
    expect(m[12]).toBeCloseTo(98.5, 5);
    expect(m[14]).toBeCloseTo(99.25, 5);
    const h = groundHeightAt(mesh, state.tiles, 98.5, 99.25);
    expect(m[13]).toBeGreaterThanOrEqual(h);
    expect(m[13] - h).toBeLessThan(0.1); // a small lift, not a floating glow
    expect(m[15]).toBe(1);

    const hit = landed('shell', 0.03, { x: 98.5, y: 99.25, x2: 120.5, y2: 80.5 });
    state.effects = [hit];
    layer.update(frame(1));
    expect(layer.lastPools).toBe(1);
    expect(m[12]).toBeCloseTo(120.5, 5);
    expect(m[14]).toBeCloseTo(80.5, 5);
    layer.dispose();
  });

  it('sizes pools between 1.2 and 1.8 tiles of radius, with a colour per kind (orange-white, orange, violet)', () => {
    const { layer } = make();
    const glow = (): THREE.BufferAttribute => layer.mesh.geometry.getAttribute('aGlow') as THREE.BufferAttribute;
    const radiusOf = (i: number): number => layer.mesh.instanceMatrix.array[i * 16] / 2; // the quad is 1 wide, so scale = diameter
    const spell = shot('spell', 0.0);
    const cannon = shot('cannonball', 0.0);
    const stone = landed('stone', 0.03);
    const shock = other('shockwave', 0.08);
    const smoke = other('muzzle_smoke', 0, { maxTimer: 1.2 });
    const cases: [VisualEffect, string][] = [
      [spell, 'violet'],
      [cannon, 'orange-white'],
      [stone, 'orange'],
      [shock, 'orange'],
      [smoke, 'orange-white'],
    ];
    for (const [fx, tone] of cases) {
      state.effects = [fx];
      layer.update(frame(1));
      expect(layer.lastPools, tone).toBe(1);
      const r = radiusOf(0);
      expect(r, `${fx.type}/${fx.projectileKind} radius`).toBeGreaterThanOrEqual(1.2 - 1e-6);
      expect(r, `${fx.type}/${fx.projectileKind} radius`).toBeLessThanOrEqual(1.8 + 1e-6);
      const [cr, cg, cb] = [glow().array[0], glow().array[1], glow().array[2]];
      expect(Math.max(cr, cg, cb)).toBeGreaterThan(0.2);
      expect(Math.max(cr, cg, cb)).toBeLessThanOrEqual(1);
      if (tone === 'violet') expect(cb).toBeGreaterThan(cg); // blue > green, red lower than blue
      if (tone === 'violet') expect(cb).toBeGreaterThan(cr);
      if (tone === 'orange') expect(cr).toBeGreaterThan(cb * 1.8);
      if (tone === 'orange-white') {
        expect(cr).toBeGreaterThanOrEqual(cg);
        expect(cg).toBeGreaterThan(cb); // warm...
        expect(cb).toBeGreaterThan(cr * 0.35); // ...but with a lot of white in it
      }
    }
    layer.dispose();
  });

  it('uses fx.color only as a hint: an odd colour string never breaks a pool', () => {
    const { layer } = make();
    for (const color of [undefined, '', 'red', '#zzzzzz', '#fff', '#FB923C', 'rgba(1,2,3,0.5)', '#38bdf8']) {
      state.effects = [shot('cannonball', 0.01, { color })];
      layer.update(frame(1));
      expect(layer.lastPools, String(color)).toBe(1);
      const g = layer.mesh.geometry.getAttribute('aGlow') as THREE.BufferAttribute;
      for (let k = 0; k < 3; k++) expect(Number.isFinite(g.array[k]) && g.array[k] >= 0 && g.array[k] <= 1).toBe(true);
      // a blue hint (sea fort) must not turn a muzzle flash blue
      expect(g.array[0], String(color)).toBeGreaterThan(g.array[2]);
    }
    layer.dispose();
  });

  it('skips when the camera is far out, and culls effects outside the view', () => {
    const { layer } = make();
    state.effects = threeFlashes();
    layer.update(frame(1, { farLod: true }));
    expect(layer.lastPools).toBe(0);
    expect(layer.mesh.visible).toBe(false);
    layer.update(frame(1, { camX: 10, camZ: 10, cullR: 20 }));
    expect(layer.lastPools).toBe(0);
    expect(layer.mesh.visible).toBe(false);
    layer.update(frame(1));
    expect(layer.lastPools).toBe(3);
    layer.dispose();
  });

  it('ignores effects that are not battle effects', () => {
    const { layer } = make();
    state.effects = [other('shockwave', 1, { battle: false }), other('muzzle_smoke', 0, { battle: undefined })];
    layer.update(frame(1));
    expect(layer.lastPools).toBe(0);
    expect(layer.mesh.visible).toBe(false);
    layer.dispose();
  });

  it('with nothing to draw it does not touch the GPU buffers', () => {
    const { layer } = make();
    state.effects = [shot('cannonball', 0.01)];
    layer.update(frame(1));
    expect(layer.lastPools).toBe(1);
    const vM = layer.mesh.instanceMatrix.version;
    const glow = layer.mesh.geometry.getAttribute('aGlow') as THREE.BufferAttribute;
    const vG = glow.version;
    state.effects = [];
    layer.update(frame(1));
    expect(layer.mesh.visible).toBe(false);
    expect(layer.lastPools).toBe(0);
    state.effects = threeFlashes().slice(3); // only things that give no light
    layer.update(frame(1));
    layer.update(frame(0));
    expect(layer.mesh.instanceMatrix.version).toBe(vM);
    expect(glow.version).toBe(vG);
    // and a lit frame does upload
    state.effects = [shot('cannonball', 0.01)];
    layer.update(frame(1));
    expect(layer.mesh.instanceMatrix.version).toBeGreaterThan(vM);
    expect(glow.version).toBeGreaterThan(vG);
    layer.dispose();
  });

  it('uploads only the used part of the buffers', () => {
    const { layer } = make();
    state.effects = threeFlashes();
    layer.update(frame(1));
    const ranges = layer.mesh.instanceMatrix.updateRanges;
    expect(ranges.length).toBe(1);
    expect(ranges[0].start).toBe(0);
    expect(ranges[0].count).toBe(3 * 16);
    layer.dispose();
  });

  it('holds at its capacity with more flashes than that, keeping the brightest', () => {
    const { layer } = make();
    const effects: VisualEffect[] = [];
    // the 20 brightest are the OLDEST (first in the array), so "newest first" alone would drop them
    // (spread out: pools that overlap share a brightness budget, which would dim them)
    // (pools 3.5 apart overlap by a hair, which dims each by about 4%: still the brightest by far)
    for (let i = 0; i < 20; i++) effects.push(shot('shell', 0.01, { x: 66 + i * 3.5, y: 88.5, x2: 66 + i * 3.5, y2: 98.5, maxTimer: 0.4 }));
    for (let i = 0; i < 140; i++) effects.push(shot('shell', 0.45, { x: 60.5 + (i % 40), y: 70.5 + Math.floor(i / 40), x2: 60.5, y2: 60.5, maxTimer: 0.4 }));
    state.effects = effects;
    expect(() => layer.update(frame(1))).not.toThrow();
    expect(layer.lastPools).toBe(BATTLE_LIGHT_CAPACITY);
    expect(layer.mesh.count).toBe(BATTLE_LIGHT_CAPACITY);
    const g = layer.mesh.geometry.getAttribute('aGlow') as THREE.BufferAttribute;
    let bright = 0;
    for (let i = 0; i < layer.lastPools; i++) if (Math.max(g.array[i * 3], g.array[i * 3 + 1], g.array[i * 3 + 2]) > 0.6) bright++;
    expect(bright).toBe(20);
    // the buffers never grow
    expect(layer.mesh.instanceMatrix.array.length).toBe(BATTLE_LIGHT_CAPACITY * 16);
    expect(g.array.length).toBe(BATTLE_LIGHT_CAPACITY * 3);
    layer.dispose();
  });

  /** Brightest channel of each drawn pool: its level, because impact colours peak at 1 in red. */
  function levels(layer: BattleLight): number[] {
    const g = layer.mesh.geometry.getAttribute('aGlow') as THREE.BufferAttribute;
    const out: number[] = [];
    for (let i = 0; i < layer.lastPools; i++) out.push(Math.max(g.array[i * 3], g.array[i * 3 + 1], g.array[i * 3 + 2]));
    return out;
  }

  it('shares one brightness budget between pools that overlap: six shells on one spot are not six times as bright', () => {
    const { layer } = make();
    const one = landed('shell', 0.03, { x2: 104.5, y2: 104.5 });
    state.effects = [one];
    layer.update(frame(1));
    const alone = levels(layer)[0];
    expect(alone).toBeCloseTo(impactFlashIntensity(one, 1, effectAt(one)), 5); // a lone pool is not touched
    expect(alone).toBeLessThanOrEqual(CROWD_CAP);

    state.effects = Array.from({ length: 6 }, () => landed('shell', 0.03, { x2: 104.5, y2: 104.5 }));
    layer.update(frame(1));
    expect(layer.lastPools).toBe(6);
    const total = levels(layer).reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(CROWD_CAP + 1e-6); // the spot is as bright as the cap, not 6 x 0.6
    expect(total).toBeGreaterThan(CROWD_CAP * 0.8); // ...and still bright: shared out, not killed
    for (const lv of levels(layer)) expect(lv).toBeLessThan(alone); // each one gave way a little
    layer.dispose();
  });

  it('does not dim pools that are far apart, however many there are', () => {
    const { layer } = make();
    state.effects = Array.from({ length: 6 }, (_, i) => landed('shell', 0.03, { x2: 62.5 + i * 12, y2: 104.5 }));
    layer.update(frame(1));
    const lv = levels(layer);
    expect(lv).toHaveLength(6);
    const lone = impactFlashIntensity(state.effects[0], 1, effectAt(state.effects[0]));
    for (const v of lv) expect(v).toBeCloseTo(lone, 5);
    layer.dispose();
  });

  it('a siege shell and the shockwave it throws, on the same spot, stay within the budget', () => {
    const { layer } = make();
    const shell = landed('shell', 0.05, { x2: 104.5, y2: 104.5 });
    const wave = other('shockwave', 0.05 / 0.38, { x: 104.5, y: 104.5 });
    state.effects = [shell, wave];
    layer.update(frame(1));
    expect(layer.lastPools).toBe(2);
    expect(levels(layer).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(CROWD_CAP + 1e-6);
    layer.dispose();
  });

  it('survives 600 effects of every kind in one frame', () => {
    const { layer } = make();
    const effects: VisualEffect[] = [];
    for (let i = 0; i < 600; i++) {
      effects.push(everyEffect((i % 37) / 36)[i % 9]);
      effects[i].x = 90 + (i % 20);
      effects[i].y = 90 + ((i * 7) % 20);
    }
    state.effects = effects;
    expect(() => layer.update(frame(0.8))).not.toThrow();
    expect(layer.lastPools).toBeLessThanOrEqual(BATTLE_LIGHT_CAPACITY);
    layer.dispose();
  });

  it('tilts a pool to lie on a slope instead of cutting into the hill', () => {
    const { layer } = make();
    const S = MAP_SIZE + 1;
    const slopeMesh = { isPad: new Uint8Array(MAP_SIZE * MAP_SIZE), vertexH: new Float32Array(S * S), stride: S } as unknown as TerrainMeshCache;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) slopeMesh.vertexH[y * S + x] = 3 + 0.5 * x; // rises 0.5 level per tile towards +x
    for (let y = 95; y < 106; y++) for (let x = 95; x < 106; x++) {
      state.tiles[y][x].terrain = 'grass';
      state.tiles[y][x].elevation = 3;
    }
    state.effects = [shot('cannonball', 0.01, { x: 100.5, y: 100.5 })];
    layer.update(frame(1, { mesh: slopeMesh }));
    expect(layer.lastPools).toBe(1);
    const m = layer.mesh.instanceMatrix.array;
    const diameter = m[10]; // z column is (0, sz * D, D)
    expect(m[0]).toBeCloseTo(diameter, 6);
    const slopeX = m[1] / m[0];
    const expectedSlopeX =
      (terrainSurfaceHeightAt(slopeMesh, state.tiles, 100.5 + 0.75, 100.5) -
        terrainSurfaceHeightAt(slopeMesh, state.tiles, 100.5 - 0.75, 100.5)) /
      1.5;
    expect(slopeX).toBeCloseTo(expectedSlopeX, 4);
    expect(m[2]).toBe(0);
    expect(m[9] / m[10]).toBeCloseTo(0, 6); // flat along z
    const h = terrainSurfaceHeightAt(slopeMesh, state.tiles, 100.5, 100.5);
    expect(m[13]).toBeGreaterThan(h);
    expect(m[13] - h).toBeLessThan(0.1);
    layer.dispose();
  });

  it('invalidate() hides and resets, and the layer works again afterwards', () => {
    const { layer } = make();
    state.effects = threeFlashes();
    layer.update(frame(1));
    expect(layer.lastPools).toBe(3);
    layer.invalidate();
    expect(layer.lastPools).toBe(0);
    expect(layer.mesh.visible).toBe(false);
    expect(layer.mesh.count).toBe(0);
    layer.update(frame(1));
    expect(layer.lastPools).toBe(3);
    layer.dispose();
  });

  it('dispose() removes the mesh and frees the geometry and material, and may be called twice', () => {
    const { root, layer } = make();
    let geoDisposed = 0;
    let matDisposed = 0;
    layer.mesh.geometry.addEventListener('dispose', () => geoDisposed++);
    (layer.mesh.material as THREE.Material).addEventListener('dispose', () => matDisposed++);
    state.effects = threeFlashes();
    layer.update(frame(1));
    layer.dispose();
    expect(root.children).not.toContain(layer.mesh);
    expect(geoDisposed).toBe(1);
    expect(matDisposed).toBe(1);
    expect(() => layer.dispose()).not.toThrow();
    expect(() => layer.invalidate()).not.toThrow();
  });
});
