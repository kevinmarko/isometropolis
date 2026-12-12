import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import {
  KineticInfra3D,
  LIVING_WORLD_RESCAN,
  RescanGate,
  shouldRescan,
  smallDetailRadius,
  type RescanDecisionInput,
  type RescanFrameBudget,
} from '../render3d/dynamic/kineticInfra.ts';
import { LandmarksAnim3D } from '../render3d/dynamic/landmarksAnim.ts';
import { StreetLife3D } from '../render3d/dynamic/streetLife.ts';
import { DynamicLayer3D } from '../render3d/dynamic3d.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import { MAP_SIZE, type StructureType, type Tile } from '../types.ts';

// Scroll-lag guard: the four living-world systems (kinetic infra, landmarks, street life, tourism vehicles) share
// one rescan gate. Rescans key on structure edits (not construction-progress marks), throttle to 2.5 s on a
// monotonic clock, wait out camera pans / chunk rebuilds, and at most one system rescans per frame.

function emptyWorld(): WorldState {
  const w = new WorldState();
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = null;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.powered = true;
      t.missingUtility = 'none';
      t.buildProgress = 100;
      t.onFire = 0;
      t.blockaded = false;
    }
  }
  w.weather = [];
  w.season = 'Summer';
  w.markAllRenderDirty();
  return w;
}

function place(w: WorldState, ox: number, oy: number, st: StructureType, opts: Partial<Tile> = {}): Tile {
  const dims = getFixedMultiTileDims(st) ?? { w: 1, h: 1 };
  const multi = dims.w > 1 || dims.h > 1;
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const c = w.tiles[oy + dy][ox + dx];
      c.structure = st;
      c.ownerCivId = 1;
      c.structureEra = 3;
      c.level = 1;
      c.maxHp = STRUCTURE_DEFS[st].maxHp;
      c.hp = c.maxHp;
      c.buildProgress = 100;
      c.powered = true;
      c.missingUtility = 'none';
      c.roadConnected = true;
      c.multiTileOrigin = multi ? { x: ox, y: oy } : null;
      c.multiTileSize = multi ? { w: dims.w, h: dims.h } : null;
      Object.assign(c, opts);
    }
  }
  w.markAllRenderDirty();
  return w.tiles[oy][ox];
}

/** Explicit-size multi-tile lot (zoo / spaceport sizes as in landmarksAnim.test.ts). */
function setLot(w: WorldState, x: number, y: number, wd: number, hd: number, st: StructureType): void {
  for (let dy = 0; dy < hd; dy++) {
    for (let dx = 0; dx < wd; dx++) {
      const t = w.tiles[y + dy][x + dx];
      Object.assign(t, {
        structure: st,
        ownerCivId: 1,
        structureEra: 3,
        buildProgress: 100,
        level: 1,
        variant: 0,
        powered: true,
        watered: true,
        roadConnected: true,
        missingUtility: undefined,
        hp: 100,
        maxHp: 100,
        onFire: 0,
      });
      t.multiTileOrigin = { x, y };
      t.multiTileSize = { w: wd, h: hd };
    }
  }
  w.markAllRenderDirty();
}

function emitter(): DynamicEmitter {
  return { emitVehicle: () => {}, emitWake: () => {}, emitTrailFromPoints: () => {}, emitLight: () => {} };
}

const base: RescanDecisionInput = {
  scanned: true,
  structureDirty: true,
  progressDirty: false,
  sinceLastScanSec: 3,
  minIntervalSec: 2.5,
  maxDeferSec: 10,
  deferRebuild: false,
  budgetFree: true,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('shouldRescan (pure decision)', () => {
  it('scans at once when never scanned, even while deferred and without the frame token', () => {
    expect(shouldRescan({ ...base, scanned: false, structureDirty: false, deferRebuild: true, budgetFree: false, sinceLastScanSec: 0 })).toBe(true);
  });

  it('needs a structure change or a finished watched site', () => {
    expect(shouldRescan({ ...base, structureDirty: false })).toBe(false);
    expect(shouldRescan({ ...base, structureDirty: false, progressDirty: true })).toBe(true);
    expect(shouldRescan(base)).toBe(true);
  });

  it('throttles to minIntervalSec, waits for the per-frame token and for deferRebuild (up to maxDeferSec)', () => {
    expect(shouldRescan({ ...base, sinceLastScanSec: 2.4 })).toBe(false);
    expect(shouldRescan({ ...base, budgetFree: false })).toBe(false);
    expect(shouldRescan({ ...base, deferRebuild: true })).toBe(false);
    expect(shouldRescan({ ...base, deferRebuild: true, sinceLastScanSec: 10 })).toBe(true);
    expect(shouldRescan({ ...base, deferRebuild: true, sinceLastScanSec: 10, budgetFree: false })).toBe(false);
  });

  it('uses the same 2.5 s interval as pedestrians', () => {
    expect(LIVING_WORLD_RESCAN.minIntervalSec).toBe(2.5);
  });
});

describe('RescanGate', () => {
  it('ignores construction-progress marks and rescans structure edits once per 2.5 s', () => {
    const w = emptyWorld();
    const g = new RescanGate();
    expect(g.check(w, 1.0)).toBe(true);
    for (let i = 0; i < 20; i++) {
      w.markTileDirty(5 + i, 5, false, 'progress');
      expect(g.check(w, 1.1 + i * 0.5)).toBe(false);
    }
    w.markTileDirty(40, 40);
    expect(g.check(w, 11.2)).toBe(true);
    w.markTileDirty(41, 40);
    expect(g.check(w, 12.0)).toBe(false);
    expect(g.check(w, 13.0)).toBe(false);
    expect(g.check(w, 13.8)).toBe(true);
    expect(g.scanCount).toBe(3);
  });

  it('rescans on a progress mark only once a watched unfinished site reaches its threshold', () => {
    const w = emptyWorld();
    const site = place(w, 30, 30, 'wind_turbine', { buildProgress: 40 });
    const g = new RescanGate(100);
    expect(g.check(w, 1.0)).toBe(true);
    g.watch(30, 30);
    site.buildProgress = 70;
    w.markTileDirty(30, 30, false, 'progress');
    expect(g.check(w, 5.0)).toBe(false);
    site.buildProgress = 100;
    w.markTileDirty(30, 30, false, 'progress');
    expect(g.check(w, 6.0)).toBe(true);
    expect(g.watchedCount).toBe(0); // cleared for the new scan to refill
  });

  it('does not rescan every dirty frame while the animation clock is frozen (budget wall clock drives the throttle)', () => {
    const w = emptyWorld();
    const g = new RescanGate();
    const budget: RescanFrameBudget = { nowSec: 100, used: false };
    expect(g.check(w, 7.0, false, budget)).toBe(true);
    let scans = 1;
    // 300 frames at 60 fps with a frozen animation clock (timeSec stays 7.0) and a structure edit every frame
    for (let f = 1; f <= 300; f++) {
      budget.nowSec = 100 + f / 60;
      budget.used = false;
      w.markTileDirty(f % 200, 9);
      if (g.check(w, 7.0, false, budget)) scans++;
    }
    expect(scans).toBe(3); // t = 0, 2.5 s, 5.0 s
  });

  it('treats a clock that went backwards as a reset (no stalled rescan), but an equal clock as frozen', () => {
    const w = emptyWorld();
    const g = new RescanGate();
    expect(g.check(w, 5.0)).toBe(true);
    w.markTileDirty(3, 3);
    expect(g.check(w, 5.0)).toBe(false);
    expect(g.check(w, 5.0)).toBe(false);
    expect(g.check(w, 1.0)).toBe(true);
  });

  it('a new tile grid or invalidate() rescans at once, ignoring defer and the frame token', () => {
    const w = emptyWorld();
    const g = new RescanGate();
    const budget: RescanFrameBudget = { nowSec: 50, used: true };
    expect(g.check(w, 1.0, true, budget)).toBe(true);
    g.invalidate();
    expect(g.check(w, 1.0, true, budget)).toBe(true);
    const w2 = emptyWorld();
    expect(g.check(w2, 1.0, true, budget)).toBe(true);
  });

  it('honours deferRebuild until maxDeferSec', () => {
    const w = emptyWorld();
    const g = new RescanGate();
    expect(g.check(w, 0)).toBe(true);
    w.markTileDirty(3, 3);
    expect(g.check(w, 3, true)).toBe(false);
    expect(g.check(w, 9.9, true)).toBe(false);
    expect(g.check(w, 3.1 + 7, true)).toBe(true);
  });

  it('shares one rescan per frame between gates through the frame budget', () => {
    const w = emptyWorld();
    const gates = [new RescanGate(), new RescanGate(), new RescanGate(), new RescanGate()];
    const budget: RescanFrameBudget = { nowSec: 0, used: false };
    for (const g of gates) expect(g.check(w, 0, false, budget)).toBe(true); // first scans all run
    w.markTileDirty(3, 3);
    const perFrame: number[] = [];
    for (let f = 0; f < 6; f++) {
      budget.nowSec = 3 + f / 60;
      budget.used = false;
      let n = 0;
      for (const g of gates) if (g.check(w, 0, false, budget)) n++;
      perFrame.push(n);
    }
    expect(perFrame).toEqual([1, 1, 1, 1, 0, 0]);
  });
});

describe('smallDetailRadius', () => {
  it('leaves normal-zoom radii alone and caps wide / far-LOD radii', () => {
    expect(smallDetailRadius(67, false)).toBe(67);
    expect(smallDetailRadius(90, false)).toBe(90);
    expect(smallDetailRadius(165, false)).toBe(LIVING_WORLD_RESCAN.smallDetailMaxR);
    expect(smallDetailRadius(165, true)).toBe(LIVING_WORLD_RESCAN.farSmallDetailR);
    expect(smallDetailRadius(-1, true)).toBe(0);
  });
});

describe('living-world systems use the gate', () => {
  it('KineticInfra3D: a turbine finishing construction (progress-only marks) starts spinning after the throttle', () => {
    const w = emptyWorld();
    const site = place(w, 40, 40, 'wind_turbine', { buildProgress: 50 });
    const kin = new KineticInfra3D(new THREE.Group());
    const em = emitter();
    kin.update(w, 0.016, 1.0, 0, 40, 40, 40, em);
    expect(kin.getActiveCounts().windTurbines).toBe(0);
    expect(kin.rescanGate.watchedCount).toBe(1);

    // An unrelated progress mark: no rescan
    w.markTileDirty(5, 5, false, 'progress');
    kin.update(w, 0.016, 4.0, 0, 40, 40, 40, em);
    expect(kin.rescanGate.scanCount).toBe(1);

    for (let dy = 0; dy < (site.multiTileSize?.h ?? 1); dy++) {
      for (let dx = 0; dx < (site.multiTileSize?.w ?? 1); dx++) {
        w.tiles[40 + dy][40 + dx].buildProgress = 100;
        w.markTileDirty(40 + dx, 40 + dy, false, 'progress');
      }
    }
    kin.update(w, 0.016, 5.0, 0, 40, 40, 40, em);
    expect(kin.rescanGate.scanCount).toBe(2);
    expect(kin.getActiveCounts().windTurbines).toBe(1);
    kin.dispose();
  });

  it('LandmarksAnim3D: farLod skips zoo animals but keeps the spaceport launch', () => {
    const w = emptyWorld();
    setLot(w, 20, 20, 4, 4, 'zoo');
    setLot(w, 20, 30, 2, 2, 'spaceport');
    const anim = new LandmarksAnim3D(new THREE.Group());
    anim.update(w, 0.016, 1.0, 0.2, 22, 26, 64, emitter());
    expect(anim.getActiveCounts().zooAnimals).toBe(21);
    expect(anim.getActiveCounts().spaceports).toBe(1);
    anim.update(w, 0.016, 1.1, 0.2, 22, 26, 64, emitter(), true);
    expect(anim.getActiveCounts().zooAnimals).toBe(0);
    expect(anim.getActiveCounts().spaceports).toBe(1);
    anim.dispose();
  });

  it('StreetLife3D: agents outside the view keep moving along their route without being drawn', () => {
    const w = emptyWorld();
    for (let x = 30; x <= 55; x++) {
      const t = w.tiles[40][x];
      t.structure = 'road';
      t.roadStyle = 'street';
      t.level = 2;
      t.roadCondition = 100;
    }
    w.markAllRenderDirty();
    (globalThis as { __wx?: unknown }).__wx = { season: 'Summer' };
    const sl = new StreetLife3D(new THREE.Group());
    const internal = sl as unknown as { sweepers: Array<{ s: number }> };
    try {
      sl.update(w, 0.05, 1.0, 0, 42, 40, 30, emitter());
      expect(internal.sweepers.length).toBeGreaterThan(0);
      const a = internal.sweepers[0];
      const s0 = a.s;
      let t = 1.0;
      for (let f = 0; f < 20; f++) {
        t += 0.05;
        sl.update(w, 0.05, t, 0, 200, 200, 10, emitter()); // camera far away
      }
      expect(sl.getActiveCounts().streetSweepers).toBe(0);
      expect(Math.abs(a.s - s0)).toBeGreaterThan(0.1);
    } finally {
      delete (globalThis as { __wx?: unknown }).__wx;
      sl.dispose();
    }
  });

  it('DynamicLayer3D: after a structure edit the five systems rescan on five different frames; deferRebuild holds them', () => {
    const w = emptyWorld();
    const scene = new THREE.Scene();
    const dyn = new DynamicLayer3D(scene);
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const gates = [
      dyn.tourismVehicles.rescanGate,
      dyn.kineticInfra.rescanGate,
      dyn.landmarksAnim.rescanGate,
      dyn.streetLife.rescanGate,
      dyn.aviation.rescanGate, // [feat-aviation] modular airport planes share the one-rescan-per-frame token
    ];
    const total = (): number => gates.reduce((n, g) => n + g.scanCount, 0);
    const target = new THREE.Vector3(50, 0, 50);
    try {
      dyn.update(w, 1.0, 0.0, target, 36);
      expect(gates.map((g) => g.scanCount)).toEqual([1, 1, 1, 1, 1]); // first frame: everything appears at once

      w.markTileDirty(10, 10);
      // Panning / chunk rebuild frames, well past the throttle: nothing rescans
      for (let f = 0; f < 5; f++) {
        now += 1000;
        dyn.update(w, 1.0 + f, 0.0, target, 36, true);
      }
      expect(total()).toBe(5);

      const perFrame: number[] = [];
      for (let f = 0; f < 6; f++) {
        now += 16;
        const before = total();
        dyn.update(w, 7.0, 0.0, target, 36, false);
        perFrame.push(total() - before);
      }
      expect(perFrame).toEqual([1, 1, 1, 1, 1, 0]);
      expect(gates.map((g) => g.scanCount)).toEqual([2, 2, 2, 2, 2]);

      // Frozen animation clock (timeSec constant) with progress marks every frame: no rescans at all
      for (let f = 0; f < 60; f++) {
        now += 16;
        w.markTileDirty(f, 12, false, 'progress');
        dyn.update(w, 7.0, 0.0, target, 36, false);
      }
      expect(total()).toBe(10);
    } finally {
      dyn.dispose();
    }
  });
});
