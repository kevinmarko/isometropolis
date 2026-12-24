// @ts-ignore vite ?raw import (no vite/client types in this tsconfig)
import materialsSource from '../render3d/materials3d.ts?raw';
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import type { GeoBatch } from '../render3d/geoKit.ts';
import {
  BUOY_PATTERNS,
  BUOY_PATTERN_COUNT,
  BUOY_PATTERN_FAIRWAY,
  BUOY_PATTERN_GREEN,
  BUOY_PATTERN_RED,
  BUOY_PHASE_COUNT,
  INFRA_LIGHT_BASE,
  INFRA_LIGHT_END,
  LED_BAND_END,
  LED_IDX_COUNT,
  LED_MODES,
  buoyLightAt,
  buoyTag,
  decodeBuoyTag,
  decodeLedTag,
  infraLightGlslBlock,
  infraLightGlslFunctions,
  isBuoyEmis,
  isInfraLightEmis,
  isLedEmis,
  ledShowAt,
  ledTag,
} from '../render3d/infraLights.ts';
import { LCD_EMIS_BASE } from '../render3d/lcdSphere.ts';
import { SMOKE_EMIS_BASE } from '../render3d/smoke.ts';
import {
  BUOY_LANE_MIN,
  BUOY_MIN_SEPARATION,
  GANTRY_CLEARANCE,
  GANTRY_SPACING,
  PORT_STRUCTURES,
  emitBuoyGeometry,
  emitGantryGeometry,
  emitInfraLighting,
  gantrySiteAt,
  harbourBuoySites,
  isBuoyWater,
  type BuoySite,
  type GantrySite,
} from '../render3d/roads/infraLighting.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { WorldState } from '../sim/engine.ts';
import { isNavigableWater } from '../sim/maritime.ts';
import type { StructureType, Tile } from '../types.ts';
import { COPLANAR_LOOSE, COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { ctxFor, makeBatches, resetTile } from './helpers/render3dProbe.ts';

/**
 * Infrastructure lighting: the GPU LED / buoy tag band, highway sign gantries and harbour buoys.
 * Bridge-side tests (tied arch, LED lines) live in bridgeTiedArch.test.ts.
 */

let world: WorldState;
beforeAll(() => {
  world = new WorldState('living_pantheon', 2026);
});

const flat = (b: ChunkBatches): GeoBatch[] => [b.solid, b.emissive, b.glass, b.metal, b.ground];
const verts = (b: ChunkBatches): number => flat(b).reduce((n, g) => n + g.vertexCount, 0);

function assertFinite(bats: GeoBatch[], label: string): void {
  for (const b of bats) {
    for (let i = 0; i < b.pos.length; i++) {
      if (!Number.isFinite(b.pos[i]) || !Number.isFinite(b.nor[i]) || !Number.isFinite(b.col[i])) throw new Error(`${label}: non-finite vertex data`);
    }
    for (let i = 0; i < b.emis.length; i++) if (!Number.isFinite(b.emis[i])) throw new Error(`${label}: non-finite emis`);
    expect(b.pos.length % 9, `${label}: whole triangles`).toBe(0);
    // no zero-area triangles
    for (let t = 0; t < b.pos.length; t += 9) {
      const ux = b.pos[t + 3] - b.pos[t], uy = b.pos[t + 4] - b.pos[t + 1], uz = b.pos[t + 5] - b.pos[t + 2];
      const vx = b.pos[t + 6] - b.pos[t], vy = b.pos[t + 7] - b.pos[t + 1], vz = b.pos[t + 8] - b.pos[t + 2];
      const a2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      if (!(a2 > 1e-12)) throw new Error(`${label}: degenerate triangle ${t / 9}`);
    }
  }
}

function emisVerts(bats: GeoBatch[], pred: (e: number) => boolean): number {
  let n = 0;
  for (const b of bats) for (let i = 0; i < b.emis.length; i++) if (pred(b.emis[i])) n++;
  return n;
}

function buildMesh(): TerrainMeshCache {
  world.markAllRenderDirty();
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  return mesh;
}

/** Build every chunk touching [x0, x1] x [y0, y1] and merge the batch lists. */
function buildArea(x0: number, y0: number, x1: number, y1: number): ChunkBatches[] {
  const mesh = buildMesh();
  const out: ChunkBatches[] = [];
  for (let cy = Math.floor(y0 / CHUNK); cy <= Math.floor(y1 / CHUNK); cy++) {
    for (let cx = Math.floor(x0 / CHUNK); cx <= Math.floor(x1 / CHUNK); cx++) {
      const ctx = ctxFor(world, mesh, cx, cy);
      buildRoadsChunk(ctx);
      out.push(ctx.batches);
    }
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------------------- */
describe('emissive band 10..12 (LED show + buoys)', () => {
  it('sits clear of the LCD, window, neon, accent and smoke bands', () => {
    expect(INFRA_LIGHT_BASE).toBeGreaterThanOrEqual(LCD_EMIS_BASE + 1 + 1e-9);
    expect(INFRA_LIGHT_END).toBeLessThanOrEqual(SMOKE_EMIS_BASE);
    expect(INFRA_LIGHT_BASE).toBeGreaterThan(8);
    expect(LED_BAND_END).toBe(INFRA_LIGHT_BASE + 1);
  });

  it('round-trips every LED mode and cell through the tag, including float32 storage', () => {
    for (let m = 0; m < LED_MODES; m++) {
      for (let i = 0; i < LED_IDX_COUNT; i++) {
        const e = ledTag(m, i);
        expect(isLedEmis(e) && isInfraLightEmis(e) && !isBuoyEmis(e)).toBe(true);
        expect(e).toBeGreaterThanOrEqual(INFRA_LIGHT_BASE);
        expect(e).toBeLessThan(LED_BAND_END);
        expect(decodeLedTag(e)).toEqual({ mode: m, idx: i });
        expect(decodeLedTag(Math.fround(e))).toEqual({ mode: m, idx: i });
      }
    }
  });

  it('round-trips every buoy pattern and phase through the tag, including float32 storage', () => {
    for (let p = 0; p < BUOY_PATTERN_COUNT; p++) {
      for (let f = 0; f < BUOY_PHASE_COUNT; f++) {
        const e = buoyTag(p, f);
        expect(isBuoyEmis(e) && isInfraLightEmis(e) && !isLedEmis(e)).toBe(true);
        expect(e).toBeGreaterThanOrEqual(LED_BAND_END);
        expect(e).toBeLessThan(INFRA_LIGHT_END);
        expect(decodeBuoyTag(e)).toEqual({ pattern: p, phase: f });
        expect(decodeBuoyTag(Math.fround(e))).toEqual({ pattern: p, phase: f });
      }
    }
  });

  it('never mistakes ordinary tags (windows, neon, accents, LCD, smoke) for infra lights', () => {
    for (const e of [0, 0.12, 0.5, 0.9, 1.5, 2.0, 2.75, 3.4, 5, 8, 8.99, 9.5, 12, 16, 17.2]) expect(isInfraLightEmis(e)).toBe(false);
  });

  it('blinks are periodic, bounded 0..1, and the red and green marks do not flash in step', () => {
    for (let p = 0; p < BUOY_PATTERN_COUNT; p++) {
      const per = BUOY_PATTERNS[p].period;
      let lit = 0;
      for (let k = 0; k < 400; k++) {
        const t = k * 0.05;
        const v = buoyLightAt(p, 40, t);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
        expect(buoyLightAt(p, 40, t + per)).toBeCloseTo(v, 6);
        if (v > 0.5) lit++;
      }
      expect(lit, BUOY_PATTERNS[p].name).toBeGreaterThan(0);
    }
    expect(buoyLightAt(7, 0, 1.3)).toBe(1); // the steady pattern never goes out
    let differs = 0;
    for (let k = 0; k < 200; k++) if (Math.abs(buoyLightAt(BUOY_PATTERN_RED, 0, k * 0.1) - buoyLightAt(BUOY_PATTERN_GREEN, 0, k * 0.1)) > 0.5) differs++;
    expect(differs).toBeGreaterThan(10);
    // two buoys of the same colour with different phases flash at different moments
    let phaseDiffers = 0;
    for (let k = 0; k < 200; k++) if (Math.abs(buoyLightAt(BUOY_PATTERN_RED, 10, k * 0.1) - buoyLightAt(BUOY_PATTERN_RED, 150, k * 0.1)) > 0.5) phaseDiffers++;
    expect(phaseDiffers).toBeGreaterThan(5);
  });

  it('LED shows stay in range and actually move with the clock', () => {
    for (let m = 0; m < LED_MODES; m++) {
      let moved = false;
      for (let i = 0; i < 40; i++) {
        const a = ledShowAt(m, i, 1.0);
        const b = ledShowAt(m, i, 2.7);
        for (const s of [a, b]) {
          expect(s.level).toBeGreaterThanOrEqual(0);
          expect(s.level).toBeLessThanOrEqual(1);
          for (const c of s.rgb) {
            expect(c).toBeGreaterThanOrEqual(-1e-9);
            expect(c).toBeLessThanOrEqual(1 + 1e-9);
          }
        }
        if (Math.abs(a.level - b.level) > 0.05) moved = true;
      }
      expect(moved, `mode ${m}`).toBe(true);
    }
  });

  it('is animated only by a shader uniform, with no CPU inputs per frame', () => {
    const fns = infraLightGlslFunctions();
    const block = infraLightGlslBlock();
    // the only time source is the shared clock uniform, read in the fragment shader
    expect(block).toContain('uLcdTime');
    expect(block).not.toMatch(/Date|performance|Math\./);
    // builders get a tag, never a clock: the emit entry points take no time argument
    expect(emitInfraLighting.length).toBe(4); // (ctx, tx, ty, tile)
    expect(emitGantryGeometry.length).toBe(4); // (ctx, site, baseY, powered)
    expect(emitBuoyGeometry.length).toBe(2); // (ctx, buoy)
    // pattern tables in the shader match the CPU table
    for (const p of BUOY_PATTERNS) expect(fns).toContain(p.period.toFixed(3));
    expect(fns).toContain(`IL_PERIOD[${BUOY_PATTERNS.length}]`);
    // balanced braces in both snippets
    for (const src of [fns, block]) expect((src.match(/{/g) ?? []).length).toBe((src.match(/}/g) ?? []).length);
  });

  it('is wired into the chunk emissive shader once, ahead of the LCD branch, and gated by night', () => {
    const src = materialsSource as string;
    expect(src.split('infraLightGlslFunctions()').length - 1).toBe(1);
    expect(src.split('infraLightGlslBlock()').length - 1).toBe(1);
    expect(src.indexOf('infraLightGlslBlock()')).toBeLessThan(src.indexOf('lcdPixel(lcdRow'));
    expect(src).toContain('INFRA_LIGHT_BASE.toFixed(1)}) {'); // the LCD range now ends where this band starts
    // the glow is always multiplied by uNight in the shared tail, so by day the LED cells and buoy lamps are dark
    expect(src).toContain('float e = vE * uNight * uGlowStrength;');
    // cache key unchanged: pr62ReviewFixes pins it, the new code only adds GLSL
    expect(src).toMatch(/emis7-/);
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
describe('highway sign gantries', () => {
  const HY = 80;
  const HX0 = 50;
  const HX1 = 90;

  function resetArea(x0: number, y0: number, x1: number, y1: number): void {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = world.tiles[y][x];
        resetTile(t);
        t.structure = 'none';
        t.roadStyle = undefined;
        t.elevatedDeck = undefined;
        t.tunnelTube = undefined;
        t.isTunnel = undefined;
        t.hasOverpass = undefined;
        t.curveGeom = undefined;
        t.hasRailCrossing = undefined;
        t.bridgeKind = undefined;
        t.bridgeGroupId = undefined;
      }
    }
  }

  function paintHighway(powered = true): void {
    resetArea(HX0 - 6, HY - 6, HX1 + 6, HY + 6);
    for (let x = HX0; x <= HX1; x++) {
      const t = world.tiles[HY][x];
      t.structure = 'road';
      t.roadStyle = 'highway';
      t.roadDir = 2;
      t.powered = powered;
    }
  }

  function sitesAlong(): number[] {
    const xs: number[] = [];
    for (let x = HX0 - 4; x <= HX1 + 4; x++) if (gantrySiteAt(world.tiles, x, HY)) xs.push(x);
    return xs;
  }

  it('places a gantry every GANTRY_SPACING tiles on a straight highway, deterministically', () => {
    paintHighway();
    const xs = sitesAlong();
    expect(xs.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBe(GANTRY_SPACING);
    // nothing right at the ends of the run (the neighbouring tiles must be plain highway too)
    expect(xs[0]).toBeGreaterThanOrEqual(HX0 + 2);
    expect(xs[xs.length - 1]).toBeLessThanOrEqual(HX1 - 2);
    // same answer on a repeat, and in any query order
    expect(sitesAlong()).toEqual(xs);
    const reversed: number[] = [];
    for (let x = HX1 + 4; x >= HX0 - 4; x--) if (gantrySiteAt(world.tiles, x, HY)) reversed.push(x);
    expect(reversed.reverse()).toEqual(xs);
    expect(JSON.stringify(gantrySiteAt(world.tiles, xs[0], HY))).toBe(JSON.stringify(gantrySiteAt(world.tiles, xs[0], HY)));
  });

  it('only ever stands on a plain surface highway tile', () => {
    paintHighway();
    const x = sitesAlong()[1];
    const t = world.tiles[HY][x];
    const mutations: Array<[string, () => void, () => void]> = [
      ['city street', () => (t.roadStyle = 'street'), () => (t.roadStyle = 'highway')],
      ['bridge', () => (t.structure = 'bridge'), () => (t.structure = 'road')],
      ['rail bridge', () => (t.structure = 'rail_bridge'), () => (t.structure = 'road')],
      ['drawbridge', () => (t.structure = 'drawbridge'), () => (t.structure = 'road')],
      ['ramp', () => (t.structure = 'highway_ramp'), () => (t.structure = 'road')],
      ['interchange', () => (t.structure = 'highway_interchange'), () => (t.structure = 'road')],
      ['toll booth', () => (t.structure = 'toll_booth'), () => (t.structure = 'road')],
      ['roundabout', () => (t.structure = 'roundabout'), () => (t.structure = 'road')],
      ['overpass', () => (t.hasOverpass = true), () => (t.hasOverpass = undefined)],
      ['rail crossing', () => (t.hasRailCrossing = true), () => (t.hasRailCrossing = undefined)],
      ['tunnel', () => (t.isTunnel = true), () => (t.isTunnel = undefined)],
      ['elevated ramp deck', () => (t.elevatedDeck = { kind: 'highway', isRamp: true, roadDir: 2 }), () => (t.elevatedDeck = undefined)],
    ];
    expect(gantrySiteAt(world.tiles, x, HY)).not.toBeNull();
    for (const [name, on, off] of mutations) {
      on();
      expect(gantrySiteAt(world.tiles, x, HY), name).toBeNull();
      off();
      expect(gantrySiteAt(world.tiles, x, HY), `${name} restored`).not.toBeNull();
    }
  });

  it('keeps clear of junctions, side roads, rails and the tiles beside a bridge or ramp', () => {
    paintHighway();
    const x = sitesAlong()[1];
    for (const [dx, dy] of [[0, 1], [0, -1]]) {
      const side = world.tiles[HY + dy][x + dx];
      for (const st of ['road', 'rail_track', 'bridge', 'highway_ramp', 'roundabout'] as StructureType[]) {
        side.structure = st;
        expect(gantrySiteAt(world.tiles, x, HY), `${st} beside`).toBeNull();
      }
      side.structure = 'none';
    }
    // a side road at the neighbouring tile also removes the gantry (the neighbours must be straight too)
    world.tiles[HY + 1][x + 1].structure = 'road';
    expect(gantrySiteAt(world.tiles, x, HY)).toBeNull();
    world.tiles[HY + 1][x + 1].structure = 'none';
    // a bridge in the run: no gantry on it, and none on the ends next to it
    world.tiles[HY][x + 1].structure = 'bridge';
    expect(gantrySiteAt(world.tiles, x, HY)).toBeNull();
    expect(gantrySiteAt(world.tiles, x + 1, HY)).toBeNull();
    world.tiles[HY][x + 1].structure = 'road';
  });

  it('is limited to highway: city streets and bridges never get a gantry anywhere on the map', () => {
    // sample the whole generated map (untouched tiles) plus the painted area
    let bad = 0;
    for (let y = 1; y < 255; y++) {
      for (let x = 1; x < 255; x++) {
        const s = gantrySiteAt(world.tiles, x, y);
        if (!s) continue;
        const t = world.tiles[y][x];
        const isHwy = t.structure === 'road' && (t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated');
        const isViaduct = t.elevatedDeck?.kind === 'highway' && !t.elevatedDeck.isRamp;
        if (!(isHwy || isViaduct)) bad++;
        if (t.structure === 'bridge' || t.structure === 'rail_bridge' || t.structure === 'drawbridge') bad++;
        if (t.structure === 'highway_ramp' || t.elevatedDeck?.isRamp) bad++;
      }
    }
    expect(bad).toBe(0);
  });

  const SURFACE: GantrySite = { tx: 50, ty: 80, axis: 'EW', kind: 'surface', halfSpan: 0.5, cx: 50.18, cz: 80.5 };
  const VIADUCT: GantrySite = { tx: 70, ty: 105, axis: 'NS', kind: 'viaduct', halfSpan: 0.94, cx: 71, cz: 105.18 };

  function gantryBatches(site: GantrySite, powered: boolean): ChunkBatches {
    const ctx: ChunkBuildContext = { ...ctxFor(world, buildMesh(), 3, 5), batches: makeBatches() };
    emitGantryGeometry(ctx, site, 0.6, powered);
    return ctx.batches;
  }

  it.each([['surface', SURFACE], ['viaduct', VIADUCT]] as const)('%s gantry: finite, bounded, z-fight free', (_n, site) => {
    for (const powered of [true, false]) {
      const b = gantryBatches(site, powered);
      assertFinite(flat(b), `${site.kind} powered=${powered}`);
      expect(verts(b)).toBeGreaterThan(0);
      expect(coplanarHits(flat(b), COPLANAR_STRICT), `${site.kind} powered=${powered}`).toBe(0);
      // bounds: inside the road width across, a few centimetres along, and between the deck and just above the beam
      for (const g of flat(b)) {
        for (let i = 0; i < g.pos.length; i += 3) {
          const along = site.axis === 'EW' ? g.pos[i] - site.cx : g.pos[i + 2] - site.cz;
          const across = site.axis === 'EW' ? g.pos[i + 2] - site.cz : g.pos[i] - site.cx;
          expect(Math.abs(along)).toBeLessThan(0.06);
          expect(Math.abs(across)).toBeLessThanOrEqual(site.halfSpan + 0.03);
          expect(g.pos[i + 1]).toBeGreaterThanOrEqual(0.6 - 0.05);
          expect(g.pos[i + 1]).toBeLessThanOrEqual(0.6 + GANTRY_CLEARANCE + 0.35);
        }
      }
    }
  });

  it.each([['surface', SURFACE], ['viaduct', VIADUCT]] as const)('%s gantry: lamps and sign faces glow only when the tile is powered', (_n, site) => {
    const on = gantryBatches(site, true);
    const off = gantryBatches(site, false);
    const lit = emisVerts(flat(on), (e) => e >= 2.3 && e < 3); // [review-fix] sign face dimmed to 2.32 (glow 0.32)
    expect(lit).toBeGreaterThan(0);
    expect(on.emissive.vertexCount).toBe(lit);
    expect(emisVerts(flat(off), (e) => e > 0)).toBe(0);
    expect(off.emissive.vertexCount).toBe(0);
    // dark twin keeps the same silhouette (the unpowered gantry is the powered one with its glow removed)
    expect(verts(off)).toBe(verts(on));
    // never in the window, neon or LED bands
    expect(emisVerts(flat(on), (e) => e > 0 && (e < 2.3 || e >= 3))).toBe(0);
  });

  it('builds into the chunk batches only, with a stable triangle count', () => {
    paintHighway();
    const a = buildArea(HX0, HY, HX1, HY);
    const b = buildArea(HX0, HY, HX1, HY);
    const sum = (l: ChunkBatches[]): number => l.reduce((n, x) => n + verts(x), 0);
    expect(sum(a)).toBe(sum(b));
    const litAll = a.reduce((n, x) => n + emisVerts(flat(x), (e) => e >= 2.89 && e < 2.91), 0);
    const perGantry = emisVerts(flat(gantryBatches(SURFACE, true)), (e) => e >= 2.89 && e < 2.91);
    expect(perGantry).toBeGreaterThan(0);
    expect(litAll).toBe(perGantry * sitesAlong().length);
    // a dark highway has none of the sign glow
    paintHighway(false);
    const dark = buildArea(HX0, HY, HX1, HY);
    expect(dark.reduce((n, x) => n + emisVerts(flat(x), (e) => e >= 2.89 && e < 2.91), 0)).toBe(0);
    for (const l of [a, dark]) for (const x of l) assertFinite(flat(x), 'highway chunk');
    // draw calls: gantries add geometry to existing per-chunk batches, never a new batch
    expect(Object.keys(a[0]).sort()).toEqual(Object.keys(makeBatches()).sort());
  });

  describe('paired elevated viaduct', () => {
    const VX = 70;
    const VY0 = 100;
    const VY1 = 130;
    function paintViaduct(): void {
      resetArea(VX - 4, VY0 - 3, VX + 5, VY1 + 3);
      for (let y = VY0; y <= VY1; y++) {
        world.tiles[y][VX].elevatedDeck = { kind: 'highway', roadDir: 4, partnerOffset: { x: 1, y: 0 } };
        world.tiles[y][VX + 1].elevatedDeck = { kind: 'highway', roadDir: 0, partnerOffset: { x: -1, y: 0 } };
      }
    }
    const viaductSites = (): number[] => {
      const ys: number[] = [];
      for (let y = VY0 - 2; y <= VY1 + 2; y++) if (gantrySiteAt(world.tiles, VX, y)) ys.push(y);
      return ys;
    };

    it('stands on the primary carriageway only, every GANTRY_SPACING tiles, and never at a ramp or the ends', () => {
      paintViaduct();
      const ys = viaductSites();
      expect(ys.length).toBeGreaterThanOrEqual(3);
      for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBe(GANTRY_SPACING);
      for (let y = VY0 - 2; y <= VY1 + 2; y++) expect(gantrySiteAt(world.tiles, VX + 1, y), 'partner tile').toBeNull();
      expect(viaductSites()).toEqual(ys);
      const y = ys[1];
      const s = gantrySiteAt(world.tiles, VX, y)!;
      expect(s.kind).toBe('viaduct');
      expect(s.axis).toBe('NS');
      world.tiles[y + 1][VX].elevatedDeck!.isRamp = true;
      expect(gantrySiteAt(world.tiles, VX, y)).toBeNull();
      world.tiles[y + 1][VX].elevatedDeck!.isRamp = undefined;
      world.tiles[y][VX - 1].structure = 'highway_ramp';
      expect(gantrySiteAt(world.tiles, VX, y)).toBeNull();
      world.tiles[y][VX - 1].structure = 'none';
      expect(gantrySiteAt(world.tiles, VX, y)).not.toBeNull();
    });

    it('builds finite geometry in the chunk, lit only while powered', () => {
      paintViaduct();
      const lit = buildArea(VX, VY0, VX + 1, VY1);
      for (const b of lit) assertFinite(flat(b), 'viaduct chunk');
      const per = emisVerts(flat(gantryBatches(VIADUCT, true)), (e) => e >= 2.89 && e < 2.91);
      const n = viaductSites().length;
      expect(lit.reduce((s, b) => s + emisVerts(flat(b), (e) => e >= 2.89 && e < 2.91), 0)).toBe(per * n);
      for (let y = VY0; y <= VY1; y++) {
        world.tiles[y][VX].powered = false;
        world.tiles[y][VX + 1].powered = false;
      }
      const dark = buildArea(VX, VY0, VX + 1, VY1);
      expect(dark.reduce((s, b) => s + emisVerts(flat(b), (e) => e >= 2.89 && e < 2.91), 0)).toBe(0);
    });
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
describe('harbour buoys', () => {
  const PX = 160;
  const PY = 125;

  type Side = 'E' | 'W' | 'N' | 'S';
  /** Sea on one side of a 1-tile dock; land everywhere else. */
  function paintHarbour(side: Side, structure: StructureType = 'dock'): Tile {
    for (let y = PY - 14; y <= PY + 14; y++) {
      for (let x = PX - 14; x <= PX + 14; x++) {
        const t = world.tiles[y][x];
        resetTile(t);
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.bridgeKind = undefined;
        t.elevatedDeck = undefined;
        t.underCanal = undefined;
        const sea = side === 'E' ? x > PX : side === 'W' ? x < PX : side === 'N' ? y < PY : y > PY;
        t.terrain = sea ? (Math.abs(x - PX) + Math.abs(y - PY) > 9 ? 'deep_water' : 'water') : 'grass';
        t.elevation = sea ? 0 : 1;
      }
    }
    const p = world.tiles[PY][PX];
    p.structure = structure;
    p.buildProgress = 100;
    return p;
  }

  const sitesOf = (): BuoySite[] => harbourBuoySites(world.tiles, PX, PY);

  it('marks the approach channel the same way every time', () => {
    paintHarbour('E');
    const a = sitesOf();
    expect(a.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(sitesOf())).toBe(JSON.stringify(a));
    // a different but equivalent world gives the same marks (no hidden state, no Math.random)
    paintHarbour('E');
    expect(JSON.stringify(sitesOf())).toBe(JSON.stringify(a));
  });

  it.each<[Side, number, number]>([
    // [side of the sea, x sign of lane, expected red lateral sign on the other axis]
    ['E', 1, -1], // sailing in from the east, heading west: red (starboard) on the north side (z smaller)
    ['W', -1, 1], // heading east: red on the south side
    ['N', -1, -1], // heading south: red on the west side (x smaller)
    ['S', 1, 1], // heading north: red on the east side
  ])('sea to the %s: red on the right when heading in, green on the left (IALA B), lane outwards', (side, _s, redSign) => {
    paintHarbour(side);
    const sites = sitesOf();
    const reds = sites.filter((s) => s.colour === 'red');
    const greens = sites.filter((s) => s.colour === 'green');
    expect(reds.length).toBeGreaterThan(0);
    expect(greens.length).toBe(reds.length);
    const across = (s: BuoySite): number => (side === 'E' || side === 'W' ? s.z - (PY + 0.5) : s.x - (PX + 0.5));
    const along = (s: BuoySite): number => (side === 'E' || side === 'W' ? s.x - (PX + 0.5) : s.z - (PY + 0.5));
    for (const r of reds) {
      expect(Math.sign(across(r)), 'red side').toBe(redSign);
      expect(r.pattern).toBe(BUOY_PATTERN_RED);
    }
    for (const g of greens) {
      expect(Math.sign(across(g)), 'green side').toBe(-redSign);
      expect(g.pattern).toBe(BUOY_PATTERN_GREEN);
    }
    // marks go outwards from the port, and the red and the green alternate along the channel: staggered, never abreast
    // (abreast pairs on several parallel channels made a lattice of buoys)
    const outSign = side === 'E' || side === 'S' ? 1 : -1;
    for (let i = 0; i < reds.length; i++) {
      expect(along(reds[i]) * outSign).toBeGreaterThan(0);
      expect(along(greens[i]) * outSign).toBeGreaterThan(0);
      expect(Math.abs(along(reds[i]) - along(greens[i])), 'staggered, not abreast').toBeGreaterThanOrEqual(0.69);
    }
    const fair = sites.filter((s) => s.colour === 'fairway');
    expect(fair).toHaveLength(1);
    expect(fair[0].pattern).toBe(BUOY_PATTERN_FAIRWAY);
    expect(Math.abs(across(fair[0]))).toBeLessThan(0.01);
  });

  it('floats only on open, navigable, sea-level water that is not touching the shore', () => {
    for (const side of ['E', 'W', 'N', 'S'] as Side[]) {
      paintHarbour(side);
      for (const s of sitesOf()) {
        const tx = Math.floor(s.x);
        const ty = Math.floor(s.z);
        const t = world.tiles[ty][tx];
        expect(isBuoyWater(world.tiles, tx, ty)).toBe(true);
        expect(isNavigableWater(t)).toBe(true);
        expect(t.elevation).toBe(0);
        expect(t.structure).toBe('none');
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) expect(isNavigableWater(world.tiles[ty + dy][tx + dx])).toBe(true);
      }
    }
  });

  it('skips tiles that are built over, land, or too narrow, and never marks a lane with no room', () => {
    paintHarbour('E');
    const base = sitesOf();
    expect(base.length).toBeGreaterThan(0);
    // build a bridge across the whole lane at the first pair: those buoys disappear, none float on it
    const first = base[0];
    const bx = Math.floor(first.x);
    for (let y = PY - 3; y <= PY + 3; y++) {
      world.tiles[y][bx].structure = 'bridge';
      world.tiles[y][bx].bridgeKind = 'steel_truss';
    }
    for (const s of sitesOf()) {
      const t = world.tiles[Math.floor(s.z)][Math.floor(s.x)];
      expect(t.structure).toBe('none');
    }
    // dry land beside the lane: the buoy that would sit on it is dropped
    paintHarbour('E');
    for (const s of base.filter((b) => b.colour === 'red')) world.tiles[Math.floor(s.z)][Math.floor(s.x)].elevation = 1;
    expect(sitesOf().filter((s) => s.colour === 'red')).toHaveLength(0);
    // a puddle: fewer than BUOY_LANE_MIN open tiles, no marks at all
    paintHarbour('E');
    for (let x = PX + 1 + BUOY_LANE_MIN - 1; x < PX + 14; x++) for (let y = PY - 14; y <= PY + 14; y++) {
      world.tiles[y][x].terrain = 'grass';
      world.tiles[y][x].elevation = 1;
    }
    expect(sitesOf()).toEqual([]);
  });

  it('nearby ports share marks: no two buoys closer than BUOY_MIN_SEPARATION, and the first-ranked port is unchanged', () => {
    paintHarbour('E');
    const alone = sitesOf();
    // a second dock two rows down: its channel runs beside the first one and would otherwise stack its own set
    const b = world.tiles[PY + 2][PX];
    b.structure = 'dock';
    b.buildProgress = 100;
    expect(JSON.stringify(sitesOf()), 'the port that ranks first keeps its marks').toBe(JSON.stringify(alone));
    const second = harbourBuoySites(world.tiles, PX, PY + 2);
    expect(second.length).toBeLessThan(alone.length + 1);
    const all = [...sitesOf(), ...second];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        expect(Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z), `${all[i].colour} / ${all[j].colour}`).toBeGreaterThanOrEqual(BUOY_MIN_SEPARATION);
      }
    }
  });

  it('channels are jittered per port: two ports in the same water do not mark the same distance out', () => {
    paintHarbour('E');
    const out = (s: BuoySite[]): number[] => s.map((b) => b.x - (PX + 0.5)).sort((a, c) => a - c);
    const a = out(harbourBuoySites(world.tiles, PX, PY));
    // the same shore twelve rows away is the same water: only the port tile (the hash input) differs
    const q = world.tiles[PY + 6][PX];
    q.structure = 'dock';
    q.buildProgress = 100;
    const b = out(harbourBuoySites(world.tiles, PX, PY + 6));
    expect(a.length).toBeGreaterThanOrEqual(3);
    expect(b.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });

  it('keeps clear of bridges: a deck on the next tile removes the buoy beside it', () => {
    paintHarbour('E');
    const red = sitesOf().find((s) => s.colour === 'red');
    expect(red).toBeDefined();
    const t = world.tiles[Math.floor(red!.z)][Math.floor(red!.x) + 1];
    t.structure = 'bridge';
    t.bridgeKind = 'steel_truss';
    expect(sitesOf().some((s) => s.colour === 'red')).toBe(false);
    for (const s of sitesOf()) expect(isBuoyWater(world.tiles, Math.floor(s.x), Math.floor(s.z))).toBe(true);
  });

  it('marks only finished ports, once per port, and only for harbour structures', () => {
    const p = paintHarbour('E');
    p.buildProgress = 50;
    expect(sitesOf()).toEqual([]);
    p.buildProgress = 100;
    for (const st of ['dock', 'cargo_seaport', 'ferry_terminal', 'cruise_terminal'] as StructureType[]) {
      expect(PORT_STRUCTURES.has(st)).toBe(true);
      p.structure = st;
      expect(sitesOf().length, st).toBeGreaterThan(0);
    }
    p.structure = 'road';
    expect(sitesOf()).toEqual([]);
    // the secondary tile of a multi-tile port does not repeat the marks
    p.structure = 'cargo_seaport';
    p.multiTileOrigin = { x: PX - 1, y: PY };
    p.multiTileSize = { w: 2, h: 2 };
    expect(sitesOf()).toEqual([]);
    p.multiTileOrigin = null;
    p.multiTileSize = null;
    // and the entry point stays silent for non-harbour tiles
    const ctx = ctxFor(world, buildMesh(), 0, 0);
    emitInfraLighting(ctx, 5, 5, world.tiles[5][5]);
    expect(verts(ctx.batches)).toBe(0);
  });

  it('buoy geometry: finite, z-fight free, tagged for the GPU blink, nothing per buoy at runtime', () => {
    paintHarbour('E');
    const sites = sitesOf();
    const ctx = ctxFor(world, buildMesh(), Math.floor(PX / CHUNK), Math.floor(PY / CHUNK));
    for (const s of sites) emitBuoyGeometry(ctx, s);
    const bats = flat(ctx.batches);
    assertFinite(bats, 'buoys');
    expect(coplanarHits(bats, COPLANAR_STRICT)).toBe(0);
    // every lit vertex is a buoy-band tag that decodes to a real pattern and phase
    let tagged = 0;
    for (const g of bats) {
      for (let i = 0; i < g.emis.length; i++) {
        const e = g.emis[i];
        if (e === 0) continue;
        expect(isBuoyEmis(e), `emis ${e}`).toBe(true);
        const d = decodeBuoyTag(e);
        expect(d.pattern).toBeGreaterThanOrEqual(0);
        expect(d.pattern).toBeLessThan(BUOY_PATTERN_COUNT);
        tagged++;
      }
    }
    expect(tagged).toBeGreaterThan(0);
    // every buoy lies on its own tile of water, above the sea surface, within a few centimetres of the tile
    for (const g of bats) {
      for (let i = 0; i < g.pos.length; i += 3) {
        expect(g.pos[i + 1]).toBeGreaterThan(-0.1);
        expect(g.pos[i + 1]).toBeLessThan(0.4);
      }
    }
  });

  it('chunk build: marks arrive in the existing solid and emissive batches (draw calls +0 to +1 per port chunk)', () => {
    paintHarbour('E');
    const cx = Math.floor(PX / CHUNK);
    const cy = Math.floor(PY / CHUNK);
    const ctx = ctxFor(world, buildMesh(), cx, cy);
    buildRoadsChunk(ctx);
    assertFinite(flat(ctx.batches), 'harbour chunk');
    const tags = emisVerts(flat(ctx.batches), isBuoyEmis);
    const perBuoy = (() => {
      const c2 = ctxFor(world, buildMesh(), cx, cy);
      emitBuoyGeometry(c2, sitesOf()[0]);
      return emisVerts(flat(c2.batches), isBuoyEmis);
    })();
    expect(perBuoy).toBeGreaterThan(0);
    expect(tags).toBe(perBuoy * sitesOf().length);
    expect(Object.keys(ctx.batches).sort()).toEqual(Object.keys(makeBatches()).sort());
    // loose probe on the whole port chunk: buoys add no overlap of their own
    const withBuoys = coplanarHits(flat(ctx.batches), COPLANAR_LOOSE);
    const c3 = ctxFor(world, buildMesh(), cx, cy);
    const dock = world.tiles[PY][PX];
    dock.structure = 'none';
    buildRoadsChunk(c3);
    dock.structure = 'dock';
    expect(withBuoys).toBeLessThanOrEqual(coplanarHits(flat(c3.batches), COPLANAR_LOOSE));
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
describe('geometry budget (estimate for the doc, not a browser measurement)', () => {
  it('reports triangle counts of one gantry, one buoy pair and one LED edge', () => {
    const mesh = buildMesh();
    const tri = (b: ChunkBatches): number => verts(b) / 3;
    const g = (site: GantrySite): number => {
      const ctx = { ...ctxFor(world, mesh, 3, 5), batches: makeBatches() };
      emitGantryGeometry(ctx, site, 0.6, true);
      return tri(ctx.batches);
    };
    const surface = g({ tx: 50, ty: 80, axis: 'EW', kind: 'surface', halfSpan: 0.5, cx: 50.18, cz: 80.5 });
    const viaduct = g({ tx: 70, ty: 105, axis: 'NS', kind: 'viaduct', halfSpan: 0.94, cx: 71, cz: 105.18 });
    const buoy = (colour: 'red' | 'green' | 'fairway'): number => {
      const ctx = { ...ctxFor(world, mesh, 3, 5), batches: makeBatches() };
      emitBuoyGeometry(ctx, { x: 50.5, z: 80.5, colour, pattern: 0, phase: 3, portX: 0, portY: 0 });
      return tri(ctx.batches);
    };
    const counts = { surfaceGantry: surface, viaductGantry: viaduct, redBuoy: buoy('red'), greenBuoy: buoy('green'), fairwayBuoy: buoy('fairway') };
    // eslint-disable-next-line no-console
    console.info('infra lighting triangles:', counts);
    for (const v of Object.values(counts)) {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(600);
    }
  });
});
