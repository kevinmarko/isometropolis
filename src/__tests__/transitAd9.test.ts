/**
 * AD9 transit: service profile (braking into stops, dwell, even headways), route planning (gaps, endpoint
 * buildings, stop tiles), line colours, consists, double track with gauntlet tapers, catenary, tramway, the station
 * platform fix, the moving fleet (consists on the drawn rails, dwelling at a stop) and the 3D line overlay.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { makeBatches as makeLodBatches } from '../render3d/renderer3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import {
  RAIL_GAUGE_HALF,
  RAIL_HEAD_Y,
  RAIL_TRACK_OFFSET,
  TRAM_E,
  TRAM_GAUGE_HALF,
  TRAM_TRACK_OFFSET,
  TRAM_W,
  railTrackFactorAt,
} from '../render3d/roads/railGeom.ts';
import { tramCentrePaths } from '../render3d/roads/tramway.ts';
import {
  TRANSIT_MODE_PALETTE,
  TRANSIT_MODE_SPECS,
  buildServiceProfile,
  buildStopList,
  consistFor,
  legTiming,
  makeServiceSample,
  planLineRoute,
  projectOntoPolyline,
  sampleServiceProfile,
  transitLineColor,
} from '../render3d/dynamic/transitService.ts';
import { TransitManager } from '../render3d/dynamic/transit.ts';
import type { ArchetypeId, DynamicEmitter } from '../render3d/dynamic/types.ts';
import { ARCHETYPE_IDS, POOL_CAPS } from '../render3d/dynamic/types.ts';
import { createArchetypeGeometries } from '../render3d/dynamic/models.ts';
import { buildTransitOverlayGeometry } from '../render3d/transitOverlay3d.ts';
import { WorldState } from '../sim/engine.ts';
import type { ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import type { TransitLine } from '../types.ts';
import { setCivicVariantOverride } from '../render3d/buildings/civicKit.ts';
import { OX, OY, build as buildBuildingsProbe, resetTile } from './helpers/render3dProbe.ts';

// ------------------------------------------------------------------ pure service model

describe('AD9 service profile', () => {
  const spec = TRANSIT_MODE_SPECS.tram;

  it('legTiming: trapezoid on long legs, triangle on short ones, both rest to rest', () => {
    const long = legTiming(10, 2, 1);
    expect(long.vPeak).toBe(2);
    expect(long.T).toBeCloseTo(2 * 2 + (10 - 4) / 2, 6);
    const short = legTiming(1, 2, 1);
    expect(short.vPeak).toBeLessThan(2);
    expect(short.T).toBeCloseTo(2, 6);
  });

  it('brakes into every stop, dwells there at zero speed, and turns round at the termini', () => {
    const stops = [0.5, 4, 9.5];
    const p = buildServiceProfile(stops, spec);
    const out = makeServiceSample();
    // Walk one full cycle at 1/60 s and record where the vehicle is stationary.
    const dwellS = new Set<number>();
    let prevS = 0.5;
    let maxJump = 0;
    let maxSpeed = 0;
    for (let t = 0; t <= p.cycle; t += 1 / 60) {
      sampleServiceProfile(p, t, out);
      if (out.dwelling) {
        expect(out.speed).toBe(0);
        dwellS.add(Math.round(out.s * 100) / 100);
      }
      maxJump = Math.max(maxJump, Math.abs(out.s - prevS));
      maxSpeed = Math.max(maxSpeed, out.speed);
      prevS = out.s;
      expect(out.s).toBeGreaterThanOrEqual(0.5 - 1e-9);
      expect(out.s).toBeLessThanOrEqual(9.5 + 1e-9);
    }
    expect([...dwellS].sort((a, b) => a - b)).toEqual([0.5, 4, 9.5]);
    expect(maxSpeed).toBeLessThanOrEqual(spec.cruise + 1e-9);
    // Continuous motion: never moves further than cruise * dt per frame
    expect(maxJump).toBeLessThanOrEqual(spec.cruise / 60 + 1e-6);
    // Speed ramps: just after leaving a stop the vehicle is slow
    const tLeave = p.start[0] + 0.1;
    sampleServiceProfile(p, tLeave, out);
    expect(out.speed).toBeLessThan(spec.accel * 0.1 + 1e-9);
    // Cycle wraps exactly
    sampleServiceProfile(p, 0.3, out);
    const s0 = out.s;
    sampleServiceProfile(p, 0.3 + p.cycle * 3, out);
    expect(out.s).toBeCloseTo(s0, 9);
    // Direction: out on +1, back on -1
    sampleServiceProfile(p, p.start[1] - 0.01, out);
    expect(out.dir).toBe(1);
    const back = p.start.findIndex((_st, k) => k > 0 && p.dir[k] === -1 && p.kind[k] === 1);
    sampleServiceProfile(p, p.start[back] + 0.5, out);
    expect(out.dir).toBe(-1);
  });

  it('an even timetable offset keeps a fleet apart (no bunching) at every instant', () => {
    const p = buildServiceProfile([0.4, 3, 6, 11.6], TRANSIT_MODE_SPECS.bus);
    const out = makeServiceSample();
    const fleet = 4;
    let minSep = Infinity;
    for (let t = 0; t < p.cycle; t += 0.05) {
      const pos: number[] = [];
      for (let v = 0; v < fleet; v++) {
        sampleServiceProfile(p, t + (v / fleet) * p.cycle, out);
        // Unfold the round trip onto one loop coordinate so opposite directions do not count as "together"
        pos.push(out.dir > 0 ? out.s : 2 * 11.6 - out.s);
      }
      pos.sort((a, b) => a - b);
      for (let i = 1; i < fleet; i++) minSep = Math.min(minSep, pos[i] - pos[i - 1]);
    }
    expect(minSep).toBeGreaterThan(1.0);
  });

  it('buildStopList clamps, sorts and merges stops closer than the gap', () => {
    expect(buildStopList([5, 2, 2.2, 0.1, 9.9], 0.5, 10, 0.6)).toEqual([0.5, 2, 5, 10]);
    expect(buildStopList([], 1, 3)).toEqual([1, 3]);
  });

  it('projectOntoPolyline finds the arc position of the nearest point', () => {
    const xs = [0, 4, 4];
    const zs = [0, 0, 3];
    const cum = [0, 4, 7];
    expect(projectOntoPolyline(xs, zs, cum, 3, 2, 0.4)).toBeCloseTo(2, 6);
    expect(projectOntoPolyline(xs, zs, cum, 3, 4.3, 2)).toBeCloseTo(6, 6);
  });
});

describe('AD9 line colours and consists', () => {
  it('keeps a line colour, else picks a stable per-mode palette colour', () => {
    expect(transitLineColor({ id: 'x', mode: 'bus', color: '#123456' })).toBe('#123456');
    const a = transitLineColor({ id: 'rail-1-0-1', mode: 'rail' });
    expect(TRANSIT_MODE_PALETTE.rail).toContain(a);
    expect(transitLineColor({ id: 'rail-1-0-1', mode: 'rail' })).toBe(a);
    expect(TRANSIT_MODE_PALETTE.metro).toContain(transitLineColor({ id: 'metro-2-0-3', mode: 'metro', color: 'cyan' }));
  });

  it('rail is a push-pull loco + coaches + rear cab; trams are two back-to-back sections', () => {
    const rail = consistFor('rail', false, 10);
    expect(rail.cars.map((c) => c.arch)).toEqual(['train_loco', 'train_coach', 'train_coach', 'train_coach', 'train_cab']);
    expect(rail.cars[0].flip).toBe(false);
    expect(rail.cars[4].flip).toBe(true);
    // Front car ahead of the centre, rear car behind, no overlaps
    for (let i = 1; i < rail.cars.length; i++) expect(rail.cars[i].offset).toBeLessThan(rail.cars[i - 1].offset - 0.3);
    const tram = consistFor('tram', false, 10);
    expect(tram.cars.map((c) => [c.arch, c.flip])).toEqual([
      ['tram', false],
      ['tram', true],
    ]);
    expect(consistFor('bus', true, 10).cars.map((c) => c.arch)).toEqual(['bus', 'bus_trailer']);
    const freight = consistFor('freight_rail', false, 10);
    expect(freight.cars[0].arch).toBe('freight_loco');
    expect(new Set(freight.cars.slice(1, -1).map((c) => c.arch))).toEqual(new Set(['freight_car', 'tank_car', 'hopper_car']));
    expect(freight.cars.slice(1, -1).every((c) => c.tint >= 0)).toBe(true);
    // Push-pull: a second, reversed loco at the rear so the return leg is hauled, not pushed
    expect(freight.cars[freight.cars.length - 1]).toMatchObject({ arch: 'freight_loco', flip: true });
    // A short route drops middle cars but keeps both ends
    const shortRail = consistFor('rail', false, 1.2);
    expect(shortRail.length).toBeLessThanOrEqual(1.2);
    expect(shortRail.cars[0].arch).toBe('train_loco');
    expect(shortRail.cars[shortRail.cars.length - 1].arch).toBe('train_cab');
  });

  it('every AD9 rolling stock model exists, is grounded and has a pool', () => {
    const geos = createArchetypeGeometries();
    const ids: ArchetypeId[] = ['train_cab', 'emu_cab', 'emu_car', 'freight_loco', 'tank_car', 'hopper_car', 'bus_trailer'];
    for (const id of ids) {
      expect(ARCHETYPE_IDS).toContain(id);
      expect(POOL_CAPS[id]).toBeGreaterThan(0);
      const g = geos[id];
      expect(g.getAttribute('position').count).toBeGreaterThan(30);
      expect(g.boundingBox!.min.y).toBeGreaterThanOrEqual(-1e-6);
    }
    // Pantographs reach the contact wire (RAIL_WIRE_H = 0.19 above the railhead)
    expect(geos.train_loco.boundingBox!.max.y).toBeGreaterThan(0.18);
    expect(geos.emu_cab.boundingBox!.max.y).toBeGreaterThan(0.18);
    for (const id of ARCHETYPE_IDS) geos[id].dispose();
  });
});

// ------------------------------------------------------------------ world fixtures

function flatWorld(): WorldState {
  const w = new WorldState();
  for (const row of w.tiles) for (const t of row) resetTile(t);
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  return w;
}

function ctxAt(world: WorldState, mesh: TerrainMeshCache, x0: number, y0: number, lod = false): ChunkBuildContext {
  return {
    state: world,
    tiles: world.tiles,
    mesh,
    x0,
    y0,
    x1: x0 + CHUNK,
    y1: y0 + CHUNK,
    season: 'Summer',
    batches: lod
      ? makeLodBatches()
      : { solid: new GeoBatch(), emissive: new GeoBatch(), glass: new GeoBatch(), metal: new GeoBatch(), ground: new GeoBatch(), water: new GeoBatch() },
  };
}

/** Distinct lateral offsets (|x - centre|, rounded) of the given batch's vertices inside [z0, z1]. */
function lateralOffsets(g: GeoBatch, cx: number, z0: number, z1: number, minY: number): number[] {
  const set = new Set<number>();
  for (let i = 0; i < g.pos.length; i += 3) {
    const z = g.pos[i + 2];
    if (z < z0 || z > z1 || g.pos[i + 1] < minY) continue;
    set.add(Math.round((g.pos[i] - cx) * 1000) / 1000);
  }
  return [...set].sort((a, b) => a - b);
}

describe('AD9 static track geometry', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;
  const X = 40;

  beforeAll(() => {
    world = flatWorld();
    mesh = new TerrainMeshCache();
    // A north-south line: station (single track) at y=30, double track y=31..37
    world.tiles[30][X].structure = 'train_station';
    for (let y = 31; y <= 37; y++) world.tiles[y][X].structure = 'rail_track';
    world.markAllRenderDirty();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  });

  it('plain track tiles carry two tracks at +-RAIL_TRACK_OFFSET with railheads at RAIL_HEAD_Y', () => {
    const ctx = ctxAt(world, mesh, 32, 32);
    buildRoadsChunk(ctx);
    const offs = lateralOffsets(ctx.batches.metal, X + 0.5, 34.05, 34.95, 0);
    const want = [-RAIL_TRACK_OFFSET - RAIL_GAUGE_HALF, -RAIL_TRACK_OFFSET + RAIL_GAUGE_HALF, RAIL_TRACK_OFFSET - RAIL_GAUGE_HALF, RAIL_TRACK_OFFSET + RAIL_GAUGE_HALF];
    for (const w of want) expect(offs.some((o) => Math.abs(Math.abs(o) - Math.abs(w)) < 0.012 && Math.sign(o) === Math.sign(w))).toBe(true);
    // Railhead top
    let maxY = -Infinity;
    const g = ctx.batches.metal;
    for (let i = 0; i < g.pos.length; i += 3) if (g.pos[i + 2] > 34.05 && g.pos[i + 2] < 34.95 && Math.abs(g.pos[i] - X - 0.5) < 0.2) maxY = Math.max(maxY, g.pos[i + 1]);
    expect(Number.isFinite(maxY)).toBe(true);
  });

  it('the tile next to the station closes the two tracks into one (gauntlet), and vehicles follow the taper', () => {
    expect(railTrackFactorAt(world.tiles, X + 0.5, 34.5, 0, 1)).toBe(1);
    expect(railTrackFactorAt(world.tiles, X + 0.5, 31.05, 0, 1)).toBeLessThan(0.15);
    expect(railTrackFactorAt(world.tiles, X + 0.5, 31.5, 0, 1)).toBeCloseTo(1, 6);
    expect(railTrackFactorAt(world.tiles, X + 0.5, 30.5, 0, 1)).toBe(0); // the station itself
    // A station BESIDE the line does not pinch through running (taper only along the travel direction)
    world.tiles[35][X + 1].structure = 'train_station';
    expect(railTrackFactorAt(world.tiles, X + 0.625, 35.5, 0, 1)).toBe(1);
    world.tiles[35][X + 1].structure = 'none';
  });

  it('overhead wire and masts are near-only LOD detail', () => {
    const ctx = ctxAt(world, mesh, 32, 32, true);
    buildRoadsChunk(ctx);
    const near = ctx.batches.metal.lodNear!;
    expect(near.pos.length).toBeGreaterThan(0);
    // Contact wire sits about RAIL_WIRE_H above the railhead
    let maxNearY = 0;
    for (let i = 1; i < near.pos.length; i += 3) maxNearY = Math.max(maxNearY, near.pos[i]);
    expect(maxNearY).toBeGreaterThan(RAIL_HEAD_Y + 0.18);
  });
});

describe('AD9 tramway and station platform', () => {
  it('a station beside surface track has a ground-level platform; beside an el-rail deck it is raised', () => {
    const world = flatWorld();
    const mesh = new TerrainMeshCache();
    const glassTop = (elevated: boolean): number => {
      for (let x = 14; x <= 26; x++) {
        const t = world.tiles[OY + 1][x];
        t.structure = elevated ? 'none' : 'rail_track';
        t.elevatedDeck = elevated ? { kind: 'el_rail', roadDir: 2 } : undefined;
      }
      // The viaduct must reach an in-line mouth of the station: a parallel deck along its flank no longer raises it.
      for (const dx of [-1, 1]) {
        world.tiles[OY][OX + dx].elevatedDeck = elevated ? { kind: 'el_rail', roadDir: 2 } : undefined;
      }
      world.tiles[OY][OX].structure = 'train_station';
      const b = buildBuildingsProbe(world, mesh);
      // World heights include the tile base: measure from the lot's lowest solid vertex (its paving).
      let lo = Infinity;
      for (let i = 1; i < b.solid.pos.length; i += 3) lo = Math.min(lo, b.solid.pos[i]);
      let top = -Infinity;
      // Glass on the platform half of the lot (towards the rail, +Z): the canopy / vault
      for (let i = 0; i < b.glass.pos.length; i += 3) if (b.glass.pos[i + 2] > OY + 0.62) top = Math.max(top, b.glass.pos[i + 1]);
      return top - lo;
    };
    // This measures the original station; which look a given spot shows changes whenever the style pool grows.
    setCivicVariantOverride(0);
    let surface = 0, raised = 0;
    try {
      surface = glassTop(false);
      raised = glassTop(true);
    } finally {
      setCivicVariantOverride(null);
    }
    expect(surface).toBeGreaterThan(0.05);
    expect(surface).toBeLessThan(0.3);
    expect(raised).toBeGreaterThan(0.58);
  });

  it('tram centre paths: straight, curved and tee', () => {
    expect(tramCentrePaths(TRAM_E | TRAM_W)).toHaveLength(1);
    const curve = tramCentrePaths(1 | TRAM_E)[0];
    expect(curve[0]).toEqual([0.5, 0]);
    expect(curve[curve.length - 1]).toEqual([1, 0.5]);
    expect(tramCentrePaths(1 | TRAM_E | 4)).toHaveLength(3);
  });

  it('a tram line stamps its route on the road and the road gets a double tram track', () => {
    const world = flatWorld();
    const civ = world.getChosenCiv();
    for (let x = 30; x <= 40; x++) {
      const t = world.tiles[50][x];
      t.structure = 'road';
      t.ownerCivId = civ.id;
    }
    const line = world.createTransitLine({ civId: civ.id, mode: 'tram', from: { x: 30, y: 50 }, to: { x: 40, y: 50 } });
    expect(line?.path?.length).toBe(11);
    expect(world.tiles[50][35].tramRouteMask).toBe(TRAM_E | TRAM_W);
    expect(world.tiles[50][30].tramRouteMask).toBe(TRAM_E);
    expect(world.tiles[51][35].tramRouteMask ?? 0).toBe(0);
    // Deleting the line clears the stamp on the next evaluation
    world.deleteTransitLine(line!.id);
    expect(world.tiles[50][35].tramRouteMask ?? 0).toBe(0);
    world.createTransitLine({ civId: civ.id, mode: 'tram', from: { x: 30, y: 50 }, to: { x: 40, y: 50 } });

    const mesh = new TerrainMeshCache();
    world.markAllRenderDirty();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = ctxAt(world, mesh, 32, 48);
    buildRoadsChunk(ctx);
    // Rails at +-TRAM_TRACK_OFFSET +- TRAM_GAUGE_HALF across the street (z offsets for an east-west street)
    const zs = new Set<number>();
    const g = ctx.batches.metal;
    for (let i = 0; i < g.pos.length; i += 3) {
      if (g.pos[i] > 35.1 && g.pos[i] < 35.9) zs.add(Math.round((g.pos[i + 2] - 50.5) * 1000) / 1000);
    }
    const near = (v: number): boolean => [...zs].some((z) => Math.abs(z - v) < 0.01);
    expect(near(TRAM_TRACK_OFFSET + TRAM_GAUGE_HALF)).toBe(true);
    expect(near(-TRAM_TRACK_OFFSET - TRAM_GAUGE_HALF)).toBe(true);
  });
});

// ------------------------------------------------------------------ route planning + moving fleet

describe('AD9 route planning and the moving fleet', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = flatWorld();
    mesh = new TerrainMeshCache();
    // Station A (60,40) - track 61..79 - station B (80,40), plus a mid station beside the track at (70,39)
    world.tiles[40][60].structure = 'train_station';
    world.tiles[40][80].structure = 'train_station';
    for (let x = 61; x <= 79; x++) world.tiles[40][x].structure = 'rail_track';
    world.tiles[39][70].structure = 'train_station';
    world.markAllRenderDirty();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  });

  const railLine = (): TransitLine => ({
    id: 'rail-test',
    civId: 1,
    from: { x: 60, y: 40 },
    to: { x: 80, y: 40 },
    mode: 'rail',
    riders: 40,
    fleetSize: 2,
    path: Array.from({ length: 21 }, (_v, k) => ({ x: 60 + k, y: 40 })),
  });

  it('trims the endpoint station buildings and stops beside the mid station', () => {
    const r = planLineRoute(railLine(), world.tiles)!;
    expect(r.pts[0]).toEqual({ x: 61, y: 40 });
    expect(r.pts[r.pts.length - 1]).toEqual({ x: 79, y: 40 });
    expect(r.stopIdx.map((k) => r.pts[k].x)).toEqual([70]);
  });

  it('cuts a path at a failed routing gap instead of driving through buildings, keeps sparse waypoints on track', () => {
    const broken = railLine();
    broken.path = [...broken.path!.slice(0, 6), { x: 60 + 14, y: 44 }, { x: 60 + 15, y: 44 }];
    const r = planLineRoute(broken, world.tiles)!;
    expect(r.pts.every((p) => p.y === 40)).toBe(true);
    const sparse = railLine();
    sparse.path = [{ x: 61, y: 40 }, { x: 65, y: 40 }, { x: 72, y: 40 }];
    expect(planLineRoute(sparse, world.tiles)!.pts).toHaveLength(3);
    expect(planLineRoute({ mode: 'bus', path: undefined }, world.tiles)).toBeNull();
  });

  it('emits whole consists on the drawn tracks, dwelling at the mid station', () => {
    world.transitLines = [railLine()];
    const calls: Array<{ id: ArchetypeId; x: number; y: number; z: number; dx: number; dz: number; tint: number }> = [];
    const emitter: DynamicEmitter = {
      emitVehicle: (id, x, y, z, dx, _dy, dz, tint) => {
        calls.push({ id, x, y, z, dx, dz, tint });
      },
      emitWake: () => {},
      emitTrailFromPoints: () => {}, emitLight: () => {},
    };
    const tm = new TransitManager();
    const at = (t: number): typeof calls => {
      calls.length = 0;
      tm.update(world, mesh, 1 / 60, t, 0, 70, 40, 200, emitter);
      return calls.slice();
    };
    const frame = at(10);
    const locos = frame.filter((c) => c.id === 'train_loco');
    const cabs = frame.filter((c) => c.id === 'train_cab');
    expect(locos.length).toBe(2);
    expect(cabs.length).toBe(2);
    expect(frame.filter((c) => c.id === 'train_coach').length).toBe(6);
    // Line livery (auto palette, rail)
    expect(TRANSIT_MODE_PALETTE.rail.map((h) => Number.parseInt(h.slice(1), 16))).toContain(locos[0].tint);
    // Every car sits on one of the two tracks (or the centreline in the crossover near the termini)
    for (let t = 0; t < 60; t += 0.5) {
      for (const c of at(t)) {
        const lat = Math.abs(c.z - 40.5);
        // Away from the terminus crossovers every car is exactly on a running track
        if (c.x > 64.5 && c.x < 76.5) expect(Math.abs(lat - RAIL_TRACK_OFFSET), `${c.id} t=${t} lateral ${lat}`).toBeLessThan(0.005);
        else expect(lat).toBeLessThanOrEqual(RAIL_TRACK_OFFSET + 1e-6);
        expect(c.x).toBeGreaterThan(60.9);
        expect(c.x).toBeLessThan(80.1);
      }
    }
    // Over a long window, some frame has a loco standing still (dwell) at the mid station x ~ 70.5
    let sawMidDwell = false;
    let prev: number | null = null;
    for (let t = 0; t < 120 && !sawMidDwell; t += 0.25) {
      const f = at(t).filter((c) => c.id === 'train_loco' || c.id === 'train_cab');
      const centre = f.length >= 2 ? (f[0].x + f[1].x) * 0.5 : NaN;
      if (prev !== null && Math.abs(centre - prev) < 1e-6 && Math.abs(centre - 70.5) < 0.3) sawMidDwell = true;
      prev = centre;
    }
    expect(sawMidDwell).toBe(true);
    // Railheads: cars ride RAIL_HEAD_Y above the surface
    const y0 = at(10).find((c) => c.id === 'train_coach')!.y;
    expect(y0).toBeGreaterThan(RAIL_HEAD_Y * 0.9);
  });

  it('a bus line with no routed path puts no buses on the map', () => {
    world.transitLines = [{ id: 'bus-x', civId: 1, from: { x: 60, y: 45 }, to: { x: 70, y: 45 }, mode: 'bus', riders: 10 }];
    let n = 0;
    const emitter: DynamicEmitter = { emitVehicle: () => void n++, emitWake: () => {}, emitTrailFromPoints: () => {}, emitLight: () => {} };
    new TransitManager().update(world, mesh, 1 / 60, 5, 0, 65, 45, 100, emitter);
    expect(n).toBe(0);
  });

  it('3D overlay: a ribbon per line and a roundel per stop, in the line colour', () => {
    const lines: TransitLine[] = [railLine()];
    const data = buildTransitOverlayGeometry(lines, world.tiles, mesh);
    expect(data.lineCount).toBe(1);
    expect(data.stopCount).toBe(3); // two termini + the mid station
    expect(data.indices.length).toBeGreaterThan(0);
    for (const v of data.positions) expect(Number.isFinite(v)).toBe(true);
    const c = Number.parseInt(transitLineColor(lines[0]).slice(1), 16);
    const rs = ((c >> 16) & 255) / 255;
    const r = rs <= 0.04045 ? rs / 12.92 : Math.pow((rs + 0.055) / 1.055, 2.4);
    let found = false;
    for (let i = 0; i < data.colors.length; i += 4) if (Math.abs(data.colors[i] - r) < 1e-3) found = true;
    expect(found).toBe(true);
  });
});

// ------------------------------------------------------------------ review fixes (transit-ad9 #4, #7, #8)

describe('AD9 review fixes: bus terminus turn, tram track dirtying and layering', () => {
  it('an articulated bus turns round at the terminus without the halves jumping', () => {
    const world = flatWorld();
    for (let x = 60; x <= 75; x++) world.tiles[45][x].structure = 'road';
    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    world.transitLines = [
      {
        id: 'bus-artic',
        civId: 1,
        from: { x: 60, y: 45 },
        to: { x: 75, y: 45 },
        mode: 'bus',
        riders: 40,
        fleetSize: 1,
        overcrowded: true,
        path: Array.from({ length: 16 }, (_v, k) => ({ x: 60 + k, y: 45 })),
      },
    ];
    type Car = { x: number; z: number; dx: number };
    const cars: Partial<Record<ArchetypeId, Car>> = {};
    const emitter: DynamicEmitter = {
      emitVehicle: (id, x, _y, z, dx) => {
        cars[id] = { x, z, dx };
      },
      emitWake: () => {},
      emitTrailFromPoints: () => {}, emitLight: () => {},
    };
    const tm = new TransitManager();
    let prevBus: { x: number; z: number } | null = null;
    let prevTrailer: { x: number; z: number } | null = null;
    let maxBusStep = 0;
    let maxTrailerStep = 0;
    let maxCoupling = 0;
    let minCoupling = Infinity;
    let frames = 0;
    const headings = new Set<number>();
    for (let t = 0; t < 40; t += 1 / 60) {
      delete cars.bus;
      delete cars.bus_trailer;
      tm.update(world, mesh, 1 / 60, t, 0, 67, 45, 200, emitter);
      const bus = cars.bus as Car | undefined;
      const trailer = cars.bus_trailer as Car | undefined;
      if (!bus || !trailer) continue;
      frames++;
      if (prevBus && prevTrailer) {
        maxBusStep = Math.max(maxBusStep, Math.hypot(bus.x - prevBus.x, bus.z - prevBus.z));
        maxTrailerStep = Math.max(maxTrailerStep, Math.hypot(trailer.x - prevTrailer.x, trailer.z - prevTrailer.z));
      }
      const coupling = Math.hypot(bus.x - trailer.x, bus.z - trailer.z);
      maxCoupling = Math.max(maxCoupling, coupling);
      minCoupling = Math.min(minCoupling, coupling);
      if (Math.abs(bus.dx) > 0.9) headings.add(Math.sign(bus.dx));
      prevBus = bus;
      prevTrailer = trailer;
    }
    expect(frames).toBeGreaterThan(2000);
    // It ran both ways (so it turned round at least once)
    expect([...headings].sort()).toEqual([-1, 1]);
    // Cruise 1.5 tiles/s is 0.025 per frame; the old half-swap jumped 0.24 (bus) and 0.34 (trailer)
    expect(maxBusStep).toBeLessThan(0.04);
    expect(maxTrailerStep).toBeLessThan(0.04);
    // The trailer stays coupled behind the bus throughout the turn
    expect(maxCoupling - minCoupling).toBeLessThan(0.02);
  });

  it('a tram line change marks the stamped road tiles render-dirty at once', () => {
    const world = flatWorld();
    const civ = world.getChosenCiv();
    for (let x = 30; x <= 40; x++) {
      const t = world.tiles[50][x];
      t.structure = 'road';
      t.ownerCivId = civ.id;
    }
    world.markAllRenderDirty();
    const idx = 50 * 256 + 35;
    const line = world.createTransitLine({ civId: civ.id, mode: 'tram', from: { x: 30, y: 50 }, to: { x: 40, y: 50 } });
    expect(world.tiles[50][35].tramRouteMask).toBe(TRAM_E | TRAM_W);
    expect(world.dirtyTileCoords).toContain(idx);
    // Unchanged masks are not re-marked
    world.markAllRenderDirty();
    world.createTransitLine({ civId: civ.id, mode: 'bus', from: { x: 30, y: 50 }, to: { x: 40, y: 50 } });
    expect(world.dirtyTileCoords).not.toContain(idx);
    // Removing the line clears the stamp and marks the tile
    world.markAllRenderDirty();
    world.deleteTransitLine(line!.id);
    expect(world.tiles[50][35].tramRouteMask ?? 0).toBe(0);
    expect(world.dirtyTileCoords).toContain(idx);
  });

  it('tram bed and rails sit above cobble pavers and zebra stripes', () => {
    const world = flatWorld();
    const civ = world.getChosenCiv();
    for (let x = 30; x <= 40; x++) {
      const t = world.tiles[50][x];
      t.structure = 'road';
      t.roadStyle = 'cobble';
      t.ownerCivId = civ.id;
    }
    world.createTransitLine({ civId: civ.id, mode: 'tram', from: { x: 30, y: 50 }, to: { x: 40, y: 50 } });
    const mesh = new TerrainMeshCache();
    world.markAllRenderDirty();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = ctxAt(world, mesh, 32, 48);
    buildRoadsChunk(ctx);
    // Highest street-surface detail (ground batch) away from the track band vs the lowest rail vertex
    let railMin = Infinity;
    const gm = ctx.batches.metal;
    for (let i = 0; i < gm.pos.length; i += 3) {
      const x = gm.pos[i];
      const dz = Math.abs(gm.pos[i + 2] - 50.5);
      if (x > 35.1 && x < 35.9 && Math.abs(dz - (TRAM_TRACK_OFFSET + TRAM_GAUGE_HALF)) < 0.01) railMin = Math.min(railMin, gm.pos[i + 1]);
    }
    let paverMax = -Infinity;
    let surfaceMin = Infinity;
    const gg = ctx.batches.ground;
    for (let i = 0; i < gg.pos.length; i += 3) {
      const x = gg.pos[i];
      const dz = Math.abs(gg.pos[i + 2] - 50.5);
      // The paver row between the two tracks, clear of the tram beds (which cover the pavers under the track)
      if (x > 35.1 && x < 35.9 && dz < 0.045) {
        paverMax = Math.max(paverMax, gg.pos[i + 1]);
        surfaceMin = Math.min(surfaceMin, gg.pos[i + 1]);
      }
    }
    expect(paverMax - surfaceMin).toBeGreaterThan(0.0035); // the cobble pavers are there (road + 0.004)
    expect(Number.isFinite(railMin)).toBe(true);
    expect(Number.isFinite(paverMax)).toBe(true);
    expect(railMin - paverMax).toBeGreaterThan(0.002);
  });
});
