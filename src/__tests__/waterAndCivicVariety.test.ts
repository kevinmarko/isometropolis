/**
 * Visuals & 3D World expansion test suite:
 *   1. Shoreline & Water Polish (animated surf foam, sand-to-turquoise bathymetry,
 *      night-skyline reflections for expanded skyline/nightlife/waterfront types,
 *      rocky cliff outcrops & sculpted waterfalls).
 *   2. Civic, Waterfront & Park Variety:
 *      - 25 architectural styles across schools, hospitals, fire/police stations, and train stations
 *      - 4 marina styles, 3 ferry terminal styles, 4 beach boardwalk styles, 6 neighborhood pocket park styles
 *      - Zero coplanar overlaps (COPLANAR_STRICT), zero degenerate tris, strict lot bounds,
 *        dark-lot zero-emissive invariant, 2D spatial anti-clustering, and Living Inspector parity.
 */
import { drawAt } from './helpers/catalogDraw.ts';
import { describe, expect, it } from 'vitest';
import type { StructureType, Tile } from '../types.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, hash01, localSides } from '../render3d/buildings/kit.ts';
import {
  CIVIC_STYLE_VARIANTS,
  CIVIC_STYLE_TYPES,
} from '../render3d/buildings/civicStyleCatalog.ts';
import {
  BOARDWALK_STYLES,
  FERRY_STYLES,
  MARINA_STYLES,
  POCKET_PARK_STYLES,
  boardwalkStyleIndex,
  buildBeachBoardwalkVariant,
  buildFerryPavilionVariant,
  buildMarinaClubhouseVariant,
  buildPocketParkCenterpiece,
  ferryStyleIndex,
  marinaStyleIndex,
  pocketParkStyleIndex,
} from '../render3d/buildings/waterfrontParkStyles.ts';
import { describeCivicWaterfrontBuilding } from '../render3d/buildings/registry.ts';
import { buildReflectionSampler, tileReflectSpec } from '../render3d/water/shoreReflect.ts';
import { getWaterMaterial, setWaterCameraDir } from '../render3d/water3d.ts';
import { isSmokeEmis } from '../render3d/smoke.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildTerrainChunk, terrainWaterFeatures } from '../render3d/terrain3d.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { WorldState } from '../sim/engine.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { OX, OY, build, countDegenerate, ctxFor, findCoplanarOverlaps, maxEmis, place, resetPatch, resetTile } from './helpers/render3dProbe.ts';

function mkGrid(n = 20): Tile[][] {
  return Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => ({
      x,
      y,
      terrain: 'grass',
      elevation: 1,
      structure: 'none',
      zone: 'none',
      level: 2,
      variant: 0,
      multiTileOrigin: null,
    }) as unknown as Tile)
  );
}

function buildLot(
  fn: (lot: Lot) => void,
  opts: {
    st: StructureType;
    w?: number;
    h?: number;
    rot?: number;
    tx?: number;
    ty?: number;
    era?: number;
    lit?: number;
    abandoned?: boolean;
    damaged?: boolean;
    waterWorld?: boolean[];
  }
) {
  const w = opts.w ?? 1;
  const h = opts.h ?? 1;
  const rot = opts.rot ?? 0;
  const tx = opts.tx ?? 8;
  const ty = opts.ty ?? 8;
  const tiles = mkGrid(20);
  const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
  const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
  const ww = opts.waterWorld ?? [false, false, false, false];
  const none = [false, false, false, false];
  const lot: Lot = {
    t: tiles[ty][tx],
    st: opts.st,
    tx,
    ty,
    w,
    h,
    y0: 0,
    f,
    hu: (f.odd ? h : w) / 2,
    hv: (f.odd ? w : h) / 2,
    style: 'glass',
    theme: 'auto_era',
    level: 2,
    density: 2,
    era: opts.era ?? 4,
    r: (salt: number) => hash01(tx, ty, salt),
    tiles,
    state: undefined as never,
    waterSides: localSides(ww, rot),
    waterWorld: ww,
    railSides: localSides(none, rot),
    railWorld: none,
    lit: opts.lit ?? 0.75,
    abandoned: Boolean(opts.abandoned),
    damaged: Boolean(opts.damaged),
    scorched: false,
    civCol: rgb('#3b82f6'),
    season: 'Summer',
    district: 'mixed',
  };
  fn(lot);
  const batches = [b.s, b.e, b.g, b.m];
  return { batches, tx, ty, w, h, tris: batches.reduce((n, x) => n + x.pos.length / 9, 0) };
}

function batchMaxEmis(bats: readonly GeoBatch[]): number {
  let m = 0;
  for (const bat of bats) {
    for (let i = 0; i < bat.emis.length; i++) if (bat.emis[i] > m) m = bat.emis[i];
  }
  return m;
}

describe('Shoreline, water polish & cliff/waterfall terrain features', () => {
  it('water shader uses v11 cache key, tracks camera direction, and reflection specs cover modern skyline, nightlife & coastal landmarks', () => {
    const mat = getWaterMaterial();
    expect(mat.vertexColors).toBe(true);
    expect(mat.customProgramCacheKey()).toBe('iso-water-v11');
    setWaterCameraDir(1, -1);
    setWaterCameraDir(1, 1);
    for (const st of ['neon_casino', 'grand_hotel', 'observation_tower', 'lighthouse', 'ferris_wheel', 'cruise_terminal', 'beach_resort', 'train_station'] as StructureType[]) {
      const spec = tileReflectSpec({ terrain: 'grass', structure: st, level: 2 } as unknown as Tile);
      expect(spec, st).not.toBeNull();
      expect(spec!.h).toBeGreaterThan(0.8);
    }
    const litSpec = tileReflectSpec({ terrain: 'grass', structure: 'office_tower', level: 2, powered: true } as unknown as Tile)!;
    const unpoweredSpec = tileReflectSpec({ terrain: 'grass', structure: 'office_tower', level: 2, powered: false } as unknown as Tile)!;
    expect(unpoweredSpec.h).toBeLessThan(litSpec.h * 0.5);
    const tiles = mkGrid(20);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 10; x++) {
        tiles[y][x].terrain = 'water';
        tiles[y][x].elevation = 0;
      }
    }
    tiles[10][10].structure = 'neon_casino';
    const sampler = buildReflectionSampler(tiles, 6, 6, 14, 14)!;
    expect(sampler).not.toBeNull();
    const out: [number, number, number] = [0, 0, 0];
    expect(sampler(9.4, 10.5, out)).toBe(true);
    expect(Math.max(...out)).toBeGreaterThan(0.25);
  });

  it('coastal cliff outcrops and waterfalls emit finite, non-degenerate glossy water, foam & GPU-animated mist puffs only', () => {
    const showcase = createShowcaseMetropolis();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);
    const feats = terrainWaterFeatures(showcase.tiles, mesh);
    expect(feats.falls.length + feats.streams.length).toBeGreaterThanOrEqual(1);
    const chunkKeys = new Set<string>();
    for (const fl of feats.falls) chunkKeys.add(`${Math.floor(fl.x / CHUNK)},${Math.floor(fl.y / CHUNK)}`);
    for (const st of feats.streams) {
      for (const [tx, ty] of st.tiles) chunkKeys.add(`${Math.floor(tx / CHUNK)},${Math.floor(ty / CHUNK)}`);
    }
    let glassVerts = 0;
    let mistVerts = 0;
    for (const key of chunkKeys) {
      const [cx, cy] = key.split(',').map(Number);
      const ctx = ctxFor(showcase, mesh, cx, cy);
      buildTerrainChunk(ctx);
      glassVerts += ctx.batches.glass.pos.length;
      // Non-emissive batches must have zero emissive; emissive batch may only hold smokeTag waterfall mist puffs (>= 16)
      for (const [name, bat] of Object.entries(ctx.batches)) {
        if (name === 'emissive') {
          for (const ev of bat.emis) {
            expect(isSmokeEmis(ev)).toBe(true);
            mistVerts++;
          }
        } else {
          for (const ev of bat.emis) expect(ev).toBe(0);
        }
        expect(countDegenerate(bat)).toBe(0);
        for (const v of bat.pos) expect(Number.isFinite(v)).toBe(true);
      }
    }
    expect(glassVerts).toBeGreaterThan(0);
    expect(mistVerts).toBeGreaterThan(0);
  });
});

// The first 30 entries are the original six looks per type; the 700-design catalog appends more to the same pools.
const ORIGINAL_CIVIC_STYLES = CIVIC_STYLE_VARIANTS.slice(0, 30);
const ORIGINAL_CIVIC_TYPES = [...CIVIC_STYLE_TYPES].filter((st) => ORIGINAL_CIVIC_STYLES.some((e) => e.structure === st));

describe('Civic & Train Station Architectural Style Catalog (30 original styles, more appended)', () => {
  it('covers 6 distinct architectural styles for each of school, hospital, fire_station, police_station, train_station', () => {
    expect(CIVIC_STYLE_VARIANTS.length).toBeGreaterThanOrEqual(30);
    for (const st of ORIGINAL_CIVIC_TYPES) {
      expect(ORIGINAL_CIVIC_STYLES.filter((e) => e.structure === st).length, st).toBe(6);
      expect(CIVIC_STYLE_VARIANTS.filter((e) => e.structure === st).length, st).toBeGreaterThanOrEqual(6);
    }
  });

  it('every civic & train station style is finite, non-degenerate, overlap-free, inside lot bounds, and dark when unlit', () => {
    const failures: string[] = [];
    for (const entry of CIVIC_STYLE_VARIANTS) {
      for (const size of [1, 2] as const) {
        // a nightclub is always placed 2 tiles by 1, so its small size is 2x1 (a 1x1 one cannot exist in the game)
        const w = entry.structure === 'nightclub' ? 2 : size;
        const res = buildLot(entry.fn, { st: entry.structure, w, h: size, era: Math.max(entry.minEra, 4), lit: 0.78 });
        if (res.tris < 20) failures.push(`${entry.id} ${w}x${size}: too few tris (${res.tris})`);
        for (const bat of res.batches) {
          if (countDegenerate(bat) > 0) failures.push(`${entry.id} ${w}x${size}: degenerate triangles`);
          for (const v of bat.pos) if (!Number.isFinite(v)) { failures.push(`${entry.id} ${w}x${size}: non-finite vertex`); break; }
          for (let i = 0; i < bat.pos.length; i += 3) {
            const x = bat.pos[i], z = bat.pos[i + 2];
            if (x < res.tx - 0.04 || x > res.tx + w + 0.04 || z < res.ty - 0.04 || z > res.ty + size + 0.04) {
              failures.push(`${entry.id} ${w}x${size}: outside lot (${x.toFixed(3)}, ${z.toFixed(3)})`);
              break;
            }
          }
        }
        const hits = findCoplanarOverlaps(res.batches);
        if (hits.length > 0) {
          failures.push(`${entry.id} ${w}x${size}: coplanar overlap (${hits.length} hits: ${hits.slice(0, 3).map((h) => `n=${h.normal.map((x) => x.toFixed(1)).join(',')} d=${h.planeDist.toFixed(4)}`).join(' | ')})`);
        }
        // Dark-lot zero-emissive invariant
        const dark = buildLot(entry.fn, { st: entry.structure, w, h: size, era: Math.max(entry.minEra, 4), lit: 0 });
        if (batchMaxEmis(dark.batches) !== 0) {
          failures.push(`${entry.id} ${w}x${size}: emitted glow when lit=0 (${batchMaxEmis(dark.batches)})`);
        }
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);

  it('every style within a structure type produces distinct geometry, and train stations have distinct rotation centroids', () => {
    for (const st of ORIGINAL_CIVIC_TYPES) {
      const sigs = new Set<string>();
      for (const entry of ORIGINAL_CIVIC_STYLES.filter((e) => e.structure === st)) {
        const res = buildLot(entry.fn, { st, era: 5 });
        sigs.add(res.batches.map((b) => b.pos.length).join(':'));
      }
      expect(sigs.size, st).toBe(6);
    }
    // Check train station styles have distinct centroids across all 4 rotations
    for (const entry of ORIGINAL_CIVIC_STYLES.filter((e) => e.structure === 'train_station')) {
      const centroids = new Set<string>();
      for (const rot of [0, 1, 2, 3]) {
        const res = buildLot(entry.fn, { st: 'train_station', rot, era: 5 });
        let sx = 0, sz = 0, n = 0;
        for (const bat of res.batches) {
          for (let i = 0; i < bat.pos.length; i += 3) {
            sx += bat.pos[i];
            sz += bat.pos[i + 2];
            n++;
          }
        }
        centroids.add(`${(sx / n).toFixed(3)},${(sz / n).toFixed(3)}`);
      }
      expect(centroids.size, `${entry.id} rotation centroids`).toBe(4);
    }
  });

  it('picker spreads cleanly across all 6 styles per type and stays aligned with Living Inspector descriptions', () => {
    const tiles = mkGrid(24);
    for (const st of ORIGINAL_CIVIC_TYPES) {
      const seen = new Set<string>();
      let inspectedCount = 0;
      for (let ty = 2; ty < 18; ty++) {
        for (let tx = 2; tx < 18; tx++) {
          const look = drawAt(st, tx, ty, 5, { tiles });
          const picked = look?.source === 'civic' ? CIVIC_STYLE_VARIANTS.find((e) => e.fn === look.fn) : undefined;
          if (picked) {
            seen.add(picked.id);
            const desc = describeCivicWaterfrontBuilding(st, tiles, tx, ty, 1, 1, 5, 'auto_era');
            if (desc) {
              expect(desc.label).toBe(picked.label);
              expect(desc.style).toBe(picked.style);
              inspectedCount++;
            }
          }
        }
      }
      // every original look still shows up in the window, next to the catalog's newer ones
      for (const e of ORIGINAL_CIVIC_STYLES.filter((x) => x.structure === st)) expect(seen.has(e.id), `${st} ${e.id}`).toBe(true);
      expect(inspectedCount, st).toBeGreaterThan(20);
    }
  });
});

describe('Boardwalk, Marina, Ferry & Neighborhood Pocket Park Variety', () => {
  it('all 6 boardwalk styles, 6 marina styles, 4 ferry styles & 9 pocket park styles have zero overlaps and obey dark-lot rule', () => {
    const world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    const mesh = new TerrainMeshCache();

    // Test every boardwalk style directly (styles 1..5 + classic via build())
    for (let styleIdx = 1; styleIdx < BOARDWALK_STYLES.length; styleIdx++) {
      // Find a tile coordinate that hashes to styleIdx
      let tx = 8, ty = 8;
      outer: for (let y = 2; y < 30; y++) {
        for (let x = 2; x < 30; x++) if (boardwalkStyleIndex(x, y) === styleIdx) { tx = x; ty = y; break outer; }
      }
      for (const size of [1, 2] as const) {
        const res = buildLot(
          (lot) => { buildBeachBoardwalkVariant(lot, lot.f, lot.hu, lot.hv, 0); },
          { st: 'park', tx, ty, w: size, h: size, lit: 0.78, waterWorld: [true, false, false, false] }
        );
        expect(res.tris, `boardwalk ${styleIdx}`).toBeGreaterThan(25);
        expect(coplanarHits(res.batches, COPLANAR_STRICT), `boardwalk ${styleIdx} coplanar`).toBe(0);
        for (const bat of res.batches) expect(countDegenerate(bat)).toBe(0);
        const dark = buildLot(
          (lot) => { buildBeachBoardwalkVariant(lot, lot.f, lot.hu, lot.hv, 0); },
          { st: 'park', tx, ty, w: size, h: size, lit: 0, waterWorld: [true, false, false, false] }
        );
        expect(batchMaxEmis(dark.batches), `boardwalk ${styleIdx} dark`).toBe(0);
      }
    }

    // Test every marina clubhouse style (1..5) and ferry pavilion style (1..3)
    for (let styleIdx = 1; styleIdx < MARINA_STYLES.length; styleIdx++) {
      const res = buildLot(
        (lot) => { buildMarinaClubhouseVariant(lot, lot.f, lot.hu, lot.hv, styleIdx, 42); },
        { st: 'dock', lit: 0.78 }
      );
      expect(res.tris, `marina ${styleIdx}`).toBeGreaterThan(20);
      expect(coplanarHits(res.batches, COPLANAR_STRICT), `marina ${styleIdx} coplanar`).toBe(0);
      const dark = buildLot(
        (lot) => { buildMarinaClubhouseVariant(lot, lot.f, lot.hu, lot.hv, styleIdx, 42); },
        { st: 'dock', lit: 0 }
      );
      expect(batchMaxEmis(dark.batches), `marina ${styleIdx} dark`).toBe(0);
    }
    for (let styleIdx = 1; styleIdx < FERRY_STYLES.length; styleIdx++) {
      const res = buildLot(
        (lot) => { buildFerryPavilionVariant(lot, lot.f, lot.hu, lot.hv, styleIdx, 42); },
        { st: 'ferry_terminal', lit: 0.78 }
      );
      expect(res.tris, `ferry ${styleIdx}`).toBeGreaterThan(20);
      expect(coplanarHits(res.batches, COPLANAR_STRICT), `ferry ${styleIdx} coplanar`).toBe(0);
      const dark = buildLot(
        (lot) => { buildFerryPavilionVariant(lot, lot.f, lot.hu, lot.hv, styleIdx, 42); },
        { st: 'ferry_terminal', lit: 0 }
      );
      expect(batchMaxEmis(dark.batches), `ferry ${styleIdx} dark`).toBe(0);
    }

    // Test all 9 neighborhood pocket park styles end-to-end through buildings3d chunk builder
    const seenParkSigs = new Set<number>();
    for (let v = 0; v < POCKET_PARK_STYLES.length; v++) {
      resetPatch(world);
      place(world, OX, OY, 'park', 4, true);
      world.tiles[OY][OX].parkStyle = undefined;
      world.tiles[OY][OX].variant = v;
      const b = build(world, mesh);
      expect(findCoplanarOverlaps([b.solid, b.emissive, b.glass, b.metal]), `pocket park v=${v}`).toEqual([]);
      for (const bat of [b.solid, b.emissive, b.glass, b.metal]) expect(countDegenerate(bat)).toBe(0);
      seenParkSigs.add(b.solid.pos.length + b.glass.pos.length * 7 + b.metal.pos.length * 13);
      world.tiles[OY][OX].powered = false;
      expect(maxEmis(build(world, mesh)), `pocket park v=${v} dark`).toBe(0);
    }
    expect(seenParkSigs.size).toBe(POCKET_PARK_STYLES.length);
  });

  it('spatial anti-clustering guarantees zero orthogonal repeats for boardwalks, marinas, ferries & pocket parks', () => {
    for (let y = 4; y < 14; y++) {
      for (let x = 4; x < 14; x++) {
        expect(boardwalkStyleIndex(x, y)).not.toBe(boardwalkStyleIndex(x + 1, y));
        expect(boardwalkStyleIndex(x, y)).not.toBe(boardwalkStyleIndex(x, y + 1));
        expect(marinaStyleIndex(x, y)).not.toBe(marinaStyleIndex(x + 1, y));
        expect(marinaStyleIndex(x, y)).not.toBe(marinaStyleIndex(x, y + 1));
        expect(ferryStyleIndex(x, y)).not.toBe(ferryStyleIndex(x + 1, y));
        expect(ferryStyleIndex(x, y)).not.toBe(ferryStyleIndex(x, y + 1));
        expect(pocketParkStyleIndex(x, y, 0)).not.toBe(pocketParkStyleIndex(x + 1, y, 0));
        expect(pocketParkStyleIndex(x, y, 0)).not.toBe(pocketParkStyleIndex(x, y + 1, 0));
      }
    }
    expect(BOARDWALK_STYLES.length).toBe(6);
    expect(MARINA_STYLES.length).toBe(6);
    expect(FERRY_STYLES.length).toBe(4);
    expect(POCKET_PARK_STYLES.length).toBe(9);
  });

  it('buildPocketParkCenterpiece covers styles 2..8 with distinct non-empty geometry', () => {
    const counts = new Set<number>();
    for (let styleIdx = 2; styleIdx < POCKET_PARK_STYLES.length; styleIdx++) {
      const res = buildLot((lot) => { buildPocketParkCenterpiece(lot, styleIdx, 1); }, { st: 'park', lit: 0.75 });
      expect(res.tris).toBeGreaterThan(15);
      counts.add(res.tris);
    }
    expect(counts.size).toBe(POCKET_PARK_STYLES.length - 2);
  });
});
