/**
 * Road wear (docs/superpowers/plans/2026-12-20-3d-polish-design.md, section 2): carriageway vertices get a continuous
 * world-space value and warmth field plus a junction stain, as a pure vertex-colour post-tint of the surface road
 * builder. Nothing is added to the geometry, the stripes and sidewalks stay crisp, and an avenue must never read as a
 * street (or the reverse) at any wear value.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { type RGB, rgb } from '../render3d/geoKit.ts';
import type { PerfAB } from '../render3d/perf/perfFlags.ts';
import {
  ROAD_JUNCTION_STAIN,
  ROAD_WEAR_AMP,
  ROAD_WEAR_FINE_AMP,
  ROAD_WEAR_WARM,
  roadWearFactor,
} from '../render3d/roads/surfaceRoads.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { WorldState } from '../sim/engine.ts';
import type { RoadStyle, Tile } from '../types.ts';
import { ctxFor, resetTile } from './helpers/render3dProbe.ts';

type Road = [x: number, y: number, style: RoadStyle];

/** The patch lives in chunk (1, 1): tiles 16..31 on both axes. */
const CX = 1;
const CY = 1;
const LO = CX * CHUNK;

const BASE_STREET = rgb('#495059');
const BASE_AVENUE = rgb('#3d434b');
const BASE_COBBLE = rgb('#bdb094');
const EPS = 1e-9;

const luma = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

interface Snap {
  n: number;
  pos: Float64Array;
  col: Float64Array;
}

function setAB(ab: PerfAB | undefined): void {
  (globalThis as { __perfAB?: PerfAB }).__perfAB = ab;
}

/** Vertex indices of `snap` whose colour is exactly `c` (the flat, un-worn carriageway colour). */
function withColour(snap: Snap, c: RGB): number[] {
  const out: number[] = [];
  for (let i = 0; i < snap.n; i++) {
    if (Math.abs(snap.col[i * 3] - c[0]) < EPS && Math.abs(snap.col[i * 3 + 1] - c[1]) < EPS && Math.abs(snap.col[i * 3 + 2] - c[2]) < EPS) out.push(i);
  }
  return out;
}

/** Builds the road chunk(s) of `world` and returns a copy of their concatenated ground batches. */
function snapshot(world: WorldState, mesh: TerrainMeshCache, chunks: ReadonlyArray<readonly [number, number]>, wearOn: boolean): Snap {
  world.districts = [];
  world.markAllRenderDirty();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  setAB(wearOn ? undefined : { roadWear: false });
  const pos: number[] = [];
  const col: number[] = [];
  for (const [cx, cy] of chunks) {
    const ctx = ctxFor(world, mesh, cx, cy);
    buildRoadsChunk(ctx);
    pos.push(...ctx.batches.ground.pos);
    col.push(...ctx.batches.ground.col);
  }
  return { n: pos.length / 3, pos: Float64Array.from(pos), col: Float64Array.from(col) };
}

/** Every street-coloured vertex of a plain (armCount < 3) road follows the field exactly: value factor, warm shift. */
function expectFollowsField(on: Snap, idx: number[], base: RGB): void {
  for (const i of idx) {
    const x = on.pos[i * 3];
    const z = on.pos[i * 3 + 2];
    const gr = on.col[i * 3 + 1] / base[1];
    expect(gr).toBeCloseTo(roadWearFactor(x, z), 9);
    const warmR = on.col[i * 3] / base[0] / gr - 1;
    const warmB = 1 - on.col[i * 3 + 2] / base[2] / gr;
    expect(warmR).toBeGreaterThanOrEqual(-EPS);
    expect(warmR).toBeLessThanOrEqual(ROAD_WEAR_WARM + EPS);
    expect(warmB).toBeCloseTo(warmR, 9);
  }
}

describe('road wear (vertex colour only)', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    mesh = new TerrainMeshCache();
  });
  afterEach(() => setAB(undefined));

  /** Clears the patch (chunk (1, 1) plus a one-tile margin) to bare flat grass. */
  function clearPatch(): void {
    for (let y = LO - 1; y <= LO + CHUNK; y++) {
      for (let x = LO - 1; x <= LO + CHUNK; x++) {
        const t = world.tiles[y][x];
        resetTile(t);
        t.roadStyle = undefined;
        t.roadDir = undefined;
        t.curveGeom = undefined;
        t.elevatedDeck = undefined;
        t.tunnelTube = undefined;
        t.isTunnel = undefined;
        t.hasOverpass = undefined;
        t.hasRailCrossing = undefined;
        t.hasBusStop = undefined;
        t.hasSubwayStation = undefined;
        t.manualStopKind = undefined;
        t.tramRouteMask = undefined;
        t.sunkenHighway = undefined;
        t.hasBikeLane = undefined;
      }
    }
  }

  function lay(roads: Road[]): void {
    for (const [x, y, style] of roads) {
      const t = world.tiles[y][x];
      t.structure = 'road';
      t.roadStyle = style;
      t.level = 2;
    }
  }

  function buildGround(roads: Road[], wearOn: boolean, raise: ReadonlyArray<readonly [number, number, Tile['elevation']]> = []): Snap {
    clearPatch();
    lay(roads);
    for (const [x, y, elevation] of raise) world.tiles[y][x].elevation = elevation;
    return snapshot(world, mesh, [[CX, CY]], wearOn);
  }

  const asphaltLayout = (): Road[] => {
    const r: Road[] = [];
    for (let x = 17; x <= 29; x++) r.push([x, 18, 'street']);
    for (let x = 17; x <= 29; x++) r.push([x, 22, 'avenue_4lane']);
    // 4-way street junction centred on tile (24, 26) and a 4-way avenue junction centred on tile (19, 26)
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      r.push([24 + dx, 26 + dy, 'street']);
      r.push([19 + dx, 26 + dy, 'avenue_4lane']);
    }
    return r;
  };

  describe('roadWearFactor', () => {
    it('stays within +-(amp + fine amp) over a 512 x 512 sample and actually varies', () => {
      const bound = ROAD_WEAR_AMP + ROAD_WEAR_FINE_AMP;
      expect(bound).toBeCloseTo(0.047, 12);
      let lo = Infinity;
      let hi = -Infinity;
      for (let z = 0; z < 512; z++) {
        for (let x = 0; x < 512; x++) {
          const f = roadWearFactor(x + 0.37, z + 0.61);
          if (f < lo) lo = f;
          if (f > hi) hi = f;
        }
      }
      expect(lo).toBeGreaterThanOrEqual(1 - bound);
      expect(hi).toBeLessThanOrEqual(1 + bound);
      // value noise rarely reaches its extremes, but a flat field would mean the wear is not there
      expect(hi - lo).toBeGreaterThan(0.04);
    });

    it('is continuous (no seam where two tiles meet) and deterministic', () => {
      let worst = 0;
      for (let z = 0; z < 256; z += 3) {
        for (let x = 0; x < 256; x += 3) {
          const px = x + 0.123;
          const pz = z + 0.456;
          const d = Math.abs(roadWearFactor(px, pz) - roadWearFactor(px + 0.01, pz));
          const dz = Math.abs(roadWearFactor(px, pz) - roadWearFactor(px, pz + 0.01));
          worst = Math.max(worst, d, dz);
          expect(roadWearFactor(px, pz)).toBe(roadWearFactor(px, pz));
        }
      }
      expect(worst).toBeLessThan(0.002);
    });
  });

  it('an avenue stays darker than a street at every wear value (constants, worst case)', () => {
    const swing = ROAD_WEAR_AMP + ROAD_WEAR_FINE_AMP;
    const lumaAt = (c: RGB, w: number): number => luma(c[0] * (1 + w), c[1], c[2] * (1 - w));
    const streetWorst = Math.min(lumaAt(BASE_STREET, 0), lumaAt(BASE_STREET, ROAD_WEAR_WARM)) * (1 - swing) * (1 - ROAD_JUNCTION_STAIN);
    const avenueBest = Math.max(lumaAt(BASE_AVENUE, 0), lumaAt(BASE_AVENUE, ROAD_WEAR_WARM)) * (1 + swing);
    expect(streetWorst).toBeGreaterThan(avenueBest * 1.05);
  });

  describe('built street, avenue and 4-way junctions', () => {
    let off: Snap;
    let on: Snap;
    let streetIdx: number[];
    let avenueIdx: number[];

    beforeAll(() => {
      off = buildGround(asphaltLayout(), false);
      on = buildGround(asphaltLayout(), true);
      streetIdx = withColour(off, BASE_STREET);
      avenueIdx = withColour(off, BASE_AVENUE);
    });

    it('adds no geometry: same vertex count and positions with the flag on or off', () => {
      expect(off.n).toBeGreaterThan(0);
      expect(on.n).toBe(off.n);
      expect(Array.from(on.pos)).toEqual(Array.from(off.pos));
      expect(streetIdx.length).toBeGreaterThan(60);
      expect(avenueIdx.length).toBeGreaterThan(60);
    });

    it('is flat with the flag off and worn with it on (street colours are not all equal)', () => {
      const distinctG = (snap: Snap, idx: number[]): number => new Set(idx.map((i) => snap.col[i * 3 + 1].toFixed(7))).size;
      expect(distinctG(off, streetIdx)).toBe(1);
      expect(distinctG(on, streetIdx)).toBeGreaterThan(20);
      expect(distinctG(on, avenueIdx)).toBeGreaterThan(20);
    });

    it('leaves sidewalks, kerbs and markings untouched', () => {
      const carriageway = new Set<number>([...streetIdx, ...avenueIdx]);
      let untouched = 0;
      for (let i = 0; i < off.n; i++) {
        if (carriageway.has(i)) continue;
        untouched++;
        expect(on.col[i * 3]).toBe(off.col[i * 3]);
        expect(on.col[i * 3 + 1]).toBe(off.col[i * 3 + 1]);
        expect(on.col[i * 3 + 2]).toBe(off.col[i * 3 + 2]);
      }
      expect(untouched).toBeGreaterThan(100);
    });

    it('keeps every avenue vertex darker than every street vertex', () => {
      let avenueMax = -Infinity;
      for (const i of avenueIdx) avenueMax = Math.max(avenueMax, luma(on.col[i * 3], on.col[i * 3 + 1], on.col[i * 3 + 2]));
      let streetMin = Infinity;
      for (const i of streetIdx) streetMin = Math.min(streetMin, luma(on.col[i * 3], on.col[i * 3 + 1], on.col[i * 3 + 2]));
      expect(avenueMax).toBeLessThan(streetMin);
    });

    it('tints straight-street vertices by roadWearFactor and a mean-preserving warm shift', () => {
      const row = streetIdx.filter((i) => {
        const x = on.pos[i * 3];
        const z = on.pos[i * 3 + 2];
        return Math.abs(z - 18.5) < 0.35 && x >= 18 && x <= 29; // the straight street row (y = 18), kerb to kerb
      });
      expect(row.length).toBeGreaterThan(20);
      expectFollowsField(on, row, BASE_STREET);
    });

    it('has no seam: equal positions carry equal colours across tiles and fans', () => {
      const seen = new Map<string, number>();
      let shared = 0;
      for (const i of [...streetIdx, ...avenueIdx]) {
        const key = `${on.pos[i * 3].toFixed(6)},${on.pos[i * 3 + 2].toFixed(6)}`;
        const g = on.col[i * 3 + 1];
        const prev = seen.get(key);
        if (prev === undefined) seen.set(key, g);
        else {
          shared++;
          expect(g).toBeCloseTo(prev, 12);
        }
      }
      expect(shared).toBeGreaterThan(20);
    });

    it('stains the middle of a 4-way junction and fades out by 0.2 tile', () => {
      for (const [cx, cz, base, idx] of [
        [24.5, 26.5, BASE_STREET, streetIdx],
        [19.5, 26.5, BASE_AVENUE, avenueIdx],
      ] as const) {
        const centre = idx.filter((i) => Math.abs(on.pos[i * 3] - cx) < EPS && Math.abs(on.pos[i * 3 + 2] - cz) < EPS);
        expect(centre.length).toBeGreaterThan(0);
        for (const i of centre) {
          expect(on.col[i * 3 + 1] / base[1]).toBeCloseTo(roadWearFactor(cx, cz) * (1 - ROAD_JUNCTION_STAIN), 9);
        }
        let outside = 0;
        for (const i of idx) {
          const x = on.pos[i * 3];
          const z = on.pos[i * 3 + 2];
          if (Math.abs(x - cx) > 1.5 || Math.abs(z - cz) > 1.5) continue; // this junction tile and its arms only
          if (Math.hypot(x - cx, z - cz) < 0.2) continue;
          outside++;
          expect(on.col[i * 3 + 1] / base[1]).toBeCloseTo(roadWearFactor(x, z), 9);
        }
        expect(outside).toBeGreaterThan(8);
      }
    });

    it('is deterministic: a second build gives identical colours', () => {
      const again = buildGround(asphaltLayout(), true);
      expect(again.n).toBe(on.n);
      expect(Array.from(again.col)).toEqual(Array.from(on.col));
    });
  });

  describe('every carriageway emit path', () => {
    it('bends, dead ends and sloped tiles follow the field and leave their markings alone', () => {
      const roads: Road[] = [];
      for (let x = 17; x <= 29; x++) roads.push([x, 18, 'street']);
      // an orthogonal bend: (27, 26) - (28, 26) - (28, 27) - (28, 28)
      roads.push([27, 26, 'street'], [28, 26, 'street'], [28, 27, 'street'], [28, 28, 'street']);
      const raise = [[21, 18, 2], [22, 18, 3]] as const; // slopes the middle of the street row
      const off = buildGround(roads, false, raise);
      const on = buildGround(roads, true, raise);
      expect(on.n).toBe(off.n);
      const idx = withColour(off, BASE_STREET);
      expect(idx.length).toBeGreaterThan(40);
      // the sloped tiles really are sloped: the street's carriageway is not one height
      expect(new Set(idx.map((i) => off.pos[i * 3 + 1].toFixed(5))).size).toBeGreaterThan(2);
      expectFollowsField(on, idx, BASE_STREET);
      const carriageway = new Set(idx);
      for (let i = 0; i < off.n; i++) {
        if (carriageway.has(i)) continue;
        expect(on.col[i * 3]).toBe(off.col[i * 3]);
        expect(on.col[i * 3 + 1]).toBe(off.col[i * 3 + 1]);
        expect(on.col[i * 3 + 2]).toBe(off.col[i * 3 + 2]);
      }
    });

    it('the street under an expressway overpass is worn too, and its stripes are not', () => {
      const build = (wearOn: boolean): Snap => {
        clearPatch();
        const streets: Road[] = [];
        for (let y = 20; y <= 28; y++) if (y !== 24) streets.push([24, y, 'street']);
        lay(streets);
        for (let x = 20; x <= 28; x++) {
          const t = world.tiles[24][x];
          t.structure = 'road';
          t.roadStyle = 'highway';
          t.level = 2;
          if (x === 24) t.hasOverpass = true;
        }
        return snapshot(world, mesh, [[CX, CY]], wearOn);
      };
      const off = build(false);
      const on = build(true);
      expect(on.n).toBe(off.n);
      const idx = withColour(off, BASE_STREET).filter((i) => off.pos[i * 3] >= 24 && off.pos[i * 3] <= 25 && off.pos[i * 3 + 2] >= 24 && off.pos[i * 3 + 2] <= 25);
      expect(idx.length).toBeGreaterThan(0); // the underpass stub at grade
      expectFollowsField(on, idx, BASE_STREET);
      const stripes = withColour(off, rgb('#f1f5f9'));
      expect(stripes.length).toBeGreaterThan(0);
      for (const i of stripes) {
        expect(on.col[i * 3]).toBe(off.col[i * 3]);
        expect(on.col[i * 3 + 1]).toBe(off.col[i * 3 + 1]);
        expect(on.col[i * 3 + 2]).toBe(off.col[i * 3 + 2]);
      }
    });

    it('a curved corridor is worn on its carriageway only', () => {
      const w = new WorldState('living_pantheon', 2026);
      w.infiniteMana = true;
      for (const c of w.civs) c.autoBuild = false;
      const civ = w.getChosenCiv();
      civ.era = 3;
      for (let y = 90; y <= 144; y++) {
        for (let x = 96; x <= 156; x++) {
          const t = w.tiles[y][x];
          resetTile(t);
          t.ownerCivId = civ.id;
        }
      }
      const plan = w.planCorridor({ tool: 'civ_road', mode: 'curve', start: { x: 108, y: 120 }, control: { x: 116, y: 114 }, end: { x: 124, y: 120 } });
      expect(w.applyCorridorPlan(plan, { tool: 'civ_road', roadStyle: 'street' }).appliedCount).toBe(plan.coords.length);
      expect(plan.coords.some((c) => w.tiles[c.y][c.x].curveGeom)).toBe(true);
      const chunks = new Set(plan.coords.map((c) => `${Math.floor(c.x / CHUNK)},${Math.floor(c.y / CHUNK)}`));
      const list = [...chunks].map((k) => k.split(',').map(Number) as [number, number]);
      const m = new TerrainMeshCache();
      const off = snapshot(w, m, list, false);
      const on = snapshot(w, m, list, true);
      expect(on.n).toBe(off.n);
      const idx = withColour(off, BASE_STREET);
      expect(idx.length).toBeGreaterThan(40);
      expectFollowsField(on, idx, BASE_STREET);
      const carriageway = new Set(idx);
      for (let i = 0; i < off.n; i++) {
        if (carriageway.has(i)) continue;
        expect(on.col[i * 3]).toBe(off.col[i * 3]);
        expect(on.col[i * 3 + 1]).toBe(off.col[i * 3 + 1]);
        expect(on.col[i * 3 + 2]).toBe(off.col[i * 3 + 2]);
      }
    });
  });

  describe('road types that keep their own surface', () => {
    const row = (style: RoadStyle): Road[] => {
      const r: Road[] = [];
      for (let x = 17; x <= 29; x++) r.push([x, 20, style]);
      return r;
    };

    it.each<RoadStyle>(['dirt', 'bike_green'])('%s is not worn', (style) => {
      const off = buildGround(row(style), false);
      const on = buildGround(row(style), true);
      expect(on.n).toBe(off.n);
      expect(Array.from(on.col)).toEqual(Array.from(off.col));
    });

    it('cobble wears at half amplitude', () => {
      const off = buildGround(row('cobble'), false);
      const on = buildGround(row('cobble'), true);
      expect(on.n).toBe(off.n);
      const idx = withColour(off, BASE_COBBLE);
      expect(idx.length).toBeGreaterThan(20);
      let worst = 0;
      for (const i of idx) worst = Math.max(worst, Math.abs(on.col[i * 3 + 1] / BASE_COBBLE[1] - 1));
      expect(worst).toBeGreaterThan(0.002);
      expect(worst).toBeLessThanOrEqual(0.5 * (ROAD_WEAR_AMP + ROAD_WEAR_FINE_AMP) + EPS);
    });
  });
});
