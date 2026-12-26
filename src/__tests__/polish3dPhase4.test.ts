/**
 * Phase 4 3D Polish verification:
 *  1. Deterministic per-tile grass-tuft thinning (`planGrassTufts` / `thinByPriority`):
 *     monotonic stability under tile edits (zero reshuffling of unmodified tiles),
 *     strict chunk & 8-slice triangle cap adherence, and zero degenerate triangles.
 *  2. Night `floodWash` across every real-world `town_hall` design, every base `town_hall`
 *     variant/era, and every `wonder` / mega-wonder variant:
 *     subtle wash band (`[0.02, 0.12)`), zero neon-flicker band `[0.90, 2.0]` architectural
 *     or beacon tags, strictly zero emissive vertices when dark (`lit = 0`), abandoned,
 *     damaged, or scorched (even with `lit = 1`), and zero coplanar/degenerate regressions.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CIVIC_BUILDERS } from '../render3d/buildings/civic.ts';
import { setCivicVariantOverride } from '../render3d/buildings/civicKit.ts';
import { Frame, Lot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { REAL_WORLD_DESIGNS } from '../render3d/buildings/realWorld/index.ts';
import { WONDER_BUILDERS, type WonderStructureType } from '../render3d/buildings/wonders.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import type { PerfAB } from '../render3d/perf/perfFlags.ts';
import { isSmokeEmis } from '../render3d/smoke.ts';
import {
  TUFT_CHUNK_TRI_CAP,
  TUFT_MAX_PER_TILE,
  TUFT_TRIS,
  emitGrassTuft,
  planGrassTufts,
  thinByPriority,
  type TuftPlan,
} from '../render3d/vegetation3d.ts';
import { getFixedMultiTileDims } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import type { StructureType, Tile } from '../types.ts';
import { countDegenerate, ctxFor, findCoplanarOverlaps, resetTile } from './helpers/render3dProbe.ts';

const MAX_TUFTS_PER_CHUNK = Math.floor(TUFT_CHUNK_TRI_CAP / TUFT_TRIS);
const BRAZIER_FLAME = rgb('#ff8a24');

function setFlood(on: boolean | undefined): void {
  (globalThis as { __perfAB?: PerfAB }).__perfAB = on === undefined ? undefined : { floodWash: on };
}

function tuftIdKey(p: TuftPlan): string {
  return `${p.x.toFixed(6)},${p.z.toFixed(6)},${p.h.toFixed(6)},${p.r.toFixed(6)},${p.rot.toFixed(6)}`;
}

function tuftFullKey(p: TuftPlan): string {
  return `${tuftIdKey(p)},${p.y.toFixed(6)}`;
}

function makeFertileChunkWorld(seed: number): { world: WorldState; mesh: TerrainMeshCache } {
  const world = new WorldState('living_pantheon', seed, false, { rivals: false });
  world.getSnowyWinter = () => false;
  // Reset chunk (1,1) [16..31] plus SHORE_HALO margin so coastal beach-ramp corners never interfere with inland edits
  for (let y = 6; y < 42; y++) {
    for (let x = 6; x < 42; x++) {
      resetTile(world.tiles[y][x]);
      world.tiles[y][x].terrain = 'fertile';
      world.tiles[y][x].elevation = 1;
    }
  }
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  return { world, mesh };
}

afterEach(() => {
  setFlood(undefined);
  setCivicVariantOverride(null);
});

describe('Phase 4 3D polish: deterministic per-tile grass-tuft thinning', () => {
  it('thinByPriority preserves exact order, obeys cap, handles ties, and is monotonically stable under deletion', () => {
    const n = 500;
    const items = Array.from({ length: n }, (_, i) => i);
    const prios = items.map((i) => hash01(i % 16, Math.floor(i / 16), 991) + i * 2 ** -52);
    const keptBefore = thinByPriority(items, prios, 200);
    expect(keptBefore.length).toBe(200);
    for (let i = 1; i < keptBefore.length; i++) {
      expect(keptBefore[i]).toBeGreaterThan(keptBefore[i - 1]);
    }

    // Delete 37 items scattered through the list: 100% of surviving unmodified items must remain
    const deleted = new Set<number>([0, 3, 17, 42, 99, 100, 101, 250, 333, 499]);
    for (let i = 200; i < 227; i++) deleted.add(i);
    const remItems: number[] = [];
    const remPrios: number[] = [];
    for (let i = 0; i < n; i++) {
      if (deleted.has(i)) continue;
      remItems.push(items[i]);
      remPrios.push(prios[i]);
    }
    const keptAfter = new Set(thinByPriority(remItems, remPrios, 200));
    expect(keptAfter.size).toBe(200);
    for (const id of keptBefore) {
      if (!deleted.has(id)) {
        expect(keptAfter.has(id), `previously surviving item ${id} was reshuffled out`).toBe(true);
      }
    }

    // Edge cases: cap <= 0, items <= cap, and tied priorities
    expect(thinByPriority([1, 2, 3], [0.5, 0.2, 0.8], 0)).toEqual([]);
    expect(thinByPriority([1, 2, 3], [0.5, 0.2, 0.8], 10)).toEqual([1, 2, 3]);
    expect(thinByPriority(['a', 'b', 'c', 'd', 'e'], [0.5, 0.2, 0.5, 0.5, 0.9], 3)).toEqual(['a', 'b', 'c']);
  });

  it('clearing one or multiple tiles in a capped grass chunk preserves 100% of surviving tufts on all unmodified tiles', () => {
    const { world, mesh } = makeFertileChunkWorld(701);
    const baseCtx = ctxFor(world, mesh, 1, 1);
    const before = planGrassTufts(baseCtx);
    expect(before.length).toBe(MAX_TUFTS_PER_CHUNK);

    // Pick a tile that currently has surviving tufts so clearing it strictly alters candidate count
    const firstSurviving = before[0];
    const editX = Math.floor(firstSurviving.x);
    const editY = Math.floor(firstSurviving.z);

    // Single-tile edit: build a house on (editX, editY)
    world.tiles[editY][editX].structure = 'house';
    const afterOne = planGrassTufts(ctxFor(world, mesh, 1, 1));
    expect(afterOne.length).toBeLessThanOrEqual(MAX_TUFTS_PER_CHUNK);
    const afterOneIdSet = new Set(afterOne.map(tuftIdKey));
    const afterOneFullSet = new Set(afterOne.map(tuftFullKey));
    for (const p of afterOne) {
      expect(Math.floor(p.x) === editX && Math.floor(p.z) === editY).toBe(false);
    }
    for (const p of before) {
      const tx = Math.floor(p.x), ty = Math.floor(p.z);
      if (tx === editX && ty === editY) continue;
      // Every unmodified tile preserves 100% of its surviving tufts at identical (x, z, h, r, rot);
      // non-adjacent tiles (whose shared terrain corner isn't flattened by the new building) also keep exact y.
      expect(afterOneIdSet.has(tuftIdKey(p)), `tuft on unmodified tile (${tx},${ty}) disappeared after 1-tile edit`).toBe(true);
      if (Math.max(Math.abs(tx - editX), Math.abs(ty - editY)) > 1) {
        expect(afterOneFullSet.has(tuftFullKey(p)), `distant tile (${tx},${ty}) tuft y shifted after 1-tile edit`).toBe(true);
      }
    }

    // Multi-tile edit: clear 5 more tiles across the chunk
    const cleared = new Set<string>([`${editX},${editY}`]);
    const extraEdits: Array<[number, number]> = [
      [18, 18],
      [21, 20],
      [24, 24],
      [28, 22],
      [30, 30],
    ];
    for (const [ex, ey] of extraEdits) {
      world.tiles[ey][ex].structure = 'road';
      cleared.add(`${ex},${ey}`);
    }
    const afterMany = planGrassTufts(ctxFor(world, mesh, 1, 1));
    expect(afterMany.length).toBeLessThanOrEqual(MAX_TUFTS_PER_CHUNK);
    const afterManyIdSet = new Set(afterMany.map(tuftIdKey));
    for (const p of before) {
      const k = `${Math.floor(p.x)},${Math.floor(p.z)}`;
      if (cleared.has(k)) continue;
      expect(afterManyIdSet.has(tuftIdKey(p)), `tuft on unmodified tile (${k}) disappeared after multi-tile edit`).toBe(true);
    }

    // Adding a single meadow tile back trims at most TUFT_MAX_PER_TILE borderline tufts (never reshuffles the chunk)
    world.tiles[editY][editX].structure = 'none';
    const afterRestore = planGrassTufts(ctxFor(world, mesh, 1, 1));
    const afterRestoreIdSet = new Set(afterRestore.map(tuftIdKey));
    let retained = 0;
    for (const p of afterMany) {
      if (afterRestoreIdSet.has(tuftIdKey(p))) retained++;
    }
    expect(retained).toBeGreaterThanOrEqual(afterMany.length - TUFT_MAX_PER_TILE);
  });

  it('keeps 8 time-sliced chunk builds strictly under TUFT_CHUNK_TRI_CAP, stable per slice, with zero degenerate tris', () => {
    const { world, mesh } = makeFertileChunkWorld(702);
    const baseCtx = ctxFor(world, mesh, 1, 1);
    const slicesBefore: TuftPlan[][] = [];
    let totalBefore = 0;
    for (let r = 0; r < CHUNK; r += 2) {
      const slice = planGrassTufts({ ...baseCtx, y0: baseCtx.y0 + r, y1: baseCtx.y0 + r + 2 });
      slicesBefore.push(slice);
      totalBefore += slice.length;
    }
    expect(totalBefore).toBeLessThanOrEqual(MAX_TUFTS_PER_CHUNK);
    expect(totalBefore).toBeGreaterThan(0);

    // Emit every tuft into a GeoBatch and verify exact triangle count and zero degenerate triangles
    const g = new GeoBatch();
    for (const slice of slicesBefore) {
      for (const p of slice) emitGrassTuft(g, p, 0.55);
    }
    expect(g.vertexCount / 3).toBe(totalBefore * TUFT_TRIS);
    expect(countDegenerate(g)).toBe(0);

    // Edit one tile in slice 0 (row 16) and verify 100% of unmodified tufts in slice 0 AND all other slices survive
    const target = slicesBefore[0][0];
    const ex = Math.floor(target.x);
    const ey = Math.floor(target.z);
    world.tiles[ey][ex].structure = 'park';
    let totalAfter = 0;
    for (let si = 0; si < slicesBefore.length; si++) {
      const r = si * 2;
      const afterSlice = planGrassTufts({ ...baseCtx, y0: baseCtx.y0 + r, y1: baseCtx.y0 + r + 2 });
      totalAfter += afterSlice.length;
      const afterSet = new Set(afterSlice.map(tuftIdKey));
      for (const p of slicesBefore[si]) {
        if (Math.floor(p.x) === ex && Math.floor(p.z) === ey) continue;
        expect(afterSet.has(tuftIdKey(p)), `slice ${si} tuft reshuffled`).toBe(true);
      }
    }
    expect(totalAfter).toBeLessThanOrEqual(MAX_TUFTS_PER_CHUNK);
  });
});

interface Built {
  s: GeoBatch;
  e: GeoBatch;
  g: GeoBatch;
  m: GeoBatch;
  all: GeoBatch[];
}

interface BuildOpts {
  lit?: number;
  abandoned?: boolean;
  damaged?: boolean;
  scorched?: boolean;
  era?: number;
  lod?: boolean;
}

function buildLot(st: StructureType, builder: (lot: Lot) => void, w: number, h: number, opts: BuildOpts = {}): Built {
  const { lit = 1, abandoned = false, damaged = false, scorched = false, era = 5, lod = true } = opts;
  const mk = (): GeoBatch => {
    const b = new GeoBatch();
    if (lod) {
      b.lodNear = new GeoBatch();
      b.lodFar = new GeoBatch();
    }
    return b;
  };
  const tx = 10, ty = 10;
  const tiles: Tile[][] = Array.from({ length: 24 }, (_, y) =>
    Array.from({ length: 24 }, (_, x) => ({ x, y, structure: 'none', zone: 'none', level: 1, variant: 0, multiTileOrigin: null }) as unknown as Tile)
  );
  const b = { s: mk(), e: mk(), g: mk(), m: mk() };
  const f = new Frame(b, tx + w / 2, ty + h / 2, 0, 0);
  const none = [false, false, false, false];
  const lot = {
    t: tiles[ty][tx],
    st,
    tx,
    ty,
    w,
    h,
    y0: 0,
    f,
    hu: w / 2,
    hv: h / 2,
    style: 'brick',
    theme: 'auto_era',
    level: 2,
    density: 3,
    era,
    r: (salt: number) => hash01(tx, ty, salt),
    tiles,
    state: undefined as never,
    waterSides: localSides(none, 0),
    waterWorld: none,
    railSides: localSides(none, 0),
    railWorld: none,
    lit,
    abandoned,
    damaged,
    scorched,
    civCol: rgb('#3b82f6'),
    season: 'Summer',
    district: 'mixed',
  } as Lot;
  builder(lot);
  const all: GeoBatch[] = [];
  for (const x of [b.s, b.e, b.g, b.m]) {
    all.push(x);
    if (x.lodNear) all.push(x.lodNear);
    if (x.lodFar) all.push(x.lodFar);
  }
  return { ...b, all };
}

function isBrazierFlameVert(b: GeoBatch, i: number): boolean {
  const k = i * 3;
  return (
    Math.abs(b.col[k] - BRAZIER_FLAME[0]) < 1e-4 &&
    Math.abs(b.col[k + 1] - BRAZIER_FLAME[1]) < 1e-4 &&
    Math.abs(b.col[k + 2] - BRAZIER_FLAME[2]) < 1e-4
  );
}

interface TargetSpec {
  label: string;
  st: StructureType;
  builder: (lot: Lot) => void;
  w: number;
  h: number;
  era: number;
  variant?: number;
  hasBraziers?: boolean;
}

function collectAllTownHallAndWonderTargets(): TargetSpec[] {
  const out: TargetSpec[] = [];
  // Every real-world town_hall design (discovered dynamically)
  for (const d of REAL_WORLD_DESIGNS) {
    if (d.structure !== 'town_hall') continue;
    const minSide = (d.minArea ?? 1) >= 4 ? 2 : 1;
    out.push({
      label: `realWorld:${d.id} ${minSide}x${minSide}`,
      st: 'town_hall',
      builder: d.build,
      w: minSide,
      h: minSide,
      era: Math.max(4, d.minEra),
    });
  }
  // Base civic town halls (both designs, eras 1..5)
  for (const era of [1, 2, 3, 4, 5]) {
    out.push({
      label: `civic:town_hall design=0 era=${era}`,
      st: 'town_hall',
      builder: CIVIC_BUILDERS.town_hall,
      w: 2,
      h: 2,
      era,
      variant: 0,
      hasBraziers: era <= 1,
    });
  }
  for (const era of [2, 3, 4, 5]) {
    out.push({
      label: `civic:town_hall design=1 era=${era}`,
      st: 'town_hall',
      builder: CIVIC_BUILDERS.town_hall,
      w: 2,
      h: 2,
      era,
      variant: 1,
    });
  }
  // Generic wonder across all eras (1..5)
  for (const era of [1, 2, 3, 4, 5]) {
    out.push({
      label: `wonder era=${era}`,
      st: 'wonder',
      builder: WONDER_BUILDERS.wonder,
      w: 2,
      h: 2,
      era,
      hasBraziers: era <= 2,
    });
  }
  // All 4 mega-wonders
  for (const st of ['solar_colossus', 'poseidon_harbor', 'titan_foundry', 'world_tree_sanctum'] as WonderStructureType[]) {
    const dims = getFixedMultiTileDims(st)!;
    out.push({
      label: `${st} ${dims.w}x${dims.h}`,
      st,
      builder: WONDER_BUILDERS[st],
      w: dims.w,
      h: dims.h,
      era: 5,
      hasBraziers: st === 'solar_colossus',
    });
  }
  return out;
}

describe('Phase 4 3D polish: night floodWash across all town halls and wonders', () => {
  const targets = collectAllTownHallAndWonderTargets();

  it('covers all real-world town halls, base town halls, and all wonder / mega-wonder variants', () => {
    const rwIds = REAL_WORLD_DESIGNS.filter((d) => d.structure === 'town_hall').map((d) => d.id).sort();
    expect(rwIds).toEqual([
      'crown_tower_city_hall',
      'paris_renaissance_hall',
      'siena_curved_palazzo',
      'vienna_gothic_rathaus',
    ]);
    expect(targets.length).toBe(4 + 5 + 4 + 5 + 4);
  });

  it('emits subtle floodWash vertices at night (lit = 1), zero neon-band [0.90, 2.0] architectural/beacon tags, and zero coplanar/degenerate defects', () => {
    const failures: string[] = [];
    setFlood(true);
    for (const t of targets) {
      setCivicVariantOverride(t.variant ?? null);
      const built = buildLot(t.st, t.builder, t.w, t.h, { era: t.era, lit: 1, lod: true });
      let washVerts = 0;
      let badNeonVerts = 0;
      for (const batch of built.all) {
        for (let i = 0; i < batch.vertexCount; i++) {
          const e = batch.emis[i];
          if (isSmokeEmis(e)) continue;
          if (e >= 0.02 && e < 0.12) washVerts++;
          if (e >= 0.9 && e <= 2.0) {
            // Only ancient fire braziers (kit.ts brazier, #ff8a24) are permitted at e=1; zero architectural wash,
            // floodlights, or rooftop aviation beacons may sit in [0.90, 2.0].
            if (!(t.hasBraziers && isBrazierFlameVert(batch, i))) badNeonVerts++;
          }
        }
      }
      if (washVerts < 24) failures.push(`${t.label}: only ${washVerts} floodWash vertices`);
      if (badNeonVerts > 0) failures.push(`${t.label}: ${badNeonVerts} vertices in neon-flicker band [0.90, 2.0]`);

      // Check core batches for coplanar overlaps & degenerate triangles
      const core = [built.s, built.e, built.g, built.m];
      const overlaps = findCoplanarOverlaps(core);
      if (overlaps.length > 0) failures.push(`${t.label}: ${overlaps.length} coplanar overlaps`);
      const deg = built.all.reduce((sum, b) => sum + countDegenerate(b), 0);
      if (deg > 0) failures.push(`${t.label}: ${deg} degenerate triangles`);
    }
    expect(failures).toEqual([]);
  }, 60_000);

  it('emits strictly zero emissive vertices when dark (lit = 0), abandoned, damaged, or scorched (even with lit = 1)', () => {
    const darkStates: Array<[string, BuildOpts]> = [
      ['dark (lit=0)', { lit: 0 }],
      ['abandoned (lit=1)', { lit: 1, abandoned: true }],
      ['damaged (lit=1)', { lit: 1, damaged: true }],
      ['scorched (lit=1)', { lit: 1, scorched: true }],
    ];
    const failures: string[] = [];
    setFlood(true);
    for (const t of targets) {
      setCivicVariantOverride(t.variant ?? null);
      for (const [stateName, opts] of darkStates) {
        const built = buildLot(t.st, t.builder, t.w, t.h, { era: t.era, lod: true, ...opts });
        let maxE = 0;
        for (const batch of built.all) {
          for (let i = 0; i < batch.vertexCount; i++) {
            const e = batch.emis[i];
            if (!isSmokeEmis(e) && e > maxE) maxE = e;
          }
        }
        if (maxE !== 0) failures.push(`${t.label} [${stateName}]: max emissive ${maxE} (expected 0)`);
        for (const mp of [built.m, built.m.lodNear, built.m.lodFar]) {
          if (mp && mp.useEmis) failures.push(`${t.label} [${stateName}]: metal batch unexpectedly sets useEmis=true`);
        }
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);
});
