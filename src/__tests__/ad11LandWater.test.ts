/**
 * Land & water art pass (ad11): the open sea, the meadow and the forest canopy each gain variation at the scale of
 * the whole view (tens of tiles), so a wide shot reads as regions and not one flat fill. Colour only: no geometry.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { getClimateTerrainPalette } from '../render3d/climatePalettes.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import type { RGB } from '../render3d/geoKit.ts';
import { meadowField } from '../render3d/terrainField.ts';
import { MEADOW_LUSH_MAX, applyMeadowTint } from '../render3d/terrain3d.ts';
import { planStandTile, type Plant } from '../render3d/vegetation3d.ts';
import { getWaterMaterial } from '../render3d/water3d.ts';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE } from '../types.ts';
import { ctxFor, resetTile } from './helpers/render3dProbe.ts';

const luma = (c: RGB): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

describe('open sea shader (ad11)', () => {
  function fragment(): string {
    const stub = {
      uniforms: {} as Record<string, unknown>,
      vertexShader: '#include <common>\n#include <begin_vertex>\n',
      fragmentShader: [
        '#include <color_fragment>', '#include <common>', 'vec4 diffuseColor = vec4( diffuse, opacity );',
        '#include <roughnessmap_fragment>', '#include <emissivemap_fragment>', '#include <normal_fragment_maps>',
      ].join('\n'),
    };
    (getWaterMaterial().onBeforeCompile as unknown as (s: typeof stub, r: unknown) => void)(stub, null);
    return stub.fragmentShader;
  }

  it('lifts the deep blues only with the saturation cap on, and leaves the shelf and lagoon alone', () => {
    const f = fragment();
    const lift = f.indexOf('if (uWCalm > 0.5) {\n  float seaDay = 1.0 - uNight;');
    expect(lift).toBeGreaterThan(-1);
    // the lift comes before the depth ramp that reads cMid / cDeep / cAbyss, and never touches the shallower colours
    expect(lift).toBeLessThan(f.indexOf('vec3 wc = mix(cSand, cShallow'));
    const block = f.slice(lift, f.indexOf('}', lift));
    expect(block).toContain('cDeep *=');
    expect(block).toContain('cAbyss *=');
    // night keeps the old navy (the lift fades out with uNight), so the sea stays darker than the land after dark
    expect(block).toContain('seaDay');
    expect(block).toContain('mix(vec3(1.0)');
    for (const keep of ['cSand', 'cShallow', 'cLagoon', 'cShelf']) expect(block).not.toContain(keep);
  });

  it('adds a regional (~25 tile) colour field inside the gfxWater branch, so switching gfxWater off removes it', () => {
    const f = fragment();
    const big = f.indexOf('float gwBig =');
    expect(big).toBeGreaterThan(-1);
    // inside the branch that follows `if (uWGfx > 0.5)` (the colour one is the first)
    const branch = f.indexOf('if (uWGfx > 0.5)');
    expect(branch).toBeGreaterThan(-1);
    expect(big).toBeGreaterThan(branch);
    // it is a low frequency: under 0.06 cycles per tile on both axes
    const m = /gwBig = wNoise\(vWPos\.xz \* vec2\(([\d.]+), ([\d.]+)\)/.exec(f);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeLessThan(0.06);
    expect(Number(m![2])).toBeLessThan(0.06);
  });
});

describe('meadow patches (ad11)', () => {
  const pal = getClimateTerrainPalette('temperate');
  const base: RGB = [...pal.grassA];

  it('damp patches are a real step darker than plain grass, not only greener', () => {
    let darkest = Infinity, dampArea = 0, n = 0;
    for (let y = 0; y < MAP_SIZE; y += 2) {
      for (let x = 0; x < MAP_SIZE; x += 2) {
        const t = applyMeadowTint(base, x, y, pal, 'Summer', false);
        darkest = Math.min(darkest, luma(t) / luma(base));
        if (meadowField(x, y) < 0.4) dampArea++; // past the middle of the damp ramp
        n++;
      }
    }
    expect(MEADOW_LUSH_MAX).toBeGreaterThan(0.3);
    expect(darkest).toBeLessThan(0.86);
    // strongly damp ground is a patchwork over a tenth to two fifths of the map, not a rarity
    expect(dampArea / n).toBeGreaterThan(0.1);
    expect(dampArea / n).toBeLessThan(0.4);
  });

  it('the tint stays smooth between neighbouring vertices (no speckle)', () => {
    let sum = 0, cnt = 0;
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE - 1; x++) {
        const a = applyMeadowTint(base, x, y, pal, 'Summer', false), b = applyMeadowTint(base, x + 1, y, pal, 'Summer', false);
        sum += Math.abs(luma(a) - luma(b));
        cnt++;
      }
    }
    expect(sum / cnt).toBeLessThan(0.004);
  });
});

describe('forest canopy (ad11)', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;
  beforeAll(() => {
    world = new WorldState('living_pantheon', 7);
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = world.tiles[y][x];
        resetTile(t);
        t.terrain = 'forest';
      }
    }
    world.districts = [];
    world.markAllRenderDirty();
    mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  }, 60_000);

  const env = { surfH: (): number => 0, onStream: (): boolean => false };
  const plan = (tx: number, ty: number): Plant[] =>
    planStandTile(ctxFor(world, mesh, Math.floor(tx / CHUNK), Math.floor(ty / CHUNK)), env, tx, ty, { count: 4, pineBias: 0.3, core: false, palm: false });

  it('canopy weight changes between groves: 12-tile block means span a wide range, in both LODs', () => {
    const near: number[] = [], far: number[] = [];
    for (let by = 30; by < 222; by += 12) {
      for (let bx = 30; bx < 222; bx += 12) {
        let sn = 0, sf = 0, c = 0;
        for (let ty = by; ty < by + 12; ty++) {
          for (let tx = bx; tx < bx + 12; tx++) {
            for (const p of plan(tx, ty)) {
              if (p.form === 'bush') continue;
              sn += luma(p.col);
              sf += luma(p.colFar);
              c++;
            }
          }
        }
        if (c > 20) { near.push(sn / c); far.push(sf / c); }
      }
    }
    expect(near.length).toBeGreaterThan(120);
    const spread = (v: number[]): number => Math.max(...v) / Math.min(...v);
    // a dark old grove against a light young one: a clear step in value, and the far-LOD trees inherit it
    expect(spread(near)).toBeGreaterThan(1.3);
    expect(spread(far)).toBeGreaterThan(1.3);
  }, 120_000);
});
