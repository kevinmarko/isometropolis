import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { BUILDING_BUILDERS, STRUCTURE_COVERAGE, buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { BEACH_PROP_CAP, beachPropCount, emitBeachLife, planBeachLife, type BeachZone } from '../render3d/buildings/beachLife.ts';
import { Frame, rgb, type Batches, type Lot } from '../render3d/buildings/kit.ts';
import { BEAM_DOWN_CUTOFF, FERRIS_FAR_COL, FERRIS_WHEEL_COL, WATERFRONT_BUILDERS, beam } from '../render3d/buildings/waterfrontBuildings.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import { ELEV_UNIT, WATER_Y } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { WorldState } from '../sim/engine.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import type { Season, StructureType, Tile } from '../types.ts';
import { OX, OY, build, countDegenerate, ctxFor, findCoplanarOverlaps, hasColour, maxEmis, place, resetTile } from './helpers/render3dProbe.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

type WaterfrontType = 'shore_boardwalk' | 'arcade_pier' | 'marina_berth' | 'yacht_club';
const TYPES: readonly WaterfrontType[] = ['shore_boardwalk', 'arcade_pier', 'marina_berth', 'yacht_club'];
const OVER_WATER: readonly WaterfrontType[] = ['arcade_pier', 'marina_berth'];
/** Which cells of a 2-cell footprint stand in shallow water ('none' = all land with the sea just beyond). */
type WaterMode = 'none' | 'first' | 'second' | 'both';
const ROTS = [0, 1, 2, 3] as const;
const LAND_TOP = ELEV_UNIT; // world y of an elevation-1 tile
/** The iso camera looks down at a fixed 30 degrees, so only faces with ny <= -cos(30 deg) = -0.866 are never seen. */
const HIDDEN_LIMIT = -Math.cos(Math.PI / 6);

const world = new WorldState();
const mesh = new TerrainMeshCache();

/** Every tile of the 16x16 chunk the probes build (chunk 1,1) back to flat grass, nothing built. */
function resetPatch(w: WorldState): void {
  for (let y = 16; y < 32; y++) for (let x = 16; x < 32; x++) resetTile(w.tiles[y][x]);
  w.districts = [];
}

interface Cell {
  x: number;
  y: number;
  water: boolean;
}

/** Lays out a flat patch, a sea on the chosen side of the footprint, and the piece's tiles (origin at OX, OY). */
function setup(st: WaterfrontType, rot: 0 | 1 | 2 | 3, mode: WaterMode, powered = true, hp?: number, patch?: (t: Tile) => void): { cells: Cell[]; w: number; h: number } {
  resetPatch(world);
  const dims = getFixedMultiTileDims(st, rot) ?? { w: 1, h: 1 };
  const alongX = dims.w >= dims.h;
  const n = dims.w * dims.h;
  const cells: Cell[] = [];
  for (let k = 0; k < n; k++) cells.push({ x: OX + (alongX ? k : 0), y: OY + (alongX ? 0 : k), water: false });
  if (n === 1) {
    // the 1x1 boardwalk: a sea one tile away on the +y side
    for (let x = OX - 6; x <= OX + 6; x++) for (let y = OY + 1; y <= OY + 6; y++) wet(x, y);
    cells[0].water = false;
  } else {
    const axis = (c: { x: number; y: number }): number => (alongX ? c.x : c.y);
    const first = axis(cells[0]), second = axis(cells[1]);
    for (let x = OX - 6; x <= OX + 6; x++) {
      for (let y = OY - 6; y <= OY + 6; y++) {
        const a = alongX ? x : y;
        const sea =
          mode === 'second' ? a >= second :
          mode === 'first' ? a <= first :
          mode === 'both' ? a >= first - 0 && a <= second + 3 :
          a >= second + 1; // 'none': land cells, sea beyond
        if (sea) wet(x, y);
      }
    }
    if (mode === 'second') cells[1].water = true;
    if (mode === 'first') cells[0].water = true;
    if (mode === 'both') cells.forEach((c) => (c.water = true));
  }
  for (const c of cells) {
    const t = world.tiles[c.y][c.x];
    t.structure = st as StructureType;
    t.powered = powered;
    t.missingUtility = powered ? 'none' : 'power';
    t.maxHp = STRUCTURE_DEFS[st].maxHp;
    t.hp = hp ?? t.maxHp;
    t.buildingRot = rot;
    t.structureEra = 3;
    t.multiTileOrigin = n > 1 ? { x: OX, y: OY } : null;
    t.multiTileSize = n > 1 ? { ...dims } : null;
    // resetTile leaves these alone, so a wrecked variant must not leak into the next setup
    t.vacantSince = undefined;
    t.onFire = 0;
    patch?.(t);
  }
  return { cells, ...dims };
}

function wet(x: number, y: number): void {
  const t = world.tiles[y][x];
  t.terrain = 'water';
  t.elevation = 0;
}

function core(b: ChunkBatches): GeoBatch[] {
  return [b.solid, b.emissive, b.glass, b.metal];
}

function triCount(b: ChunkBatches): number {
  let n = 0;
  for (const bat of core(b)) n += bat.pos.length / 9;
  return n;
}

function buildSeason(season: Season, lod = false): ChunkBatches {
  world.markAllRenderDirty();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const ctx = ctxFor(world, mesh, 1, 1);
  ctx.season = season;
  if (lod) for (const bat of core(ctx.batches)) bat.enableLod();
  buildBuildingsChunk(ctx);
  return ctx.batches;
}

function sig(b: ChunkBatches): string {
  let h = 0;
  let n = 0;
  for (const bat of core(b)) {
    for (let i = 0; i < bat.pos.length; i++) h = (h * 31 + Math.round(bat.pos[i] * 1e4)) | 0;
    n += bat.pos.length;
  }
  return `${n}:${h}`;
}

/** Civic dock-marina triangle count (the dock alone, homes and a park beside it make it a leisure marina), median of 5 sites. */
function marinaMedian(): number {
  const counts: number[] = [];
  for (const dx of [0, 3, 6, 9, 11]) {
    resetPatch(world);
    for (let x = OX - 6; x <= OX + 12; x++) for (let y = OY + 1; y <= OY + 6; y++) wet(x, y);
    world.tiles[OY - 1][OX + dx].structure = 'road';
    place(world, OX + dx, OY, 'dock', 4, true);
    place(world, OX + dx - 1, OY, 'house', 4, true);
    place(world, OX + dx + 2, OY - 1, 'park', 4, true);
    const withMarina = triCount(build(world, mesh));
    world.tiles[OY][OX + dx].structure = 'none';
    counts.push(withMarina - triCount(build(world, mesh)));
  }
  counts.sort((a, b) => a - b);
  return counts[Math.floor(counts.length / 2)];
}

interface Tri {
  p: [number, number, number][];
  ny: number;
}

function tris(b: ChunkBatches): Tri[] {
  const out: Tri[] = [];
  for (const bat of core(b)) {
    for (let i = 0; i < bat.pos.length; i += 9) {
      out.push({
        p: [
          [bat.pos[i], bat.pos[i + 1], bat.pos[i + 2]],
          [bat.pos[i + 3], bat.pos[i + 4], bat.pos[i + 5]],
          [bat.pos[i + 6], bat.pos[i + 7], bat.pos[i + 8]],
        ],
        ny: bat.nor[i + 1],
      });
    }
  }
  return out;
}

const inCell = (x: number, z: number, c: Cell, tol = 0.03): boolean => x >= c.x - tol && x <= c.x + 1 + tol && z >= c.y - tol && z <= c.y + 1 + tol;
const cellsFor = (c: { cells: Cell[]; w: number; h: number }): { x0: number; x1: number; z0: number; z1: number } => ({ x0: OX, x1: OX + c.w, z0: OY, z1: OY + c.h });

describe('waterfront 3D builders: routing, determinism and geometry hygiene', () => {
  it('are routed to the real builders', () => {
    for (const st of TYPES) {
      expect(STRUCTURE_COVERAGE[st]).toBe('building');
      expect(BUILDING_BUILDERS[st]).toBe(WATERFRONT_BUILDERS[st]);
    }
  });

  it('are deterministic, non-empty, finite, in-footprint, overlap-free and free of degenerate triangles in all 4 rotations', () => {
    for (const st of TYPES) {
      for (const rot of ROTS) {
        for (const mode of (OVER_WATER.includes(st) ? ['first', 'second', 'both', 'none'] : ['none']) as WaterMode[]) {
          const c = setup(st, rot, mode);
          const a = build(world, mesh);
          const label = `${st} rot ${rot} ${mode}`;
          expect(triCount(a), label).toBeGreaterThan(60);
          const box = cellsFor(c);
          for (const bat of core(a)) {
            for (let i = 0; i < bat.pos.length; i += 3) {
              const x = bat.pos[i], y = bat.pos[i + 1], z = bat.pos[i + 2];
              expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), label).toBe(true);
              // only the piece's own tiles are built here (the patch holds no other structure)
              expect(x, label).toBeGreaterThanOrEqual(box.x0 - 0.02);
              expect(x, label).toBeLessThanOrEqual(box.x1 + 0.02);
              expect(z, label).toBeGreaterThanOrEqual(box.z0 - 0.02);
              expect(z, label).toBeLessThanOrEqual(box.z1 + 0.02);
            }
            expect(countDegenerate(bat), label).toBe(0);
          }
          expect(findCoplanarOverlaps(core(a)), label).toEqual([]);
          const sigA = sig(a);
          setup(st, rot, mode);
          expect(sig(build(world, mesh)), `${label} deterministic`).toBe(sigA);
        }
      }
    }
  }, SIM_TEST_TIMEOUT_MS);

  it('pier geometry reaches over water tiles only (no triangles over land beyond the apron)', () => {
    for (const st of OVER_WATER) {
      for (const rot of ROTS) {
        for (const mode of ['first', 'second', 'both', 'none'] as WaterMode[]) {
          const c = setup(st, rot, mode);
          const t = tris(build(world, mesh));
          const label = `${st} rot ${rot} ${mode}`;
          const water = c.cells.filter((cell) => cell.water);
          let lowest = Infinity;
          for (const tri of t) {
            for (const [x, y, z] of tri.p) {
              lowest = Math.min(lowest, y);
              if (y < LAND_TOP - 0.004) {
                // anything below the shore's surface (pilings, floats, hulls) must be inside a water tile
                expect(water.some((cell) => inCell(x, z, cell)), `${label}: vertex (${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}) is under land`).toBe(true);
              }
            }
          }
          if (water.length === 0) {
            expect(lowest, label).toBeGreaterThanOrEqual(LAND_TOP - 0.004);
            continue;
          }
          // nothing goes through the seabed (sand sits about 0.14 under the surface)
          expect(lowest, label).toBeGreaterThan(WATER_Y - 0.22);
          if (st === 'arcade_pier') {
            // pilings stand on the seabed under the deck, and the deck is level with the shore
            expect(lowest, `${label} pilings reach the seabed`).toBeLessThan(WATER_Y - 0.12);
            for (const cell of water) {
              let deck = 0;
              for (const tri of t) {
                const cx = (tri.p[0][0] + tri.p[1][0] + tri.p[2][0]) / 3, cz = (tri.p[0][2] + tri.p[1][2] + tri.p[2][2]) / 3;
                const cy = (tri.p[0][1] + tri.p[1][1] + tri.p[2][1]) / 3;
                if (tri.ny > 0.9 && inCell(cx, cz, cell, 0) && cy > LAND_TOP + 0.004 && cy < LAND_TOP + 0.05) {
                  const [a, b, d] = tri.p;
                  deck += Math.abs((b[0] - a[0]) * (d[2] - a[2]) - (d[0] - a[0]) * (b[2] - a[2])) / 2;
                }
              }
              expect(deck, `${label} deck over water tile (${cell.x}, ${cell.y})`).toBeGreaterThan(0.3);
            }
          } else {
            // a berth: the pontoon floats on the water surface (top a few hundredths above it)
            let float = 0;
            for (const tri of t) {
              const cx = (tri.p[0][0] + tri.p[1][0] + tri.p[2][0]) / 3, cz = (tri.p[0][2] + tri.p[1][2] + tri.p[2][2]) / 3;
              const cy = (tri.p[0][1] + tri.p[1][1] + tri.p[2][1]) / 3;
              if (tri.ny > 0.9 && water.some((cell) => inCell(cx, cz, cell, 0)) && cy > WATER_Y + 0.015 && cy < WATER_Y + 0.07) {
                const [a, b, d] = tri.p;
                float += Math.abs((b[0] - a[0]) * (d[2] - a[2]) - (d[0] - a[0]) * (b[2] - a[2])) / 2;
              }
            }
            if (mode !== 'none') expect(float, `${label} floating pontoon area`).toBeGreaterThan(0.04);
          }
        }
      }
    }
  });
});

describe('waterfront 3D builders: night glow', () => {
  /** Every way a piece can be dark: no power, wrecked (hp 10 still leaves lit 0.2), or vacant. */
  const DARK: Array<{ name: string; powered: boolean; hp?: number; patch?: (t: Tile) => void }> = [
    { name: 'unpowered', powered: false },
    { name: 'damaged', powered: true, hp: 10 },
    { name: 'damaged and unpowered', powered: false, hp: 10 },
    { name: 'abandoned', powered: true, patch: (t) => { t.vacantSince = 1; } },
  ];
  const BURN = (t: Tile): void => { t.onFire = 5; };
  /** Emissive triangles over the core and both LOD children. */
  const emisTris = (b: ChunkBatches): number => [b.emissive, b.emissive.lodNear, b.emissive.lodFar].reduce((n, bat) => n + (bat ? bat.pos.length / 9 : 0), 0);
  const modeFor = (st: WaterfrontType): WaterMode => (OVER_WATER.includes(st) ? 'second' : 'none');

  it('arcade emissive only when lit', () => {
    for (const rot of ROTS) {
      setup('arcade_pier', rot, 'second', true);
      expect(maxEmis(build(world, mesh)), `arcade rot ${rot} powered`).toBeGreaterThan(0.5);
      for (const d of DARK) {
        setup('arcade_pier', rot, 'second', d.powered, d.hp, d.patch);
        expect(maxEmis(build(world, mesh)), `arcade rot ${rot} ${d.name}`).toBe(0);
      }
    }
  });

  it('berth lamps, club mast light and boardwalk lamps glow only when lit', () => {
    for (const st of TYPES) {
      for (const rot of [0, 1, 2, 3] as const) {
        setup(st, rot, modeFor(st), true);
        expect(maxEmis(build(world, mesh)), `${st} rot ${rot} powered`).toBeGreaterThan(0.5);
        for (const d of DARK) {
          setup(st, rot, modeFor(st), d.powered, d.hp, d.patch);
          expect(maxEmis(build(world, mesh)), `${st} rot ${rot} ${d.name}`).toBe(0);
        }
      }
    }
  });

  it('a burning piece glows no more than the same piece without power (the fire\'s own embers are the game\'s, not the builder\'s)', () => {
    for (const st of TYPES) {
      for (const rot of ROTS) {
        setup(st, rot, modeFor(st), true, undefined, BURN);
        const withPower = emisTris(buildSeason('Summer', true));
        setup(st, rot, modeFor(st), false, undefined, BURN);
        const without = emisTris(buildSeason('Summer', true));
        expect(withPower, `${st} rot ${rot} burning`).toBe(without);
      }
    }
  });

  it('a burning arcade pier or marina berth draws no ember cubes over its open water (the others do)', () => {
    // buildings3d adds fireAccents (orange / yellow emissive cubes at lot height) for a burning lot, except for these two
    const EMBERS = [rgb('#f97316'), rgb('#fde047')];
    for (const rot of ROTS) {
      for (const st of TYPES) {
        setup(st, rot, modeFor(st), true, undefined, BURN);
        const b = buildSeason('Summer', true);
        const found = EMBERS.some((c) => [b.emissive, b.emissive.lodNear!, b.emissive.lodFar!].some((bat) => hasColour(bat, c)));
        expect(found, `${st} rot ${rot} burning`).toBe(!OVER_WATER.includes(st));
      }
    }
  });

  it('a dark piece has no glow in the far and near levels of detail either', () => {
    for (const st of TYPES) {
      for (const d of DARK) {
        setup(st, 0, modeFor(st), d.powered, d.hp, d.patch);
        const b = buildSeason('Summer', true);
        for (const bat of [b.emissive, b.emissive.lodNear!, b.emissive.lodFar!]) {
          let m = 0;
          for (const e of bat.emis) m = Math.max(m, e);
          expect(m, `${st} ${d.name}`).toBe(0);
        }
      }
    }
  });
});

describe('waterfront 3D builders: level of detail', () => {
  it('Ferris wheel is detail() (absent in far LOD)', () => {
    setup('arcade_pier', 0, 'second');
    const b = buildSeason('Summer', true);
    expect(hasColour(b.metal.lodNear!, FERRIS_WHEEL_COL), 'wheel in the near LOD').toBe(true);
    expect(hasColour(b.metal, FERRIS_WHEEL_COL), 'wheel not in the always-drawn core').toBe(false);
    expect(hasColour(b.metal.lodFar!, FERRIS_WHEEL_COL), 'wheel not in the far LOD').toBe(false);
    // the far view keeps a cheap stand-in so the pier does not lose its skyline
    expect(hasColour(b.metal.lodFar!, FERRIS_FAR_COL), 'far stand-in').toBe(true);
    expect(hasColour(b.metal, FERRIS_FAR_COL)).toBe(false);
    expect(hasColour(b.metal.lodNear!, FERRIS_FAR_COL)).toBe(false);
  });

  it('beam bars: every side looks away from the bar, and only the hidden underside is dropped', () => {
    const b: Batches = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
    const f = new Frame(b, 0, 0, 0, 0);
    const bars: Array<[[number, number, number], [number, number, number]]> = [
      [[-0.3, 0.2, 0.1], [0.3, 0.2, 0.1]], // level, along u
      [[0.1, 0.2, -0.3], [0.1, 0.2, 0.3]], // level, along v
      [[0, 0.1, 0], [0, 0.5, 0]], // upright
      [[0, 0.4, 0], [0.3, 0.1, 0.2]], // sloping down
      [[0, 0.1, 0], [-0.2, 0.4, 0.3]], // sloping up
      [[0.1, 0.1, 0.1], [0.4, 0.45, 0.1]], // wheel spoke, 45 degrees
    ];
    for (const [a, c] of bars) {
      const before = b.m.pos.length;
      beam(f, b.m, a, c, 0.02, [1, 1, 1]);
      expect(b.m.pos.length - before, 'a bar draws 6 or 8 triangles (a downward side is dropped)').toBeGreaterThanOrEqual(6 * 9);
      const axis = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const len = Math.hypot(...axis);
      for (let i = before; i < b.m.pos.length; i += 9) {
        // from the nearest point on the bar's axis out to the triangle's centroid
        const ctr = [0, 1, 2].map((k) => (b.m.pos[i + k] + b.m.pos[i + 3 + k] + b.m.pos[i + 6 + k]) / 3);
        const rel = [ctr[0] - a[0], ctr[1] - a[1], ctr[2] - a[2]];
        const along = (rel[0] * axis[0] + rel[1] * axis[1] + rel[2] * axis[2]) / (len * len);
        const out = [rel[0] - axis[0] * along, rel[1] - axis[1] * along, rel[2] - axis[2] * along];
        const n = [b.m.nor[i], b.m.nor[i + 1], b.m.nor[i + 2]];
        expect(out[0] * n[0] + out[1] * n[1] + out[2] * n[2], 'faces away from the axis').toBeGreaterThan(0.005);
        expect(n[1], 'only hidden undersides are dropped').toBeGreaterThanOrEqual(BEAM_DOWN_CUTOFF - 1e-6);
      }
    }
  });

  it('the Ferris wheel is made of bars (rim, spokes and legs) in the near level of detail', () => {
    setup('arcade_pier', 0, 'second');
    const m = buildSeason('Summer', true).metal.lodNear!;
    let n = 0;
    for (let i = 0; i < m.pos.length; i += 9) {
      if (Math.abs(m.col[i] - FERRIS_WHEEL_COL[0]) < 1e-4 && Math.abs(m.col[i + 1] - FERRIS_WHEEL_COL[1]) < 1e-4 && Math.abs(m.col[i + 2] - FERRIS_WHEEL_COL[2]) < 1e-4) n++;
    }
    expect(n, 'wheel triangles').toBeGreaterThanOrEqual(20 * 6);
  });

  it('no triangle faces down past the camera\'s hidden limit (ny < -cos 30deg - 0.05) in any level of detail, and beams only drop truly hidden sides', () => {
    // a future loosening of the beam cutoff (to -0.8, say) would drop faces the camera can see
    expect(BEAM_DOWN_CUTOFF).toBeLessThanOrEqual(HIDDEN_LIMIT);
    for (const st of TYPES) {
      for (const rot of ROTS) {
        for (const mode of (OVER_WATER.includes(st) ? ['first', 'second', 'both', 'none'] : ['none']) as WaterMode[]) {
          setup(st, rot, mode);
          const b = buildSeason('Summer', true);
          for (const root of core(b)) {
            for (const bat of [root, root.lodNear!, root.lodFar!]) {
              for (let i = 0; i < bat.pos.length; i += 9) {
                if (bat.nor[i + 1] < HIDDEN_LIMIT - 0.05) {
                  expect.fail(`${st} rot ${rot} ${mode}: a triangle at (${bat.pos[i].toFixed(2)}, ${bat.pos[i + 1].toFixed(2)}, ${bat.pos[i + 2].toFixed(2)}) faces down (ny ${bat.nor[i + 1].toFixed(2)})`);
                }
              }
            }
          }
        }
      }
    }
  });

  it('the far level of detail draws a fraction of the near level\'s triangles (boardwalk <= 35%, the others <= 55%)', () => {
    for (const st of TYPES) {
      for (const rot of ROTS) {
        for (const mode of (OVER_WATER.includes(st) ? ['first', 'second', 'both', 'none'] : ['none']) as WaterMode[]) {
          setup(st, rot, mode);
          const b = buildSeason('Summer', true);
          let near = 0, far = 0;
          for (const root of core(b)) {
            near += (root.pos.length + root.lodNear!.pos.length) / 9;
            far += (root.pos.length + root.lodFar!.pos.length) / 9;
          }
          expect(far, `${st} rot ${rot} ${mode}: far ${Math.round(far)} of near ${Math.round(near)}`).toBeLessThanOrEqual(near * (st === 'shore_boardwalk' ? 0.35 : 0.55));
          expect(far, `${st} keeps a silhouette in the far view`).toBeGreaterThan(50);
        }
      }
    }
  });

  it('triangles per piece <= the marina\'s (civic.ts) median + 25%', () => {
    const median = marinaMedian();
    expect(median).toBeGreaterThan(500);
    const limit = median * 1.25;
    const found: Record<string, number> = {};
    for (const st of TYPES) {
      for (const rot of ROTS) {
        for (const mode of (OVER_WATER.includes(st) ? ['first', 'second', 'both', 'none'] : ['none']) as WaterMode[]) {
          setup(st, rot, mode);
          const n = triCount(build(world, mesh));
          found[`${st}:${rot}:${mode}`] = n;
          expect(n, `${st} rot ${rot} ${mode} (${n} vs limit ${Math.round(limit)})`).toBeLessThanOrEqual(limit);
        }
      }
    }
    // each piece is a real design, not a slab: a good share of the marina's weight in its normal setting
    for (const st of TYPES) {
      const typical = found[`${st}:0:${OVER_WATER.includes(st) ? 'second' : 'none'}`];
      expect(typical, `${st} typical`).toBeGreaterThanOrEqual(median * (st === 'shore_boardwalk' ? 0.3 : 0.6));
    }
  });

  it('boardwalk planks run out to a connected neighbour on its seaward side', () => {
    const plankTops = (neighbour: boolean): number => {
      resetPatch(world);
      for (let x = OX - 6; x <= OX + 6; x++) for (let y = OY + 1; y <= OY + 6; y++) wet(x, y);
      const t = world.tiles[OY][OX];
      t.structure = 'shore_boardwalk';
      t.structureEra = 3;
      t.powered = true;
      if (neighbour) world.tiles[OY + 1][OX].structure = 'marina_berth';
      const b = buildSeason('Summer');
      let maxZ = -Infinity;
      for (const tri of tris(b)) {
        const cz = (tri.p[0][2] + tri.p[1][2] + tri.p[2][2]) / 3;
        const cx = (tri.p[0][0] + tri.p[1][0] + tri.p[2][0]) / 3;
        if (cx < OX || cx > OX + 1 || cz > OY + 1) continue;
        const cy = (tri.p[0][1] + tri.p[1][1] + tri.p[2][1]) / 3 - LAND_TOP;
        if (tri.ny > 0.9 && cy > 0.0255 && cy < 0.0265) for (const [, , z] of tri.p) maxZ = Math.max(maxZ, z);
      }
      return maxZ;
    };
    expect(plankTops(false)).toBeLessThan(OY + 0.8);
    expect(plankTops(true)).toBeGreaterThan(OY + 0.95);
  });
});

describe('beach life', () => {
  const zone: BeachZone = { u0: -0.9, u1: 0.9, v0: 0.1, v1: 0.46 };
  const fakeLot = (season: string): Lot =>
    ({ season, abandoned: false, damaged: false, scorched: false, tx: 7, ty: 9, w: 2, h: 1, tiles: [] }) as unknown as Lot;
  const frameWithLod = (): { f: Frame; b: Batches } => {
    const b: Batches = { s: new GeoBatch().enableLod(), e: new GeoBatch().enableLod(), g: new GeoBatch().enableLod(), m: new GeoBatch().enableLod() };
    return { f: new Frame(b, 0, 0, 0, 0), b };
  };
  const frameFlat = (): { f: Frame; b: Batches } => {
    const b: Batches = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
    return { f: new Frame(b, 0, 0, 0, 0), b };
  };
  const trisOf = (b: Batches): number => (b.s.pos.length + b.e.pos.length + b.g.pos.length + b.m.pos.length) / 9;

  it('summer emits umbrellas, towels and lifeguard stand props; winter emits none', () => {
    const kinds = new Set(planBeachLife('Summer', 20, zone, 11).map((p) => p.kind));
    expect([...kinds].sort()).toEqual(['lifeguard', 'lounger', 'sandcastle', 'towel', 'umbrella', 'volleyball']);
    for (const season of ['Winter', 'Spring', 'Autumn']) expect(planBeachLife(season, 20, zone, 11), season).toEqual([]);
    const summer = frameFlat();
    emitBeachLife(summer.f, fakeLot('Summer'), 20, zone);
    expect(trisOf(summer.b)).toBeGreaterThan(200);
    const winter = frameFlat();
    emitBeachLife(winter.f, fakeLot('Winter'), 20, zone);
    expect(trisOf(winter.b)).toBe(0);
    // props are paint on the sand: nothing glows
    expect(summer.b.s.emis.every((e) => e === 0)).toBe(true);
  });

  it('prop count scales with sand tiles and is capped at 24 per lot', () => {
    const counts = [0, 1, 2, 4, 8, 16, 40, 500].map((n) => planBeachLife('Summer', n, zone, 3).length);
    expect(counts[0]).toBe(0);
    for (let i = 1; i < counts.length; i++) expect(counts[i], `sand step ${i}`).toBeGreaterThanOrEqual(counts[i - 1]);
    expect(counts[2]).toBeLessThan(counts[4]);
    expect(counts[4]).toBeLessThan(counts[5]);
    expect(Math.max(...counts)).toBe(BEACH_PROP_CAP);
    expect(BEACH_PROP_CAP).toBe(24);
    expect(beachPropCount(10_000)).toBe(24);
    expect(beachPropCount(0)).toBe(0);
    // geometry follows the plan, and the cap holds in what is drawn
    const t = (n: number): number => {
      const x = frameFlat();
      emitBeachLife(x.f, fakeLot('Summer'), n, zone);
      return trisOf(x.b);
    };
    expect(t(2)).toBeLessThan(t(8));
    expect(t(8)).toBeLessThan(t(16));
    expect(t(16)).toBe(t(500));
  });

  it('a damaged, abandoned or burning lot draws no beach props', () => {
    for (const bad of ['abandoned', 'damaged', 'scorched'] as const) {
      const x = frameFlat();
      emitBeachLife(x.f, { ...fakeLot('Summer'), [bad]: true } as Lot, 40, zone);
      expect(trisOf(x.b), bad).toBe(0);
    }
    const ok = frameFlat();
    emitBeachLife(ok.f, fakeLot('Summer'), 40, zone);
    expect(trisOf(ok.b)).toBeGreaterThan(200);
  });

  it('all props are detail()', () => {
    const x = frameWithLod();
    emitBeachLife(x.f, fakeLot('Summer'), 40, zone);
    for (const bat of [x.b.s, x.b.e, x.b.g, x.b.m]) {
      expect(bat.pos.length, 'nothing in the always-drawn core').toBe(0);
      expect(bat.lodFar!.pos.length, 'nothing in the far LOD').toBe(0);
    }
    expect(x.b.s.lodNear!.pos.length).toBeGreaterThan(0);
    expect(x.b.m.lodNear!.pos.length).toBeGreaterThan(0);
  });

  it('a boardwalk gets summer props from the sand around it, and none in autumn', () => {
    setup('shore_boardwalk', 0, 'none');
    for (let x = OX - 2; x <= OX + 2; x++) for (let y = OY - 2; y <= OY; y++) world.tiles[y][x].terrain = 'sand';
    const summer = triCount(buildSeason('Summer'));
    const autumn = triCount(buildSeason('Autumn'));
    expect(summer).toBeGreaterThan(autumn + 100);
    // a wrecked, vacant or burning boardwalk looks the same in summer as in autumn: no towels on a closed beach
    for (const [name, powered, hp, patch] of [
      ['damaged', true, 10, undefined],
      ['abandoned', true, undefined, (t: Tile) => { t.vacantSince = 1; }],
      ['scorched', true, undefined, (t: Tile) => { t.onFire = 5; }],
    ] as Array<[string, boolean, number | undefined, ((t: Tile) => void) | undefined]>) {
      setup('shore_boardwalk', 0, 'none', powered, hp, patch);
      for (let x = OX - 2; x <= OX + 2; x++) for (let y = OY - 2; y <= OY; y++) world.tiles[y][x].terrain = 'sand';
      expect(triCount(buildSeason('Summer')), name).toBe(triCount(buildSeason('Autumn')));
    }
  });
});
