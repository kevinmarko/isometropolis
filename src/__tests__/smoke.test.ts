/**
 * Animated smoke (src/render3d/smoke.ts): chimney and cooling-tower plumes are tagged puffs in the emissive batch that
 * the chunk shader lifts, swells and fades from the shared clock, instead of frozen baked spheres.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { WorldState } from '../sim/engine.ts';
import {
  SMOKE_DRIFT,
  SMOKE_EMIS_BASE,
  SMOKE_GLSL_FRAG,
  SMOKE_GLSL_VERT,
  SMOKE_GROW_FROM,
  SMOKE_GROW_TO,
  SMOKE_PERIOD_SEC,
  SMOKE_RISE,
  isSmokeEmis,
  smokeAge,
  smokeOffset,
  smokeOpacity,
  smokePhase,
  smokeRadius,
  smokeScale,
  smokeTag,
} from '../render3d/smoke.ts';
import { LCD_EMIS_BASE, LCD_EMIS_STEPS, LCD_COLS, LCD_ROWS } from '../render3d/lcdSphere.ts';
import type { Tile } from '../types.ts';
import { OX, OY, build, resetPatch, resetTile } from './helpers/render3dProbe.ts';

describe('smoke maths', () => {
  it('keeps the smoke band clear of windows, neon, infrastructure and the LCD cells', () => {
    const lcdMax = LCD_EMIS_BASE + (LCD_COLS * LCD_ROWS) / LCD_EMIS_STEPS;
    expect(SMOKE_EMIS_BASE).toBeGreaterThan(lcdMax + 1);
    expect(isSmokeEmis(lcdMax)).toBe(false);
    expect(isSmokeEmis(5.9)).toBe(false);
    expect(isSmokeEmis(SMOKE_EMIS_BASE + 0.5)).toBe(true);
  });

  it('tags puffs with distinct, evenly spread phases that never reach the next integer', () => {
    const n = 5;
    const phases = Array.from({ length: n }, (_, i) => smokePhase(smokeTag(i, n, 12.4, 33.1)));
    for (const p of phases) {
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThan(1);
    }
    const sorted = [...phases].sort((a, b) => a - b);
    for (let i = 1; i < n; i++) expect(sorted[i] - sorted[i - 1]).toBeGreaterThan(0.05);
    // a different stack is out of step
    expect(smokeTag(0, n, 12.4, 33.1)).not.toBe(smokeTag(0, n, 80.2, 5.7));
  });

  it('stores the baked puff radius in the integer part of the tag without disturbing the phase', () => {
    for (const r of [0.016, 0.034, 0.1]) {
      const e = smokeTag(1, 4, 12.4, 33.1, r);
      expect(isSmokeEmis(e)).toBe(true);
      expect(smokeRadius(e)).toBeCloseTo(r, 2);
      expect(smokePhase(e)).toBeCloseTo(smokePhase(smokeTag(1, 4, 12.4, 33.1)), 4);
    }
  });

  it('loops: age advances with the clock, wraps at the period and is in [0, 1)', () => {
    expect(smokeAge(0, 0.25)).toBeCloseTo(0.25, 6);
    expect(smokeAge(SMOKE_PERIOD_SEC / 2, 0.25)).toBeCloseTo(0.75, 6);
    expect(smokeAge(SMOKE_PERIOD_SEC, 0.25)).toBeCloseTo(0.25, 6);
    for (let t = 0; t < 40; t += 0.37) {
      const a = smokeAge(t, 0.62);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(1);
    }
  });

  it('fades in at the stack, holds, then dissolves before the loop wraps', () => {
    expect(smokeOpacity(0)).toBe(0);
    expect(smokeOpacity(0.12)).toBeCloseTo(1, 6);
    expect(smokeOpacity(0.5)).toBeCloseTo(1, 6);
    expect(smokeOpacity(0.99)).toBeLessThan(0.01);
    expect(smokeOpacity(0.75)).toBeGreaterThan(smokeOpacity(0.9));
  });

  it('rises and drifts downwind with age, and swells', () => {
    let prevY = -1;
    for (const a of [0, 0.2, 0.4, 0.6, 0.8, 0.99]) {
      const [dx, dy, dz] = smokeOffset(a, 0.3);
      expect(dy).toBeGreaterThan(prevY);
      prevY = dy;
      expect(Math.abs(dx - SMOKE_DRIFT[0] * a)).toBeLessThan(0.02);
      expect(Math.abs(dz - SMOKE_DRIFT[1] * a)).toBeLessThan(0.02);
    }
    expect(smokeOffset(0.99, 0)[1]).toBeCloseTo(SMOKE_RISE * 0.99, 6);
    expect(smokeScale(0)).toBe(SMOKE_GROW_FROM);
    expect(smokeScale(1)).toBe(SMOKE_GROW_TO);
  });

  it('exposes shader code that reads the clock and the smoke band', () => {
    expect(SMOKE_GLSL_VERT).toContain('uLcdTime');
    expect(SMOKE_GLSL_VERT).toContain('aEmis');
    expect(SMOKE_GLSL_VERT).toContain('normal');
    expect(SMOKE_GLSL_FRAG).toContain('discard');
    expect(SMOKE_GLSL_FRAG).toContain(SMOKE_EMIS_BASE.toFixed(1));
  });
});

describe('smoke geometry', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });

  function smokeVerts(st: 'power_plant' | 'factory', era: number): { count: number; maxRad: number; minRad: number } {
    resetPatch(world);
    for (let x = OX - 1; x <= OX + 1; x++) world.tiles[OY + 1][x].structure = 'road';
    const t: Tile = world.tiles[OY][OX];
    t.structure = st;
    t.structureEra = era as Tile['structureEra'];
    t.level = 2;
    t.powered = true;
    const b = build(world, mesh);
    let count = 0;
    let maxRad = 0;
    let minRad = Infinity;
    const e = b.emissive;
    for (let i = 0; i < e.emis.length; i++) {
      if (!isSmokeEmis(e.emis[i])) continue;
      count++;
      const r = Math.hypot(e.nor[i * 3], e.nor[i * 3 + 1], e.nor[i * 3 + 2]);
      maxRad = Math.max(maxRad, r);
      minRad = Math.min(minRad, r);
    }
    return { count, maxRad, minRad };
  }

  it('a working power plant puffs smoke tagged in the emissive batch, with unit normals and a baked radius', () => {
    // era 3 coal / steam designs smoke through the shared plume helper
    const r = smokeVerts('power_plant', 3);
    expect(r.count).toBeGreaterThan(0);
    expect(r.count % 3).toBe(0);
    // normals stay unit length (the swell pushes along them by the radius stored in the tag)
    expect(r.minRad).toBeGreaterThan(0.99);
    expect(r.maxRad).toBeLessThan(1.01);
  });

  it('smoke puffs do not light up windows: their emissive values stay in the smoke band only', () => {
    resetPatch(world);
    const t = world.tiles[OY][OX];
    t.structure = 'factory';
    t.structureEra = 2;
    t.level = 2;
    t.powered = true;
    const b = build(world, mesh);
    for (const e of b.emissive.emis) {
      if (e >= 1 && e < 2) continue; // steady neon / beacon
      if (isSmokeEmis(e)) expect(smokeRadius(e)).toBeLessThan(0.35);
    }
  });
});
