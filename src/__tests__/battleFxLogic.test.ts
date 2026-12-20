import { describe, expect, it } from 'vitest';
import type { VisualEffect } from '../types.ts';
import { BLDG_LOD_ZOOM } from '../render3d/renderer3d.ts';
import {
  ARC_APEX,
  BATTLE_FX_3D_MIN_ZOOM,
  MAX_BATTLE_FX,
  drawnBy3D,
  effectProgress,
  flightEnd,
  impactPoint,
  impactSpec,
  isBattleFx,
  pendingHitHp,
  projectileKindOf,
  projectilePoint,
  selectLiveFx,
  shownHp,
  stillDying,
} from '../render3d/fx/battleFxLogic.ts';

let nextId = 1;
function fx(p: Partial<VisualEffect> = {}): VisualEffect {
  return { id: nextId++, type: 'projectile', x: 0, y: 0, x2: 10, y2: 0, timer: 0.3, maxTimer: 0.3, ...p };
}

describe('projectilePoint', () => {
  it('starts at the shooter and lands on the target at height 0', () => {
    const s = fx({ x: 2, y: 3, x2: 8, y2: 11, projectileKind: 'stone' });
    const a = projectilePoint(s, 0);
    expect([a.x, a.y, a.h]).toEqual([2, 3, 0]);
    const b = projectilePoint(s, 1);
    expect([b.x, b.y, b.h]).toEqual([8, 11, 0]);
  });

  it('peaks at ARC_APEX * length halfway for a stone', () => {
    const s = fx({ x: 0, y: 0, x2: 6, y2: 8, projectileKind: 'stone' }); // length 10
    const mid = projectilePoint(s, 0.5);
    expect(mid.h).toBeCloseTo(ARC_APEX.stone * 10, 6);
    expect(mid.x).toBeCloseTo(3, 6);
    expect(mid.y).toBeCloseTo(4, 6);
  });

  it('keeps a bolt flat and gives each kind its own apex', () => {
    const bolt = fx({ projectileKind: 'bolt' });
    for (const t of [0, 0.25, 0.5, 0.9, 1]) expect(projectilePoint(bolt, t).h).toBe(0);
    expect(projectilePoint(fx({ projectileKind: 'arrow' }), 0.5).h).toBeCloseTo(ARC_APEX.arrow * 10, 6);
    expect(projectilePoint(fx({ projectileKind: 'cannonball' }), 0.5).h).toBeCloseTo(ARC_APEX.cannonball * 10, 6);
  });

  it('clamps t and reuses the out object when given one', () => {
    const out = { x: 0, y: 0, h: 0 };
    const r = projectilePoint(fx({ projectileKind: 'arrow' }), 5, out);
    expect(r).toBe(out);
    expect(out.x).toBe(10);
  });
});

describe('projectileKindOf', () => {
  it('treats a targeted projectile with no kind as an arrow, and an untargeted one as impact-only', () => {
    expect(projectileKindOf(fx())).toBe('arrow');
    expect(projectileKindOf(fx({ x2: undefined, y2: undefined }))).toBeNull();
    expect(projectileKindOf(fx({ type: 'spark' }))).toBeNull();
    expect(projectileKindOf(fx({ projectileKind: 'spell' }))).toBe('spell');
  });
});

describe('selectLiveFx', () => {
  it('keeps the newest MAX_BATTLE_FX of 400 effects, newest first', () => {
    const list: VisualEffect[] = [];
    for (let i = 0; i < 400; i++) list.push(fx({ x: 1, y: 1, x2: 2, y2: 2 }));
    const live = selectLiveFx(list, 0, 0, 50);
    expect(live).toHaveLength(MAX_BATTLE_FX);
    expect(live[0]).toBe(list[399]);
    expect(live[MAX_BATTLE_FX - 1]).toBe(list[400 - MAX_BATTLE_FX]);
  });

  it('allocates no new arrays when called many times (one scratch array is reused)', () => {
    const list = [fx({ x: 1, y: 1 }), fx({ x: 2, y: 2 })];
    const first = selectLiveFx(list, 0, 0, 50);
    for (let i = 0; i < 1000; i++) expect(selectLiveFx(list, 0, 0, 50)).toBe(first);
    expect(first).toHaveLength(2);
  });

  it('drops effects beyond the cull radius, but keeps a shot when either end is in range', () => {
    const far = fx({ x: 500, y: 500, x2: 501, y2: 500 });
    const endNear = fx({ x: 500, y: 500, x2: 3, y2: 3 });
    const near = fx({ x: 4, y: 4 });
    const live = selectLiveFx([far, endNear, near], 0, 0, 20);
    expect(live).toContain(near);
    expect(live).toContain(endNear);
    expect(live).not.toContain(far);
  });

  it('ignores effects that are not battle effects, and takes flagged ones', () => {
    const tourSpark = fx({ type: 'spark', x: 1, y: 1, x2: undefined, y2: undefined });
    const battleSpark = fx({ type: 'spark', battle: true, x: 1, y: 1, x2: undefined, y2: undefined });
    expect(isBattleFx(tourSpark)).toBe(false);
    const live = selectLiveFx([tourSpark, battleSpark], 0, 0, 20);
    expect(live).toEqual([battleSpark]);
  });
});

describe('impactSpec', () => {
  it('gives siege shots dust and a ring, arrows two sparks, spells an arcane flash', () => {
    for (const k of ['stone', 'shell', 'cannonball'] as const) {
      expect(impactSpec(fx({ projectileKind: k }))).toEqual({ dust: 10, sparks: 0, ring: true, flash: 'none' });
    }
    expect(impactSpec(fx({ projectileKind: 'arrow' }))).toEqual({ dust: 0, sparks: 2, ring: false, flash: 'none' });
    expect(impactSpec(fx({ projectileKind: 'spell' })).flash).toBe('arcane');
  });

  it('gives a shockwave a ring, muzzle smoke a muzzle flash and everything else nothing', () => {
    expect(impactSpec(fx({ type: 'shockwave', battle: true })).ring).toBe(true);
    expect(impactSpec(fx({ type: 'muzzle_smoke', battle: true })).flash).toBe('muzzle');
    expect(impactSpec(fx({ type: 'steam', battle: true }))).toEqual({ dust: 0, sparks: 0, ring: false, flash: 'none' });
    expect(impactSpec(fx({ type: 'spark', battle: true, x2: undefined, y2: undefined })).sparks).toBe(3);
    expect(impactSpec(fx({ type: 'spark', battle: true, label: '+3', x2: undefined, y2: undefined })).sparks).toBe(0);
  });
});

describe('effectProgress and impactPoint', () => {
  it('runs 0 to 1 over an effect life and never leaves that range', () => {
    expect(effectProgress({ timer: 0.3, maxTimer: 0.3 })).toBe(0);
    expect(effectProgress({ timer: 0.15, maxTimer: 0.3 })).toBeCloseTo(0.5, 6);
    expect(effectProgress({ timer: -1, maxTimer: 0.3 })).toBe(1);
    expect(effectProgress({ timer: 1, maxTimer: 0 })).toBe(1);
  });

  it('lands on the target, or on the effect itself when it has none', () => {
    expect(impactPoint(fx({ x: 1, y: 2, x2: 5, y2: 6 }))).toEqual({ x: 5, y: 6 });
    expect(impactPoint(fx({ x: 1, y: 2, x2: undefined, y2: undefined }))).toEqual({ x: 1, y: 2 });
  });
});

describe('drawnBy3D (the hand-off from the 2D overlay to the 3D layers)', () => {
  it('uses the same zoom split as the 3D far-LOD switch', () => {
    expect(BATTLE_FX_3D_MIN_ZOOM).toBe(BLDG_LOD_ZOOM);
  });

  it('is true for every projectile and every battle-flagged effect while zoomed in', () => {
    expect(drawnBy3D(fx({ type: 'projectile' }), 1)).toBe(true);
    expect(drawnBy3D(fx({ type: 'spark', battle: true }), 1)).toBe(true);
    expect(drawnBy3D(fx({ type: 'shockwave', battle: true }), BATTLE_FX_3D_MIN_ZOOM)).toBe(true);
  });

  it('is false for effects that are not combat, so the 2D overlay still draws them', () => {
    expect(drawnBy3D(fx({ type: 'faith_mote' }), 1)).toBe(false);
    expect(drawnBy3D(fx({ type: 'spark', label: 'SLAYN!' }), 1)).toBe(false);
    expect(drawnBy3D(fx({ type: 'fireworks' }), 1)).toBe(false);
  });

  it('is false when zoomed out, because the 3D layers draw nothing there', () => {
    expect(drawnBy3D(fx({ type: 'projectile' }), BATTLE_FX_3D_MIN_ZOOM - 0.01)).toBe(false);
    expect(drawnBy3D(fx({ type: 'spark', battle: true }), 0.4)).toBe(false);
  });
});

describe('pendingHitHp: the health a shot in the air has not taken yet', () => {
  /** A shot 0..1 of the way through its FLIGHT (not its life) carrying a hit of `hp` for unit `unitId`. */
  function shotAt(share: number, hit?: { unitId: number; hp: number }, p: Partial<VisualEffect> = {}): VisualEffect {
    const base = fx({ projectileKind: 'arrow', timer: 0.4, maxTimer: 0.4, hit, ...p });
    const life = share * flightEnd(base);
    return { ...base, timer: base.maxTimer * (1 - life) };
  }

  it('is empty when nothing carries a hit (the common case costs no allocation)', () => {
    expect(pendingHitHp([]).size).toBe(0);
    expect(pendingHitHp([fx(), fx({ type: 'spark' })]).size).toBe(0);
    expect(pendingHitHp([fx()])).toBe(pendingHitHp([]));
  });

  it('holds back a hit while its shot is in the air', () => {
    const held = pendingHitHp([shotAt(0, { unitId: 7, hp: 12 }), shotAt(0.5, { unitId: 8, hp: 5 }), shotAt(0.99, { unitId: 9, hp: 3 })]);
    expect(held.get(7)).toBe(12);
    expect(held.get(8)).toBe(5);
    expect(held.get(9)).toBe(3);
  });

  it('lets go the moment the shot touches down, and never holds it through the landing', () => {
    expect(pendingHitHp([shotAt(1, { unitId: 7, hp: 12 })]).get(7)).toBeUndefined();
    const s = fx({ projectileKind: 'shell', timer: 0.97, maxTimer: 0.97, hit: { unitId: 7, hp: 12 } }); // 0.42 flight + 0.55 landing
    const touchdown = flightEnd(s);
    const justBefore = { ...s, timer: s.maxTimer * (1 - (touchdown - 0.01)) };
    const justAfter = { ...s, timer: s.maxTimer * (1 - (touchdown + 0.01)) };
    expect(pendingHitHp([justBefore]).get(7)).toBe(12);
    expect(pendingHitHp([justAfter]).get(7)).toBeUndefined();
  });

  it('adds up several shots at one unit and keeps different units apart', () => {
    const held = pendingHitHp([
      shotAt(0.2, { unitId: 7, hp: 12 }),
      shotAt(0.6, { unitId: 7, hp: 9 }),
      shotAt(0.3, { unitId: 8, hp: 4 }),
    ]);
    expect(held.get(7)).toBe(21);
    expect(held.get(8)).toBe(4);
  });

  it('ignores a hit with no hit points and anything that is not a flying shot', () => {
    expect(pendingHitHp([shotAt(0.5, { unitId: 7, hp: 0 })]).size).toBe(0);
    expect(pendingHitHp([fx({ type: 'spark', hit: { unitId: 7, hp: 9 } })]).size).toBe(0);
  });

  it('still holds a shot that has not begun yet (its timer is above its max)', () => {
    const waiting = fx({ projectileKind: 'arrow', timer: 0.5, maxTimer: 0.4, hit: { unitId: 7, hp: 6 } });
    expect(pendingHitHp([waiting]).get(7)).toBe(6);
  });
});

describe('shownHp', () => {
  it('is the unit\'s hit points plus what its shots in the air have not taken yet', () => {
    expect(shownHp(70, 100, 20)).toBe(90);
    expect(shownHp(70, 100, undefined)).toBe(70);
    expect(shownHp(70, 100, 0)).toBe(70);
  });

  it('never shows more than the unit can have', () => {
    expect(shownHp(95, 100, 40)).toBe(100);
  });
});

describe('stillDying: a unit the sim has killed but whose shot has not landed', () => {
  const held = (id: number, hp: number): ReadonlyMap<number, number> => new Map([[id, hp]]);

  it('is true while a shot that hit the unit is still in the air', () => {
    // 20 hit points left, a 25 point arrow in flight: the sim says -5, the player should still see a unit with 20
    expect(stillDying({ id: 7, hp: -5, maxHp: 100 }, held(7, 25))).toBe(true);
  });

  it('is false once nothing is in the air at that unit', () => {
    expect(stillDying({ id: 7, hp: -5, maxHp: 100 }, new Map())).toBe(false);
    expect(stillDying({ id: 7, hp: -5, maxHp: 100 }, held(8, 25))).toBe(false); // an arrow at another unit
  });

  it('is false when something that already landed (a sword blow) killed it, whatever is still flying', () => {
    // 20 hit points, a 10 point arrow in the air, then a 60 point sword blow: the arrow alone would not have killed it
    expect(stillDying({ id: 7, hp: -50, maxHp: 100 }, held(7, 10))).toBe(false);
  });

  it('is false for a unit that is simply alive', () => {
    expect(stillDying({ id: 7, hp: 40, maxHp: 100 }, held(7, 10))).toBe(false);
  });
});
