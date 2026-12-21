/**
 * [feat-resource-deposits-fish-game] 3D look for the Hunting Lodge (Task 8): a log cabin with a steep roof, antlers over
 * the door, a drying rack with a hide, a woodpile and a small static chimney. Every era 1 to 5 x powered / unpowered x
 * the four road facings is overlap-free, non-degenerate, finite, inside its lot and dark when boarded; the only glow is
 * one steady lamp at the doorway; the silhouette has a roof taller than its walls; it stays under its triangle budget,
 * its fine props (rack, woodpile, antlers) are near-only with a plainer far view, and it differs from the Lumber Mill
 * stand-in it replaced. Nothing animates: no smoke, no flag cloth, no beams, and the geometry is the same in every era.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { HUNTING_BUILDERS, LODGE_DOOR } from '../render3d/buildings/huntingBuildings.ts';
import { Frame, hash01, localSides, type Lot } from '../render3d/buildings/kit.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { BUILDING_BUILDERS } from '../render3d/buildings/registry.ts';
import { INDUSTRIAL_BUILDERS } from '../render3d/buildings/industrial.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import type { StructureType, Tile } from '../types.ts';
import { OX, OY, build, countDegenerate, findCoplanarOverlaps, maxEmis, resetPatch, resetTile } from './helpers/render3dProbe.ts';

const ST = 'hunting_lodge' as const;
const MIN_ERA = STRUCTURE_DEFS[ST].minEra;
const BUDGET = 2500;
const FACINGS: Array<[number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];
/** The steady glow band starts here; anything between 0 and this is the flickering neon / window band. */
const STEADY_GLOW = 2.5;

/** Local frame vectors for a rotation, read off `Frame` itself: V points at the street, U across the lot. */
function frameVecs(rot: number): { ux: number; uz: number; vx: number; vz: number } {
  const f = new Frame({ s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() }, 0, 0, 0, rot);
  return { ux: f.Ux, uz: f.Uz, vx: f.Vx, vz: f.Vz };
}

interface LocalVert {
  u: number;
  v: number;
  y: number;
  e: number;
}

/** Every vertex of `bats` in the lot's local frame (u across, v toward the street, y above the lot base). */
function localVerts(bats: GeoBatch[], cx: number, cz: number, rot: number): LocalVert[] {
  const { ux, uz, vx, vz } = frameVecs(rot);
  const out: LocalVert[] = [];
  for (const bat of bats) {
    for (let i = 0; i < bat.pos.length; i += 3) {
      const dx = bat.pos[i] - cx, dz = bat.pos[i + 2] - cz;
      out.push({ u: dx * ux + dz * uz, v: dx * vx + dz * vz, y: bat.pos[i + 1], e: bat.emis[i / 3] ?? 0 });
    }
  }
  return out;
}

const triOf = (bats: GeoBatch[]): number => bats.reduce((n, x) => n + x.pos.length / 9, 0);
const emisOf = (bats: GeoBatch[]): number => {
  let m = 0;
  for (const bat of bats) for (const e of bat.emis) m = Math.max(m, e);
  return m;
};

/** The roof: every triangle whose face is tilted (neither a wall nor a flat top), so the antlers' slanted tines (near only) are not in it. */
function roofSpan(bats: GeoBatch[]): { peak: number; eave: number; top: number; base: number } {
  let peak = -Infinity, eave = Infinity, top = -Infinity, base = Infinity;
  for (const bat of bats) {
    for (let i = 0; i < bat.pos.length; i += 9) {
      const ny = Math.abs(bat.nor[i + 1]);
      for (const k of [1, 4, 7]) {
        const y = bat.pos[i + k];
        top = Math.max(top, y);
        base = Math.min(base, y);
        if (ny > 0.2 && ny < 0.95) {
          peak = Math.max(peak, y);
          eave = Math.min(eave, y);
        }
      }
    }
  }
  return { peak, eave, top, base };
}

describe('Hunting Lodge 3D look', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });

  type Mood = 'ok' | 'damaged' | 'abandoned';

  function setup(st: StructureType, era: number, powered: boolean, frontDx = 0, frontDy = 1, mood: Mood = 'ok'): void {
    resetPatch(world);
    world.tiles[OY + frontDy][OX + frontDx].structure = 'road';
    const t: Tile = world.tiles[OY][OX];
    t.structure = st;
    t.structureEra = era as Tile['structureEra'];
    t.level = 1;
    t.powered = powered;
    t.vacantSince = mood === 'abandoned' ? 1 : undefined;
    t.maxHp = STRUCTURE_DEFS[st].maxHp;
    t.hp = Math.round(t.maxHp * (mood === 'damaged' ? 0.2 : 1));
  }

  const solids = (b: ChunkBatches) => [b.solid, b.emissive, b.glass, b.metal];
  const triCount = (b: ChunkBatches): number => triOf(solids(b));

  it('the registry routes the Hunting Lodge to its own builder, not the Lumber Mill stand-in', () => {
    expect(BUILDING_BUILDERS.hunting_lodge).toBe(HUNTING_BUILDERS.hunting_lodge);
    expect(HUNTING_BUILDERS.hunting_lodge).not.toBe(INDUSTRIAL_BUILDERS.lumber_camp);
  });

  it(`every era x power x facing is overlap-free, non-degenerate, finite, inside its lot and under ${BUDGET} triangles`, () => {
    const failures: string[] = [];
    for (let era = MIN_ERA; era <= 5; era++) {
      for (const powered of [true, false]) {
        for (const [fx, fy] of FACINGS) {
          setup(ST, era, powered, fx, fy);
          const b = build(world, mesh);
          const label = `era=${era} powered=${powered} front=${fx},${fy}`;
          const all = solids(b);
          const tris = triCount(b);
          if (tris < 100) failures.push(`${label}: only ${tris} triangles`);
          if (tris > BUDGET) failures.push(`${label}: ${tris} triangles over the ${BUDGET} budget`);
          const hits = findCoplanarOverlaps(all);
          if (hits.length) failures.push(`${label}: ${hits.length} coplanar overlaps`);
          for (const batch of all) if (countDegenerate(batch) > 0) failures.push(`${label}: degenerate triangles`);
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
          for (const batch of all) {
            for (let i = 0; i < batch.pos.length; i += 3) {
              const x = batch.pos[i], yv = batch.pos[i + 1], z = batch.pos[i + 2];
              if (!Number.isFinite(x) || !Number.isFinite(yv) || !Number.isFinite(z)) failures.push(`${label}: NaN`);
              minX = Math.min(minX, x);
              maxX = Math.max(maxX, x);
              minZ = Math.min(minZ, z);
              maxZ = Math.max(maxZ, z);
            }
          }
          if (minX < OX - 0.03 || maxX > OX + 1.03 || minZ < OY - 0.03 || maxZ > OY + 1.03) {
            failures.push(`${label}: outside lot x ${minX.toFixed(3)}..${maxX.toFixed(3)} z ${minZ.toFixed(3)}..${maxZ.toFixed(3)}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('an unpowered lodge has nothing emissive, and a powered one glows only at one steady doorway lamp', () => {
    const failures: string[] = [];
    for (let era = MIN_ERA; era <= 5; era++) {
      for (let rot = 0; rot < 4; rot++) {
        const [fx, fy] = FACINGS[rot];
        setup(ST, era, false, fx, fy);
        const dark = build(world, mesh);
        if (maxEmis(dark) > 0) failures.push(`era=${era} rot=${rot}: emissive ${maxEmis(dark)} on an unpowered lot`);
        if (dark.emissive.pos.length > 0) failures.push(`era=${era} rot=${rot}: emissive geometry on an unpowered lot`);

        setup(ST, era, true, fx, fy);
        const lit = build(world, mesh);
        const label = `era=${era} rot=${rot}`;
        // Only the steady band: no neon / window band (below 2.5) and no smoke band (16 and up).
        for (const batch of solids(lit)) {
          for (const e of batch.emis) if (e > 0 && (e < STEADY_GLOW || e >= 4)) failures.push(`${label}: emissive ${e} is outside the steady band`);
        }
        if (maxEmis(lit) < STEADY_GLOW) failures.push(`${label}: no steady glow when powered (${maxEmis(lit)})`);
        // Emissive geometry is the one lamp: a handful of triangles, lamp sized, on the street wall at door height.
        const glowTris = solids(lit).reduce((n, bat) => {
          let c = 0;
          for (let i = 0; i < bat.emis.length; i += 3) if (bat.emis[i] > 0) c++;
          return n + c;
        }, 0);
        if (glowTris < 1 || glowTris > 24) failures.push(`${label}: ${glowTris} glowing triangles, want one small lamp`);
        // Heights are measured from the lot's own base (the ground pad), not from world zero.
        const verts = localVerts(solids(lit), OX + 0.5, OY + 0.5, rot);
        const baseY = Math.min(...verts.map((p) => p.y));
        const glow = verts.filter((p) => p.e > 0).map((p) => ({ ...p, y: p.y - baseY }));
        if (glow.length === 0) {
          failures.push(`${label}: no glowing vertices`);
          continue;
        }
        const span = (k: 'u' | 'v' | 'y'): number => Math.max(...glow.map((p) => p[k])) - Math.min(...glow.map((p) => p[k]));
        const mid = (k: 'u' | 'v' | 'y'): number => (Math.max(...glow.map((p) => p[k])) + Math.min(...glow.map((p) => p[k]))) / 2;
        if (span('u') > 0.05 || span('v') > 0.05 || span('y') > 0.05) failures.push(`${label}: glow is bigger than a lamp (${span('u').toFixed(3)} x ${span('y').toFixed(3)} x ${span('v').toFixed(3)})`);
        // On the street wall itself, and beside the door on its +u side (away from the window): clear of the door frame
        // (a hand's width from its centre along the wall) but no further, so a lamp moved to the other side fails.
        if (Math.abs(mid('v') - LODGE_DOOR.v) > 0.03) failures.push(`${label}: glow is not on the street wall (v ${mid('v').toFixed(3)}, the wall is at ${LODGE_DOOR.v})`);
        if (!(mid('y') > 0.05 && mid('y') < 0.2)) failures.push(`${label}: glow is not at doorway height (y ${mid('y').toFixed(3)})`);
        const beside = mid('u') - LODGE_DOOR.u;
        if (!(beside > 0.05 && beside < 0.1)) failures.push(`${label}: glow is not just beside the door on its +u side (${beside.toFixed(3)} from the door centre along the wall)`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('a damaged or abandoned lodge stays dark even with power', () => {
    for (let era = MIN_ERA; era <= 5; era++) {
      for (const mood of ['damaged', 'abandoned'] as const) {
        setup(ST, era, true, 0, 1, mood);
        const b = build(world, mesh);
        expect(maxEmis(b), `era ${era} ${mood}`).toBe(0);
        expect(findCoplanarOverlaps(solids(b)), `era ${era} ${mood} overlaps`).toEqual([]);
      }
    }
  });

  it('draws nothing that animates: no beams, no flag cloth, no smoke', () => {
    for (let era = MIN_ERA; era <= 5; era++) {
      setup(ST, era, true);
      const b = build(world, mesh);
      expect(b.beam?.pos.length ?? 0).toBe(0);
      // Smoke puffs and other moving things ride the emissive channel at 16 and up.
      expect(Math.max(...solids(b).map((batch) => emisOf([batch]))), `era ${era} emissive band`).toBeLessThan(16);
    }
  });

  it('builds the same mesh twice (no randomness in the geometry)', () => {
    setup(ST, 3, true, 1, 0);
    const a = build(world, mesh);
    const posA = solids(a).map((x) => Array.from(x.pos));
    const colA = solids(a).map((x) => Array.from(x.col));
    setup(ST, 3, true, 1, 0);
    const c = build(world, mesh);
    const same = (got: number[][], want: number[][]): boolean => got.length === want.length && got.every((arr, k) => arr.length === want[k].length && arr.every((x, i) => x === want[k][i]));
    expect(same(solids(c).map((x) => Array.from(x.pos)), posA), 'same positions').toBe(true);
    expect(same(solids(c).map((x) => Array.from(x.col)), colA), 'same colours').toBe(true);
  });

  it('differs from the Lumber Mill stand-in it replaced', () => {
    for (let era = MIN_ERA; era <= 5; era++) {
      setup(ST, era, true);
      const lodge = triCount(build(world, mesh));
      setup('lumber_camp', era, true);
      const mill = triCount(build(world, mesh));
      expect(lodge, `era ${era}`).not.toBe(mill);
    }
  });

  /**
   * LOD views, built the way the renderer does (`enableLod()` batches): near = core + lodNear (detail props), far =
   * core + lodFar (the stand-ins). Nothing above builds with LOD, so `detail()` / `farOnly()` are only exercised here.
   */
  describe('near and far LOD views', () => {
    const N = 14;
    const NONE = [false, false, false, false];
    const TX = 5, TY = 5;
    type Views = { near: GeoBatch[]; far: GeoBatch[]; standIn: GeoBatch[]; core: GeoBatch[] };

    /** `at` stands the lot on another tile; `flatTint` holds the per-lot tint still, so only the tile can change a colour. */
    function buildLod(era: number, powered: boolean, rot: number, mood: Mood | 'scorched' = 'ok', at: { tx: number; ty: number; flatTint?: boolean } = { tx: TX, ty: TY }): Views {
      const tiles = Array.from({ length: N }, (_, y) =>
        Array.from({ length: N }, (_, x) => ({ x, y, structure: 'none', zone: 'none', level: 1, multiTileOrigin: null }) as unknown as Tile)
      );
      const mk = (): GeoBatch => new GeoBatch().enableLod();
      const b = { s: mk(), e: mk(), g: mk(), m: mk() };
      const f = new Frame(b, at.tx + 0.5, at.ty + 0.5, 0, rot);
      const damaged = mood === 'damaged';
      const abandoned = mood === 'abandoned';
      const scorched = mood === 'scorched';
      const lot: Lot = {
        t: tiles[at.ty][at.tx], st: ST, tx: at.tx, ty: at.ty, w: 1, h: 1, y0: 0, f, hu: 0.5, hv: 0.5,
        style: 'brick', theme: 'auto_era', level: 1, density: 1, era,
        r: (salt: number) => (at.flatTint ? 0.5 : hash01(at.tx, at.ty, salt)),
        tiles, state: undefined as never,
        waterSides: localSides(NONE, rot), waterWorld: NONE, railSides: localSides(NONE, rot), railWorld: NONE,
        lit: powered && mood === 'ok' ? 0.7 : 0, abandoned, damaged, scorched,
        civCol: rgb('#3b82f6'), season: 'Summer',
      };
      HUNTING_BUILDERS[ST](lot);
      const view = (kind: 'lodNear' | 'lodFar'): GeoBatch[] => {
        const out: GeoBatch[] = [];
        for (const bat of [b.s, b.e, b.g, b.m]) {
          out.push(bat);
          const child = bat[kind];
          if (child) out.push(child);
        }
        return out;
      };
      return {
        near: view('lodNear'),
        far: view('lodFar'),
        standIn: [b.s.lodFar!, b.e.lodFar!, b.g.lodFar!, b.m.lodFar!],
        core: [b.s, b.e, b.g, b.m],
      };
    }

    it('the far view is cheaper than the near view, and both views are clean, inside the lot and glow only when powered', () => {
      const failures: string[] = [];
      for (let era = MIN_ERA; era <= 5; era++) {
        for (const powered of [true, false]) {
          for (let rot = 0; rot < 4; rot++) {
            const label = `era=${era} powered=${powered} rot=${rot}`;
            const v = buildLod(era, powered, rot);
            const near = triOf(v.near), far = triOf(v.far);
            if (!(far < near)) failures.push(`${label}: far ${far} triangles is not below near ${near}`);
            if (far > near * 0.6) failures.push(`${label}: far ${far} is over 60% of near ${near}, so it is not plainer`);
            if (far < 40) failures.push(`${label}: far view has only ${far} triangles`);
            if (near > BUDGET) failures.push(`${label}: near view ${near} triangles is over the ${BUDGET} budget`);
            // The far-only stand-in (a plain trophy bar over the door) exists.
            if (triOf(v.standIn) < 8) failures.push(`${label}: only ${triOf(v.standIn)} far-only stand-in triangles`);
            for (const [name, bats] of [['near', v.near], ['far', v.far]] as Array<[string, GeoBatch[]]>) {
              const hits = findCoplanarOverlaps(bats);
              if (hits.length) failures.push(`${label} ${name}: ${hits.length} coplanar overlaps`);
              let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
              for (const bat of bats) {
                if (countDegenerate(bat) > 0) failures.push(`${label} ${name}: degenerate triangles`);
                for (let i = 0; i < bat.pos.length; i += 3) {
                  const x = bat.pos[i], y = bat.pos[i + 1], z = bat.pos[i + 2];
                  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) failures.push(`${label} ${name}: non-finite`);
                  minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
                }
              }
              if (minX < TX - 0.03 || maxX > TX + 1.03 || minZ < TY - 0.03 || maxZ > TY + 1.03) {
                failures.push(`${label} ${name}: outside lot x ${minX.toFixed(3)}..${maxX.toFixed(3)} z ${minZ.toFixed(3)}..${maxZ.toFixed(3)}`);
              }
              const glow = emisOf(bats);
              if (powered && glow < STEADY_GLOW) failures.push(`${label} ${name}: powered glow ${glow} missing from this view`);
              if (!powered && glow > 0) failures.push(`${label} ${name}: emissive ${glow} on a dark lot`);
            }
          }
        }
      }
      expect(failures).toEqual([]);
    });

    it('a damaged, abandoned or scorched lodge is dark in both LOD views', () => {
      for (let era = MIN_ERA; era <= 5; era++) {
        for (const mood of ['damaged', 'abandoned', 'scorched'] as const) {
          const v = buildLod(era, true, 0, mood);
          expect(emisOf(v.near), `era ${era} ${mood} near`).toBe(0);
          expect(emisOf(v.far), `era ${era} ${mood} far`).toBe(0);
        }
      }
    });

    it('the drying rack, hide and woodpile exist only in the near view', () => {
      for (let era = MIN_ERA; era <= 5; era++) {
        for (let rot = 0; rot < 4; rot++) {
          const v = buildLod(era, true, rot);
          // The yard in front of the door, above the ground pad: left of the door holds the woodpile, right of it the rack.
          const yard = (bats: GeoBatch[], side: 'left' | 'right'): number =>
            localVerts(bats, TX + 0.5, TY + 0.5, rot).filter((p) => p.v > 0.02 && p.y > 0.02 && (side === 'left' ? p.u < -0.12 : p.u > 0.12)).length;
          expect(yard(v.near, 'left'), `era ${era} rot ${rot} woodpile near`).toBeGreaterThan(20);
          expect(yard(v.near, 'right'), `era ${era} rot ${rot} rack near`).toBeGreaterThan(20);
          expect(yard(v.far, 'left'), `era ${era} rot ${rot} woodpile far`).toBe(0);
          expect(yard(v.far, 'right'), `era ${era} rot ${rot} rack far`).toBe(0);
        }
      }
    });

    it('has a steep roof whose peak stands taller than the walls, with a small chimney above it', () => {
      for (let era = MIN_ERA; era <= 5; era++) {
        const v = buildLod(era, true, 0);
        const { peak, eave, top, base } = roofSpan(v.far);
        expect(Number.isFinite(peak), `era ${era} has a sloped roof`).toBe(true);
        const rise = peak - eave;
        const walls = eave - base;
        expect(rise, `era ${era} roof rise`).toBeGreaterThan(0.15);
        expect(rise, `era ${era} roof is taller than the walls it sits on`).toBeGreaterThan(walls);
        // The chimney is the highest thing on the lot, but small: it clears the roof slope without becoming a tower.
        expect(top - peak, `era ${era} chimney clears the roof`).toBeGreaterThan(0.02);
        expect(top - peak, `era ${era} chimney stays small`).toBeLessThan(0.15);
      }
    });

    it('antlers hang over the door in the near view and a plain trophy bar stands in for them far away', () => {
      for (let rot = 0; rot < 4; rot++) {
        const v = buildLod(3, true, rot);
        const over = (bats: GeoBatch[]): number =>
          localVerts(bats, TX + 0.5, TY + 0.5, rot).filter((p) => p.v > -0.12 && p.v < 0 && p.u > -0.25 && p.u < 0 && p.y > 0.14 && p.y < 0.2).length;
        const nearOver = over(v.near), farOver = over(v.far);
        expect(nearOver, `rot ${rot} antlers near`).toBeGreaterThan(40);
        expect(farOver, `rot ${rot} trophy bar far`).toBeGreaterThan(0);
        expect(farOver, `rot ${rot} far stays plainer than near`).toBeLessThan(nearOver);
      }
    });

    it('the era shifts the colours only: the shape is identical in every era, the log, timber and stone colours are not', () => {
      const ref = buildLod(MIN_ERA, true, 0);
      const sameShape = (a: GeoBatch[], b: GeoBatch[]): boolean =>
        a.length === b.length && a.every((bat, k) => bat.pos.length === b[k].pos.length && Array.from(bat.pos).every((x, i) => x === b[k].pos[i]));
      const seen = new Set<string>();
      for (let era = MIN_ERA; era <= 5; era++) {
        const v = buildLod(era, true, 0);
        expect(sameShape(v.near, ref.near), `era ${era} has the same geometry as era ${MIN_ERA}`).toBe(true);
        seen.add(v.near.map((x) => Array.from(x.col).map((c) => c.toFixed(3)).join(',')).join('|'));
      }
      // Every era has its own palette.
      expect(seen.size).toBe(5 - MIN_ERA + 1);
    });

    /** The bone-coloured trophy bar, the only thing drawn in the far view alone: authored in this exact colour. */
    const BONE = rgb('#d9cfb8');
    const SPOTS: Array<[number, number]> = [];
    for (let ty = 2; ty < 12; ty++) for (let tx = 2; tx < 12; tx++) SPOTS.push([tx, ty]);
    const hex = (c: number[]): string => c.map((x) => x.toFixed(3)).join(',');

    it('control: the city colour grade does recolour a pale wall by tile, so the test below has something to catch', () => {
      const seen = new Set<string>();
      for (const [tx, ty] of SPOTS) {
        const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
        new Frame(b, tx + 0.5, ty + 0.5, 0, 0).box(b.s, 0, 0, 0, 0.1, 0.1, 0.1, BONE);
        seen.add(hex(Array.from(b.s.col).slice(0, 3)));
      }
      expect(seen.size, 'one pale colour, drawn through a plain Frame on 100 tiles').toBeGreaterThan(3);
    });

    it('keeps its authored colours wherever it stands: the city colour grade never recolours the lodge', () => {
      // Without the keepColours wrapper the pale trophy bar takes a hue picked from its tile. The per-lot tint is held
      // flat so that the tile is the only thing that could move a colour, and every colour is compared, near and far.
      const colours = (v: Views): number[] => [...v.near, ...v.far].flatMap((bat) => Array.from(bat.col));
      const ref = colours(buildLod(3, true, 0, 'ok', { tx: SPOTS[0][0], ty: SPOTS[0][1], flatTint: true }));
      expect(ref.length).toBeGreaterThan(1000);
      const recoloured: string[] = [];
      const offPalette: string[] = [];
      for (const [tx, ty] of SPOTS) {
        const v = buildLod(3, true, 0, 'ok', { tx, ty, flatTint: true });
        const got = colours(v);
        if (got.length !== ref.length || got.some((c, i) => c !== ref[i])) recoloured.push(`${tx},${ty}`);
        // And the far-only bar is the authored bone colour on every face, not just the same colour as at the first tile.
        for (const bat of v.standIn) {
          for (let i = 0; i < bat.col.length; i += 3) {
            if (Math.abs(bat.col[i] - BONE[0]) + Math.abs(bat.col[i + 1] - BONE[1]) + Math.abs(bat.col[i + 2] - BONE[2]) > 1e-3) {
              offPalette.push(`${tx},${ty}`);
              break;
            }
          }
        }
      }
      expect(recoloured, 'tiles where the lodge came out in other colours than at the first tile').toEqual([]);
      expect(offPalette, 'tiles where the far trophy bar is not its authored bone colour').toEqual([]);
    });
  });
});
