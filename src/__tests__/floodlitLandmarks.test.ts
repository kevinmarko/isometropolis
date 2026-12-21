/**
 * Floodlit town hall and wonders at night (docs/superpowers/plans/2026-12-20-3d-polish-design.md, section 4).
 *
 * The town hall (both civic designs, eras 1-5, plus the three real-world town-hall looks in globalCivic.ts) and every
 * wonder (`wonder` at eras 2, 4, 5 and the four mega wonders) wash their hero walls, towers and domes with a faint
 * steady glow (the facade-wash band, e < 0.12) and light their ground fixtures in the steady accent band (2.55 / 2.75).
 *
 * Rules held here: nothing is lost or duplicated (same triangles, same colours, just moved from the solid batch to the
 * emissive one), no tag lands in the window bands or the neon band on its own, and unpowered, abandoned and damaged
 * lots stay at exactly zero emissive. `__perfAB.floodWash = false` is the old look (neon-tagged fixtures, no wash).
 *
 * Bronze and gold hero pieces (the Solar Colossus statue, Poseidon's trident) live in the metal batch. They are not
 * moved: the same vertices stay in the metal batch (same material by day) and are tagged in place with the same
 * steady wash, which the metal material now shades like the emissive one (`materials3d.ts` `patchMetal`). The
 * "metal batch" tests below hold that: identical positions, normals, colours and triangle counts, tags only in the wash
 * band, and exactly zero (and no `aEmis` upload) on every dark lot.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { Frame, Lot, detail, farOnly, hash01, localSides } from '../render3d/buildings/kit.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { CIVIC_BUILDERS } from '../render3d/buildings/civic.ts';
import { setCivicVariantOverride } from '../render3d/buildings/civicKit.ts';
import { WONDER_BUILDERS, type WonderStructureType } from '../render3d/buildings/wonders.ts';
import { REAL_WORLD_DESIGNS } from '../render3d/buildings/realWorld/index.ts';
import {
  FLOOD_CROWN_E,
  FLOOD_LAMP_E,
  FLOOD_SPILL_E,
  FLOOD_WASH_E,
  floodWash,
} from '../render3d/buildings/landmarks.ts';
import type { PerfAB } from '../render3d/perf/perfFlags.ts';
import { isSmokeEmis } from '../render3d/smoke.ts';
import { getFixedMultiTileDims } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import type { StructureType, Tile } from '../types.ts';
import { coplanarHits, COPLANAR_STRICT } from './helpers/coplanarProbe.ts';
import {
  OX,
  OY,
  build,
  countDegenerate,
  findCoplanarOverlaps,
  maxEmis,
  place,
  resetPatch,
  resetTile,
} from './helpers/render3dProbe.ts';

/* ------------------------------------------------------------------------------------------ */
/* Harness: one lot built straight from its builder, like realWorldBuildings.test.ts          */
/* ------------------------------------------------------------------------------------------ */
interface Opts {
  rot?: number;
  lit?: number;
  abandoned?: boolean;
  damaged?: boolean;
  scorched?: boolean;
  /** Hit points out of 100 (below 67 the battle soot tint starts). */
  hp?: number;
  era?: number;
  tx?: number;
  level?: number;
  lod?: boolean;
}

interface Built {
  s: GeoBatch;
  e: GeoBatch;
  g: GeoBatch;
  m: GeoBatch;
  /** Every batch including the near / far LOD children. */
  all: GeoBatch[];
}

function setFlood(on: boolean | undefined): void {
  (globalThis as { __perfAB?: PerfAB }).__perfAB = on === undefined ? undefined : { floodWash: on };
}

function buildLot(st: StructureType, builder: (lot: Lot) => void, w: number, h: number, o: Opts = {}): Built {
  const { rot = 0, lit = 0.7, abandoned = false, damaged = false, scorched = false, hp, era = 4, tx = 10, level = 2, lod = false } = o;
  const mk = (): GeoBatch => {
    const x = new GeoBatch();
    if (lod) {
      x.lodNear = new GeoBatch();
      x.lodFar = new GeoBatch();
    }
    return x;
  };
  const ty = 10;
  const tiles: Tile[][] = Array.from({ length: 24 }, (_, y) =>
    Array.from({ length: 24 }, (_, x) => ({ x, y, structure: 'none', zone: 'none', level: 1, variant: 0, multiTileOrigin: null }) as unknown as Tile)
  );
  if (hp !== undefined) {
    tiles[ty][tx].hp = hp;
    tiles[ty][tx].maxHp = 100;
  }
  const b = { s: mk(), e: mk(), g: mk(), m: mk() };
  const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
  const none = [false, false, false, false];
  const lot = {
    t: tiles[ty][tx], st, tx, ty, w, h, y0: 0, f, hu: (f.odd ? h : w) / 2, hv: (f.odd ? w : h) / 2,
    style: 'brick', theme: 'auto_era', level, density: 3, era, r: (salt: number) => hash01(tx, ty, salt), tiles,
    state: undefined as never, waterSides: localSides(none, rot), waterWorld: none, railSides: localSides(none, rot), railWorld: none,
    lit, abandoned, damaged, scorched, civCol: rgb('#3b82f6'), season: 'Summer', district: 'mixed',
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

const tris = (bs: GeoBatch[]): number => bs.reduce((n, x) => n + x.vertexCount / 3, 0);

/** Every emissive tag (one per vertex) outside the smoke band, across all batches and LOD children. */
function tags(b: Built): number[] {
  const out: number[] = [];
  for (const x of b.all) for (const e of x.emis) if (!isSmokeEmis(e)) out.push(e);
  return out;
}

const inWash = (e: number): boolean => e >= 0.02 && e < 0.12;

/** The metal batch and its near / far LOD children. */
const metalParts = (b: Built): GeoBatch[] => [b.m, b.m.lodNear, b.m.lodFar].filter((x): x is GeoBatch => x !== null);
const metalTags = (b: Built): number[] => metalParts(b).flatMap((x) => [...x.emis]);
const metalWash = (b: Built): number => metalTags(b).filter(inWash).length;
/** The targets that draw hero pieces into the metal batch (bronze statue, gold trident). */
const METAL_HERO = new Set<StructureType>(['solar_colossus', 'poseidon_harbor']);

const FIXTURE_COLOURS = [rgb('#fff1c9'), rgb('#ffe9b0')];
/** Vertices of the floodlight lens / spill strip (their colours are unique to `floodlights()`) carrying the old tag 1.0. */
function neonFixtureVerts(b: Built): number {
  let n = 0;
  for (const x of b.all) {
    for (let i = 0; i < x.vertexCount; i++) {
      if (!(x.emis[i] > 0.995 && x.emis[i] < 1.005)) continue;
      const k = i * 3;
      if (FIXTURE_COLOURS.some((c) => Math.abs(x.col[k] - c[0]) < 1e-6 && Math.abs(x.col[k + 1] - c[1]) < 1e-6 && Math.abs(x.col[k + 2] - c[2]) < 1e-6)) n++;
    }
  }
  return n;
}
const washVerts = (b: Built): number => tags(b).filter(inWash).length;

/**
 * Sorted per-triangle position + colour keys of the solid, emissive and metal batches together (tags ignored): the wash
 * moves pieces between these three (bronze statues come out of the metal batch), never into or out of the glass.
 */
function litSurface(b: Built): string[] {
  const keys: string[] = [];
  const mine = new Set<GeoBatch>();
  for (const x of [b.s, b.e, b.m]) for (const y of [x, x.lodNear, x.lodFar]) if (y) mine.add(y);
  for (const x of b.all) {
    if (!mine.has(x)) continue;
    for (let i = 0; i < x.vertexCount; i += 3) {
      let k = '';
      for (let j = 0; j < 9; j++) k += x.pos[i * 3 + j].toFixed(6) + ',';
      for (let j = 0; j < 3; j++) k += x.col[i * 3 + j].toFixed(6) + ',';
      keys.push(k);
    }
  }
  return keys.sort();
}

/** Triangles in `a` that are not in `b` (multiset difference of sorted key lists). */
function surfaceMinus(a: string[], b: string[]): string[] {
  const count = new Map<string, number>();
  for (const k of b) count.set(k, (count.get(k) ?? 0) + 1);
  const out: string[] = [];
  for (const k of a) {
    const n = count.get(k) ?? 0;
    if (n > 0) count.set(k, n - 1);
    else out.push(k);
  }
  return out;
}

/** Triangles of one LOD level (0 core, 1 near-only, 2 far-only) across the four batches. */
function levelTris(b: Built, level: 0 | 1 | 2): number {
  let n = 0;
  for (const x of [b.s, b.e, b.g, b.m]) n += (level === 0 ? x : level === 1 ? x.lodNear : x.lodFar)?.vertexCount ?? 0;
  return n / 3;
}

/** One floodlight fixture is three boxes (post, lens, spill strip) of ten triangles each. */
const FIXTURE_TRIS = 30;

/** New tags in the window bands, the neon band or the dead zone between 2.0 and 2.5 are never allowed. */
function disallowedTags(on: Built, off: Built): string[] {
  // neon-band tags (0.9..2.0) are allowed only where the old look already had them (signs, beacons, lamps)
  const neonBefore = new Set(tags(off).filter((e) => e >= 0.9 && e < 2.5).map((e) => e.toFixed(4)));
  const bad = new Set<string>();
  for (const e of tags(on)) {
    if (e === 0) continue;
    if (e < 0.12) continue;
    if (e <= 0.88) continue; // window schedule bands: only what the old look already drew (checked by litSurface)
    if (e >= 0.9 && e <= 2.0) {
      if (!neonBefore.has(e.toFixed(4))) bad.add(e.toFixed(4));
      continue;
    }
    if (e > 2.0 && e < 2.5 && !neonBefore.has(e.toFixed(4))) bad.add(e.toFixed(4));
  }
  return [...bad];
}

/* ------------------------------------------------------------------------------------------ */
/* What gets checked                                                                           */
/* ------------------------------------------------------------------------------------------ */
interface Target {
  label: string;
  st: StructureType;
  builder: (lot: Lot) => void;
  w: number;
  h: number;
  era: number;
  /** Civic design override (town hall A or B). */
  variant?: number;
  /** False for the three real-world town halls, which had no floodlight fixtures before. */
  hadFixtures?: boolean;
  /** Fixtures those halls gain (4, or 2 on a 1x1 Siena lot). */
  newFixtures?: number;
}

const targets: Target[] = [];
for (const [variant, eras] of [[0, [1, 2, 3, 4, 5]], [1, [2, 3, 4, 5]]] as Array<[number, number[]]>) {
  for (const era of eras) {
    for (const [w, h] of [[1, 1], [2, 2]] as Array<[number, number]>) {
      targets.push({ label: `town_hall design ${variant} era ${era} ${w}x${h}`, st: 'town_hall', builder: CIVIC_BUILDERS.town_hall, w, h, era, variant });
    }
  }
}
for (const id of ['paris_renaissance_hall', 'vienna_gothic_rathaus', 'siena_curved_palazzo', 'crown_tower_city_hall']) {
  const d = REAL_WORLD_DESIGNS.find((x) => x.id === id)!;
  const sizes: Array<[number, number]> = (d.minArea ?? 1) > 1 ? [[2, 2], [3, 3]] : (d.maxArea ?? 9) < 2 ? [[1, 1]] : [[1, 1], [2, 2]];
  for (const [w, h] of sizes) {
    const newFixtures = id === 'crown_tower_city_hall' ? 3 : id === 'siena_curved_palazzo' && w < 2 ? 2 : 4;
    targets.push({ label: `${id} ${w}x${h}`, st: 'town_hall', builder: d.build, w, h, era: Math.max(4, d.minEra), hadFixtures: false, newFixtures });
  }
}
for (const era of [2, 4, 5]) {
  for (const [w, h] of [[1, 1], [2, 2]] as Array<[number, number]>) {
    targets.push({ label: `wonder era ${era} ${w}x${h}`, st: 'wonder', builder: WONDER_BUILDERS.wonder, w, h, era });
  }
}
for (const st of ['solar_colossus', 'poseidon_harbor', 'titan_foundry', 'world_tree_sanctum'] as WonderStructureType[]) {
  const dims = getFixedMultiTileDims(st)!;
  targets.push({ label: `${st} ${dims.w}x${dims.h}`, st, builder: WONDER_BUILDERS[st], w: dims.w, h: dims.h, era: 5 });
}

afterEach(() => {
  setFlood(undefined);
  setCivicVariantOverride(null);
});

function make(t: Target, o: Opts = {}): Built {
  setCivicVariantOverride(t.variant ?? null);
  return buildLot(t.st, t.builder, t.w, t.h, { era: t.era, ...o });
}

describe('floodlit town hall and wonders: night glow', () => {
  it('exports the documented bands, all outside the window and neon bands', () => {
    expect(FLOOD_WASH_E).toBeGreaterThanOrEqual(0.02);
    expect(FLOOD_WASH_E).toBeLessThan(0.12);
    expect(FLOOD_CROWN_E).toBeGreaterThan(FLOOD_WASH_E);
    expect(FLOOD_CROWN_E).toBeLessThan(0.12);
    expect(FLOOD_LAMP_E).toBeGreaterThanOrEqual(2.5);
    expect(FLOOD_SPILL_E).toBeGreaterThanOrEqual(2.5);
    expect(FLOOD_SPILL_E).toBeLessThan(FLOOD_LAMP_E);
  });

  it('a powered lot has a facade wash (>= 24 vertices in 0.02-0.12), steady lamps, and no neon-tagged fixtures', () => {
    const failures: string[] = [];
    for (const t of targets) {
      setFlood(true);
      const on = make(t);
      const wash = washVerts(on);
      if (wash < 24) failures.push(`${t.label}: only ${wash} wash vertices`);
      // the old fixtures were tagged e = 1.0 (neon band, buzzing): none may keep that tag
      if (neonFixtureVerts(on) > 0) failures.push(`${t.label}: floodlight fixture still tagged e=1.0`);
      // each fixture is two boxes (lens + spill strip), 30 vertices each, 2-4 fixtures per lot
      const lamps = tags(on).filter((e) => Math.abs(e - FLOOD_LAMP_E) < 1e-9).length;
      const spill = tags(on).filter((e) => Math.abs(e - FLOOD_SPILL_E) < 1e-9).length;
      if (lamps < 60 || spill < 60) failures.push(`${t.label}: lamp ${lamps} / spill ${spill} vertices`);
    }
    expect(failures).toEqual([]);
  }, 60_000);

  it('the old look (floodWash off) keeps neon-tagged fixtures and has no wash at all', () => {
    for (const t of targets.filter((_, i) => i % 5 === 0)) {
      setFlood(false);
      const off = make(t);
      expect(washVerts(off), `${t.label} wash with the flag off`).toBe(0);
      const old = neonFixtureVerts(off);
      if (t.hadFixtures !== false) expect(old, `${t.label} old fixtures`).toBeGreaterThan(0);
      else expect(old, `${t.label} had no fixtures`).toBe(0);
    }
  }, 60_000);

  it('every tag sits in an allowed band: no new tag in the window or neon bands, none between 2.0 and 2.5', () => {
    const failures: string[] = [];
    for (const t of targets) {
      setFlood(false);
      const off = make(t);
      setFlood(true);
      const on = make(t);
      const bad = disallowedTags(on, off);
      if (bad.length) failures.push(`${t.label}: ${bad.join(', ')}`);
      // the wash only ever adds tags below 0.12 and the two steady lamp tags
      const before = new Set(tags(off).map((e) => e.toFixed(4)));
      for (const e of new Set(tags(on).map((x) => x.toFixed(4)))) {
        if (before.has(e)) continue;
        const v = Number(e);
        const ok = inWash(v) || Math.abs(v - FLOOD_LAMP_E) < 1e-3 || Math.abs(v - FLOOD_SPILL_E) < 1e-3;
        if (!ok) failures.push(`${t.label}: new tag ${e}`);
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);

  it('by day nothing changes: the same triangles in the same colours, only moved from solid to emissive', () => {
    const failures: string[] = [];
    // the civic town hall is colour-graded per tile (kit.ts gradeCol): walk eight tiles so most hues are exercised
    const graded = (t: Target): boolean => t.builder === CIVIC_BUILDERS.town_hall;
    for (const t of targets) {
      for (const [lod, tx] of ([[false, 10], [true, 10], ...(graded(t) ? [[false, 11], [false, 12], [false, 13], [false, 14], [false, 15], [false, 16], [false, 17]] : [])]) as Array<[boolean, number]>) {
        setFlood(false);
        const off = make(t, { lod, tx });
        setFlood(true);
        const on = make(t, { lod, tx });
        const a = litSurface(off), b = litSurface(on);
        // nothing that was drawn before may be missing or recoloured; the only additions are the new fixtures
        const missing = surfaceMinus(a, b), extra = surfaceMinus(b, a);
        if (missing.length) failures.push(`${t.label} lod=${lod} tx=${tx}: ${missing.length} solid / emissive / metal triangles lost or recoloured`);
        if (extra.length !== FIXTURE_TRIS * (t.newFixtures ?? 0)) failures.push(`${t.label} lod=${lod} tx=${tx}: ${extra.length} extra triangles, expected ${FIXTURE_TRIS * (t.newFixtures ?? 0)}`);
        const glass = (x: Built): string => JSON.stringify([x.g, x.g.lodNear, x.g.lodFar].map((y) => (y ? [y.vertexCount, [...y.pos], [...y.col], [...y.emis]] : null)));
        if (glass(off) !== glass(on)) failures.push(`${t.label} lod=${lod} tx=${tx}: glass changed`);
      }
    }
    expect(failures).toEqual([]);
  }, 120_000);

  it('total triangles are equal with the wash on and off, and the wash moves under half of the solid and metal triangles', () => {
    const lines: string[] = [];
    for (const t of targets) {
      for (const lod of [false, true]) {
        setFlood(false);
        const off = make(t, { lod });
        setFlood(true);
        const on = make(t, { lod });
        const added = FIXTURE_TRIS * (t.newFixtures ?? 0);
        expect(tris(on.all) - tris(off.all), `${t.label} lod=${lod} total triangles`).toBe(added);
        if (lod) {
          // the new fixtures are near-only detail: the core and far layers keep exactly their triangles
          expect(levelTris(on, 0), `${t.label} core`).toBe(levelTris(off, 0));
          expect(levelTris(on, 2), `${t.label} far`).toBe(levelTris(off, 2));
          expect(levelTris(on, 1) - levelTris(off, 1), `${t.label} near`).toBe(added);
        }
        if (!lod) {
          const solidOff = tris([off.s, off.m]);
          const moved = washVerts(on) / 3;
          expect(moved, `${t.label} moved triangles`).toBeGreaterThan(0);
          expect(moved / solidOff, `${t.label} moved share of solid + metal`).toBeLessThanOrEqual(0.5);
          lines.push(`${t.label}: ${moved}/${solidOff} tris moved (${((100 * moved) / solidOff).toFixed(1)}%)`);
        }
      }
    }
    if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.FLOOD_REPORT) console.log(lines.join('\n'));
  }, 120_000);

  it('moving faces between batches never creates a duplicate face or a degenerate triangle', () => {
    const failures: string[] = [];
    for (const t of targets) {
      for (const rot of [0, 1]) {
        setFlood(true);
        const on = make(t, { rot });
        const four = [on.s, on.e, on.g, on.m];
        const hits = findCoplanarOverlaps(four);
        if (hits.length) failures.push(`${t.label} rot ${rot}: ${hits.length} coplanar overlaps`);
        const strict = coplanarHits(four, COPLANAR_STRICT);
        setFlood(false);
        const off = make(t, { rot });
        const strictOff = coplanarHits([off.s, off.e, off.g, off.m], COPLANAR_STRICT);
        // strict overlaps that already existed are not ours; the wash may not add any
        if (strict > strictOff) failures.push(`${t.label} rot ${rot}: strict overlaps ${strictOff} -> ${strict}`);
        const deg = four.reduce((n, x) => n + countDegenerate(x), 0);
        const degOff = [off.s, off.e, off.g, off.m].reduce((n, x) => n + countDegenerate(x), 0);
        if (deg > degOff) failures.push(`${t.label} rot ${rot}: degenerate triangles ${degOff} -> ${deg}`);
      }
    }
    expect(failures).toEqual([]);
  }, 120_000);

  it('the wash is deterministic: building twice gives identical vertices', () => {
    for (const t of targets.filter((_, i) => i % 4 === 0)) {
      setFlood(true);
      const a = make(t), b = make(t);
      expect(JSON.stringify([...a.e.pos]), t.label).toBe(JSON.stringify([...b.e.pos]));
      expect(JSON.stringify([...a.e.emis]), t.label).toBe(JSON.stringify([...b.e.emis]));
    }
  }, 60_000);
});

describe('floodlit town hall and wonders: metal-batch hero pieces (bronze statue, gold trident)', () => {
  const heroes = targets.filter((t) => METAL_HERO.has(t.st));

  it('covers the Solar Colossus and Poseidon\'s harbour', () => {
    expect(heroes.map((t) => t.st).sort()).toEqual(['poseidon_harbor', 'solar_colossus']);
  });

  it('a powered lot tags its bronze and gold pieces with the steady wash in place, in the metal batch', () => {
    const failures: string[] = [];
    for (const t of heroes) {
      for (const lod of [false, true]) {
        setFlood(true);
        const on = make(t, { lod });
        const wash = metalWash(on);
        if (wash < 24) failures.push(`${t.label} lod=${lod}: only ${wash} washed metal vertices`);
        // nothing in the metal batch may sit outside the wash band, and the wash is one of the two documented values
        const bad = [...new Set(metalTags(on).filter((e) => e !== 0 && !inWash(e)))];
        if (bad.length) failures.push(`${t.label} lod=${lod}: metal tags outside the wash band: ${bad.join(', ')}`);
        for (const e of new Set(metalTags(on).filter(inWash))) {
          if (Math.abs(e - FLOOD_CROWN_E) > 1e-12 && Math.abs(e - FLOOD_WASH_E) > 1e-12) failures.push(`${t.label} lod=${lod}: metal wash value ${e}`);
        }
        // a part with any tag must make the mesh builder upload aEmis; a part without one must not (no wasted attribute)
        for (const x of metalParts(on)) {
          const tagged = [...x.emis].some((e) => e > 0);
          if (tagged !== x.useEmis) failures.push(`${t.label} lod=${lod}: useEmis ${x.useEmis} but tagged ${tagged}`);
        }
        // the bronze and gold are still in the metal batch, not moved
        if (on.m.vertexCount === 0) failures.push(`${t.label} lod=${lod}: metal batch is empty`);
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);

  it('the old look (floodWash off) has no tag and no aEmis upload in the metal batch', () => {
    for (const t of heroes) {
      setFlood(false);
      const off = make(t, { lod: true });
      expect(metalTags(off).every((e) => e === 0), `${t.label} metal tags`).toBe(true);
      for (const x of metalParts(off)) expect(x.useEmis, `${t.label} useEmis`).toBe(false);
    }
  });

  it('by day nothing changes: every metal vertex keeps its position, normal and colour, and the triangle counts are equal', () => {
    const failures: string[] = [];
    for (const t of heroes) {
      for (const lod of [false, true]) {
        setFlood(false);
        const off = make(t, { lod });
        setFlood(true);
        const on = make(t, { lod });
        const a = metalParts(off), b = metalParts(on);
        if (a.length !== b.length) failures.push(`${t.label} lod=${lod}: metal parts ${a.length} -> ${b.length}`);
        a.forEach((x, i) => {
          const y = b[i];
          if (!y) return;
          if (x.vertexCount !== y.vertexCount) failures.push(`${t.label} lod=${lod} part ${i}: metal vertices ${x.vertexCount} -> ${y.vertexCount}`);
          // same bytes, in the same order: only the emissive tag may differ
          for (const k of ['pos', 'nor', 'col'] as const) {
            if (JSON.stringify([...x[k]]) !== JSON.stringify([...y[k]])) failures.push(`${t.label} lod=${lod} part ${i}: metal ${k} changed`);
          }
        });
        // the pieces never move between batches, so the glass batch and the metal triangle count are untouched too
        if (tris(a) !== tris(b)) failures.push(`${t.label} lod=${lod}: metal triangles ${tris(a)} -> ${tris(b)}`);
        const glass = (x: Built): string => JSON.stringify([x.g, x.g.lodNear, x.g.lodFar].map((y) => (y ? [y.vertexCount, [...y.pos], [...y.col], [...y.emis]] : null)));
        if (glass(off) !== glass(on)) failures.push(`${t.label} lod=${lod}: glass changed`);
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);

  it('washes what a draw writes into the metal batch\'s core, near-only and far-only scopes alike', () => {
    const col = rgb('#b08040');
    const build = (o: Opts): Built =>
      buildLot('wonder', (lot) => {
        const { f } = lot;
        floodWash(lot, FLOOD_CROWN_E, (bat) => {
          f.box(bat, 0, 0, 0, 0.2, 0.2, 0.2, col);
          detail(f, () => f.box(bat, 0.3, 0, 0, 0.1, 0.1, 0.1, col));
          farOnly(f, () => f.box(bat, -0.3, 0, 0, 0.1, 0.1, 0.1, col));
        }, f.b.m);
      }, 1, 1, { lod: true, ...o });
    setFlood(true);
    const on = build({});
    for (const [name, part] of [['core', on.m], ['near', on.m.lodNear!], ['far', on.m.lodFar!]] as Array<[string, GeoBatch]>) {
      expect(part.vertexCount, `${name} has its box`).toBeGreaterThan(0);
      expect([...part.emis].every((e) => e === FLOOD_CROWN_E), `${name} fully washed`).toBe(true);
      expect(part.useEmis, `${name} useEmis`).toBe(true);
    }
    // nothing leaked into the emissive batch: the pieces stayed in metal
    expect(tris([on.e, on.e.lodNear!, on.e.lodFar!]), 'emissive batch untouched').toBe(0);
    // the same lot dark, or with the switch off, is plain metal
    for (const [label, o, flood] of [['unpowered', { lit: 0 }, true], ['abandoned', { abandoned: true }, true], ['damaged', { damaged: true }, true], ['scorched', { scorched: true }, true], ['switch off', {}, false]] as Array<[string, Opts, boolean]>) {
      setFlood(flood);
      const dark = build(o);
      expect(metalTags(dark).every((e) => e === 0), `${label} metal tags`).toBe(true);
      for (const x of metalParts(dark)) expect(x.useEmis, `${label} useEmis`).toBe(false);
      expect(tris(metalParts(dark)), `${label} metal triangles`).toBe(tris(metalParts(on)));
    }
  });
});

describe('floodlit town hall and wonders: dark lots stay dark', () => {
  const states: Array<[string, Opts]> = [
    ['unpowered', { lit: 0 }],
    ['powered but abandoned', { lit: 0.7, abandoned: true }],
    ['unpowered and abandoned', { lit: 0, abandoned: true }],
    ['damaged', { lit: 0.2, damaged: true }],
    ['powered but damaged', { lit: 0.7, damaged: true }],
    ['burning', { lit: 0, scorched: true }],
  ];

  it('emit exactly zero emissive (smoke aside) in every dark state, with the wash on', () => {
    const failures: string[] = [];
    for (const t of targets) {
      for (const [name, o] of states) {
        setFlood(true);
        const b = make(t, o);
        const worst = Math.max(0, ...tags(b));
        if (worst !== 0) failures.push(`${t.label} ${name}: max emissive ${worst}`);
        if (washVerts(b) !== 0) failures.push(`${t.label} ${name}: wash vertices`);
      }
    }
    expect(failures).toEqual([]);
  }, 120_000);

  it('the metal batch of a dark statue or trident has zero tags and no aEmis upload, in every dark state', () => {
    const failures: string[] = [];
    for (const t of targets.filter((x) => METAL_HERO.has(x.st))) {
      for (const [name, o] of states) {
        for (const lod of [false, true]) {
          setFlood(true);
          const b = make(t, { ...o, lod });
          if (b.m.vertexCount === 0) failures.push(`${t.label} ${name}: no metal drawn, nothing to check`);
          if (metalTags(b).some((e) => e !== 0)) failures.push(`${t.label} ${name} lod=${lod}: metal tag above zero`);
          for (const x of metalParts(b)) if (x.useEmis) failures.push(`${t.label} ${name} lod=${lod}: metal batch would upload aEmis`);
        }
      }
    }
    expect(failures).toEqual([]);
  }, 120_000);

  it('a battle-scorched lot (soot tint, which skips glowing vertices) keeps its walls solid: no wash', () => {
    for (const t of targets.filter((_, i) => i % 3 === 0)) {
      for (const hp of [66, 30, 0]) {
        setFlood(true);
        const b = make(t, { hp });
        expect(washVerts(b), `${t.label} hp ${hp}`).toBe(0);
      }
      setFlood(true);
      expect(washVerts(make(t, { hp: 67 })), `${t.label} hp 67 (untouched)`).toBeGreaterThan(0);
    }
  });

  it('a dark lot is byte-identical with the wash on and off', () => {
    const failures: string[] = [];
    for (const t of targets) {
      for (const [name, o] of states.slice(0, 4)) {
        setFlood(false);
        const off = make(t, o);
        setFlood(true);
        const on = make(t, o);
        const key = (b: Built): string => JSON.stringify(b.all.map((x) => [x.vertexCount, [...x.pos], [...x.col], [...x.emis]]));
        if (key(on) !== key(off)) failures.push(`${t.label} ${name}`);
      }
    }
    expect(failures).toEqual([]);
  }, 120_000);
});

/* ------------------------------------------------------------------------------------------ */
/* Through the real chunk build (render3dProbe): town halls and wonders on a flat patch        */
/* ------------------------------------------------------------------------------------------ */
describe('floodlit town hall and wonders: real chunk build', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });
  afterAll(() => {
    setCivicVariantOverride(null);
    setFlood(undefined);
  });

  /** Places a wonder on its fixed footprint (every tile carries the origin and size, as the game does). */
  function placeWonder(st: StructureType, era: number, powered: boolean): void {
    const dims = getFixedMultiTileDims(st) ?? { w: 1, h: 1 };
    for (let dy = 0; dy < dims.h; dy++) {
      for (let dx = 0; dx < dims.w; dx++) {
        const t = place(world, OX + dx, OY + dy, st, era, powered);
        if (dims.w * dims.h > 1) {
          t.multiTileOrigin = { x: OX, y: OY };
          t.multiTileSize = dims;
        }
      }
    }
  }

  it('town halls (both designs, eras 1-5) and every wonder glow when powered and are exactly dark when not', () => {
    const failures: string[] = [];
    const cases: Array<[StructureType, number, number | null]> = [];
    for (const v of [0, 1]) for (const era of [1, 2, 3, 4, 5]) cases.push(['town_hall', era, v]);
    for (const era of [2, 4, 5]) cases.push(['wonder', era, null]);
    for (const st of ['solar_colossus', 'poseidon_harbor', 'titan_foundry', 'world_tree_sanctum'] as StructureType[]) cases.push([st, 5, null]);
    for (const [st, era, variant] of cases) {
      setCivicVariantOverride(variant);
      for (const powered of [true, false]) {
        resetPatch(world);
        world.tiles[OY + 4][OX].structure = 'road';
        if (st === 'town_hall') place(world, OX, OY, st, era, powered);
        else placeWonder(st, era, powered);
        const b = build(world, mesh);
        const label = `${st} design=${variant} era=${era} powered=${powered}`;
        const all = [b.solid, b.emissive, b.glass, b.metal];
        const wash = b.emissive.emis.filter((e) => inWash(e)).length;
        if (powered && wash < 24) failures.push(`${label}: only ${wash} wash vertices`);
        if (METAL_HERO.has(st)) {
          // the bronze statue and gold trident stay in the metal batch and are tagged there
          const washedMetal = [...b.metal.emis].filter((e) => inWash(e)).length;
          if (powered && washedMetal < 24) failures.push(`${label}: only ${washedMetal} washed metal vertices`);
          if (powered && !b.metal.useEmis) failures.push(`${label}: washed metal batch would not upload aEmis`);
          if (!powered && (b.metal.useEmis || [...b.metal.emis].some((e) => e !== 0))) failures.push(`${label}: dark metal batch carries a tag`);
        }
        if (!powered) {
          const worst = Math.max(0, ...all.flatMap((x) => [...x.emis].filter((e) => !isSmokeEmis(e))));
          if (worst !== 0) failures.push(`${label}: dark lot emits ${worst}`);
          // the town hall has no smoke, so the probe's plain maximum must be zero as well
          if (st === 'town_hall' && maxEmis(b) !== 0) failures.push(`${label}: maxEmis ${maxEmis(b)}`);
        }
        const hits = findCoplanarOverlaps(all);
        if (hits.length) failures.push(`${label}: ${hits.length} coplanar overlaps`);
      }
    }
    setCivicVariantOverride(null);
    expect(failures).toEqual([]);
  }, 120_000);
});
