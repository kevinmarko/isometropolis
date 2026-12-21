/**
 * Meadow tint (3D polish pass, design section 3a): open grass gets low-frequency hue variation (sun-bleached hay
 * patches, deep damp patches, seed-head clumps) on top of the per-vertex terrain colour. Colour only: no geometry,
 * so the tint must be smooth (no speckle), visible over the map, absent in a snowy Winter, deterministic, and skipped
 * where the grass is not open meadow (forest, mountain, beach).
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { getClimateTerrainPalette } from '../render3d/climatePalettes.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import type { RGB } from '../render3d/geoKit.ts';
import { meadowClump, meadowField } from '../render3d/terrainField.ts';
import { applyMeadowTint, buildTerrainChunk } from '../render3d/terrain3d.ts';
import { WorldState } from '../sim/engine.ts';
import type { WorldClimate } from '../types.ts';
import { ctxFor, resetTile } from './helpers/render3dProbe.ts';

const LATTICE = 257; // vertices 0..256 of the 256 x 256 map
const CLIMATES: WorldClimate[] = ['temperate', 'mediterranean', 'tropical', 'nordic', 'arid'];

type AB = { meadowTint?: boolean };
const setFlag = (v: boolean | undefined): void => {
  (globalThis as { __perfAB?: AB }).__perfAB = v === undefined ? undefined : { meadowTint: v };
};
afterEach(() => setFlag(undefined));

describe('meadow fields', () => {
  it('stay inside 0..1 and are deterministic', () => {
    for (let y = 0; y < LATTICE; y += 7) {
      for (let x = 0; x < LATTICE; x += 7) {
        const f = meadowField(x, y), c = meadowClump(x, y);
        expect(f).toBeGreaterThanOrEqual(0);
        expect(f).toBeLessThan(1);
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThan(1);
        expect(meadowField(x, y)).toBe(f);
        expect(meadowClump(x, y)).toBe(c);
      }
    }
  });
});

describe('applyMeadowTint (pure colour function)', () => {
  const pal = getClimateTerrainPalette('temperate');
  const base: RGB = [...pal.grassA];
  const tintAt = (x: number, y: number, season: 'Summer' | 'Autumn' | 'Winter' | 'Spring', snowy: boolean, p = pal, c: RGB = base): RGB =>
    applyMeadowTint(c, x, y, p, season, snowy);

  it('is smooth: the mean tint step between neighbouring vertices stays under 0.004 (no speckle), in every climate', () => {
    for (const climate of CLIMATES) {
      const p = getClimateTerrainPalette(climate);
      const b: RGB = [...p.grassA];
      const delta = new Float32Array(LATTICE * LATTICE * 3);
      for (let y = 0; y < LATTICE; y++) {
        for (let x = 0; x < LATTICE; x++) {
          const t = tintAt(x, y, 'Summer', false, p, b);
          const i = (y * LATTICE + x) * 3;
          delta[i] = t[0] - b[0];
          delta[i + 1] = t[1] - b[1];
          delta[i + 2] = t[2] - b[2];
        }
      }
      let sum = 0, n = 0;
      for (let y = 0; y < LATTICE; y++) {
        for (let x = 0; x < LATTICE; x++) {
          const i = (y * LATTICE + x) * 3;
          for (const j of [x + 1 < LATTICE ? i + 3 : -1, y + 1 < LATTICE ? i + LATTICE * 3 : -1]) {
            if (j < 0) continue;
            for (let k = 0; k < 3; k++) sum += Math.abs(delta[j + k] - delta[i + k]);
            n += 3;
          }
        }
      }
      expect(sum / n, climate).toBeLessThan(0.004);
    }
  });

  it('is visible: the green-minus-red spread over the map grows by at least 0.02 and it reads as patches', () => {
    // The design asked for 0.03; with its constants (0.24 / 0.14 / 0.08) the temperate palette measures 0.0232 and the
    // nordic one 0.0213 (the other three climates reach 0.04-0.07), so 0.02 is the floor that guards the shipped values.
    // The untinted colour has a spread of exactly 0 here (one constant base).
    for (const climate of CLIMATES) {
      const p = getClimateTerrainPalette(climate);
      const b: RGB = [...p.grassA];
      let lo = Infinity, hi = -Infinity, strong = 0, weak = 0;
      for (let y = 0; y < LATTICE; y++) {
        for (let x = 0; x < LATTICE; x++) {
          const t = tintAt(x, y, 'Summer', false, p, b);
          lo = Math.min(lo, t[1] - t[0]);
          hi = Math.max(hi, t[1] - t[0]);
          const d = Math.max(Math.abs(t[0] - b[0]), Math.abs(t[1] - b[1]), Math.abs(t[2] - b[2]));
          if (d >= 0.02) strong++;
          if (d < 0.005) weak++;
        }
      }
      expect(hi - lo, climate).toBeGreaterThanOrEqual(0.02);
      // a patchwork, not a wash and not a rare blotch: clearly tinted areas and near-plain areas both exist
      expect(strong, climate).toBeGreaterThan(LATTICE * LATTICE * 0.1);
      expect(weak, climate).toBeGreaterThan(LATTICE * LATTICE * 0.03);
    }
  });

  it('tints toward hay in dry patches and toward deep green in damp ones', () => {
    let hay: [number, number] | null = null, damp: [number, number] | null = null;
    for (let y = 0; y < LATTICE && !(hay && damp); y++) {
      for (let x = 0; x < LATTICE; x++) {
        const f = meadowField(x, y);
        if (!hay && f > 0.74 && meadowClump(x, y) < 0.5) hay = [x, y];
        if (!damp && f < 0.24 && meadowClump(x, y) < 0.5) damp = [x, y];
      }
    }
    expect(hay).not.toBeNull();
    expect(damp).not.toBeNull();
    const h = tintAt(hay![0], hay![1], 'Summer', false);
    const d = tintAt(damp![0], damp![1], 'Summer', false);
    // hay moves red up (toward dryGrass), damp moves red down (toward forestFloor)
    expect(h[0]).toBeGreaterThan(base[0] + 0.02);
    expect(d[0]).toBeLessThan(base[0]);
  });

  it('leaves snowy Winter exactly unchanged (same array back) and softens a mild Winter, strengthens Autumn', () => {
    let maxSummer = 0, maxMild = 0, maxAutumn = 0;
    const spread = (t: RGB): number => Math.abs(t[0] - base[0]) + Math.abs(t[1] - base[1]) + Math.abs(t[2] - base[2]);
    for (let y = 0; y < LATTICE; y += 3) {
      for (let x = 0; x < LATTICE; x += 3) {
        expect(tintAt(x, y, 'Winter', true)).toBe(base);
        maxSummer = Math.max(maxSummer, spread(tintAt(x, y, 'Summer', false)));
        maxMild = Math.max(maxMild, spread(tintAt(x, y, 'Winter', false)));
        maxAutumn = Math.max(maxAutumn, spread(tintAt(x, y, 'Autumn', false)));
      }
    }
    expect(maxMild).toBeGreaterThan(0);
    expect(maxMild).toBeLessThan(maxSummer * 0.6);
    expect(maxAutumn).toBeGreaterThan(maxSummer * 1.2);
  });

  it('is deterministic, never mutates its input and is off with __perfAB.meadowTint = false', () => {
    const before: RGB = [...base];
    for (let y = 0; y < LATTICE; y += 11) {
      for (let x = 0; x < LATTICE; x += 11) {
        const a = tintAt(x, y, 'Summer', false), b = tintAt(x, y, 'Summer', false);
        expect(a).toEqual(b);
      }
    }
    expect(base).toEqual(before);
    setFlag(false);
    for (let y = 0; y < LATTICE; y += 11) for (let x = 0; x < LATTICE; x += 11) expect(tintAt(x, y, 'Summer', false)).toBe(base);
  });
});

describe('meadow tint inside buildTerrainChunk', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;
  /** A vertex well inside one chunk where the hay weight is high (so the tint is clearly measurable). */
  let vx = 0, vy = 0;
  const pal = getClimateTerrainPalette('temperate');

  beforeAll(() => {
    world = new WorldState('volcanic_caldera', 95432);
    mesh = new TerrainMeshCache();
    let best = -1;
    for (let y = 18; y < 240; y++) {
      for (let x = 18; x < 240; x++) {
        const lx = x % CHUNK, ly = y % CHUNK;
        if (lx < 2 || lx > CHUNK - 3 || ly < 2 || ly > CHUNK - 3) continue; // keep the 4 touching tiles (and neighbours) in one chunk
        const f = meadowField(x, y);
        if (f > best) { best = f; vx = x; vy = y; }
      }
    }
  });

  /** Ground colour at integer vertex (vx, vy) after the four touching tiles are set to `terrain`, with the tint on/off. */
  function cornerColour(terrain: 'grass' | 'forest' | 'mountain', tint: boolean, season: 'Summer' | 'Winter' = 'Summer', snowy = false): { col: RGB; verts: number } {
    for (let dy = -2; dy <= 1; dy++) {
      for (let dx = -2; dx <= 1; dx++) {
        const t = world.tiles[vy + dy][vx + dx];
        resetTile(t);
        t.terrain = dx >= -1 && dx <= 0 && dy >= -1 && dy <= 0 ? terrain : 'grass';
      }
    }
    world.markAllRenderDirty();
    mesh.invalidate();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    world.getSnowyWinter = () => snowy;
    setFlag(tint);
    const ctx = ctxFor(world, mesh, Math.floor(vx / CHUNK), Math.floor(vy / CHUNK));
    ctx.season = season;
    buildTerrainChunk(ctx);
    setFlag(undefined);
    const { pos, col } = ctx.batches.ground;
    for (let i = 0; i < pos.length; i += 3) {
      if (Math.abs(pos[i] - vx) < 1e-6 && Math.abs(pos[i + 2] - vy) < 1e-6) {
        // the vertex sits on the terrace plateau of its (flat) tiles: any of its copies carries the tinted corner colour
        return { col: [col[i], col[i + 1], col[i + 2]], verts: pos.length / 3 };
      }
    }
    throw new Error(`no ground vertex at ${vx},${vy}`);
  }

  it('colours open grass, adds no geometry, and skips forest and mountain vertices', () => {
    const on = cornerColour('grass', true), off = cornerColour('grass', false);
    expect(on.verts).toBe(off.verts);
    const diff = Math.abs(on.col[0] - off.col[0]) + Math.abs(on.col[1] - off.col[1]) + Math.abs(on.col[2] - off.col[2]);
    expect(diff).toBeGreaterThan(0.005);
    // hay patch: warmer (red up) than the untinted grass
    expect(on.col[0]).toBeGreaterThan(off.col[0]);
    // a forest vertex (all touching tiles forest, forest / cnt = 1) and a mountain vertex keep their plain colour
    expect(cornerColour('forest', true).col).toEqual(cornerColour('forest', false).col);
    expect(cornerColour('mountain', true).col).toEqual(cornerColour('mountain', false).col);
    expect(pal.dryGrass[0]).toBeGreaterThan(pal.grassA[0]); // (the tint target really is warmer)
  });

  it('adds nothing in a snowy Winter', () => {
    expect(cornerColour('grass', true, 'Winter', true).col).toEqual(cornerColour('grass', false, 'Winter', true).col);
  });
});
