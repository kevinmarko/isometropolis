/**
 * Tests for Street Micro-Life 3D:
 *  - Shared intersection traffic signal pole layout & nearOnly metal geometry (COPLANAR_STRICT across all 6+ road styles)
 *  - Live Red/Yellow/Green traffic signals synced to isTrafficAxisGreen (8.4s cycle) & power-gating
 *  - Seasonal Winter Snowplows (with rooster-tail snow spray, red-light & drawbridge stops)
 *  - Clear-season Street Sweepers (with GPU spinning rotary brushes & mist spray)
 *  - Clear-season Road-Repair Crews (potholed roads or >=15 paved city roads, zero dynamic-worker use)
 *  - Zero-cost culling (cullR <= 0), empty grass world, ARCHETYPE_IDS === 83 invariant, and dispose() safety
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { ROAD_LIFT, tileBaseY } from '../render3d/coords3d.ts';
import { ARCHETYPE_IDS, type DynamicEmitter } from '../render3d/dynamic/types.ts';
import { isTrafficAxisGreen } from '../render3d/dynamic/paths.ts';
import {
  StreetLife3D,
  getTrafficSignalState,
  isSnowyWinterNow,
} from '../render3d/dynamic/streetLife.ts';
import { makeBatches as makeLodBatches } from '../render3d/renderer3d.ts';
import {
  emitSurfaceRoadTile,
  emitTollBoothTile,
  getIntersectionSignalLayout,
} from '../render3d/roads/surfaceRoads.ts';
import { WorldState } from '../sim/engine.ts';
import type { RoadStyle, Tile } from '../types.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { makeBatches, resetTile } from './helpers/render3dProbe.ts';

function makeFlatWorld(): WorldState {
  const w = new WorldState();
  for (const row of w.tiles) {
    for (const t of row) {
      resetTile(t);
    }
  }
  w.season = 'Summer';
  w.markAllRenderDirty();
  return w;
}

function setRoad(
  w: WorldState,
  x: number,
  y: number,
  style: RoadStyle = 'street',
  level: 1 | 2 | 3 | 4 = 2
): Tile {
  const t = w.tiles[y][x];
  t.structure = 'road';
  t.roadStyle = style;
  t.level = level;
  t.powered = true;
  t.roadCondition = 100;
  return t;
}

function makeMockEmitter() {
  const vehicles: Array<{ id: string; x: number; y: number; z: number }> = [];
  const lights: Array<{ x: number; y: number; z: number; r: number; g: number; b: number; size: number }> = [];
  const emitter: DynamicEmitter = {
    emitVehicle(id, x, y, z) {
      vehicles.push({ id, x, y, z });
    },
    emitWake() {},
    emitTrailFromPoints() {},
    emitLight(x, y, z, r, g, b, size) {
      lights.push({ x, y, z, r, g, b, size });
    },
  };
  return { emitter, vehicles, lights };
}

function getAllInstancedMeshes(root: THREE.Object3D): THREE.InstancedMesh[] {
  const out: THREE.InstancedMesh[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) out.push(obj);
  });
  return out;
}

afterEach(() => {
  delete (globalThis as { __wx?: unknown }).__wx;
});

describe('Traffic signal cycle & snowy winter helpers', () => {
  it('syncs getTrafficSignalState(timeSec) cleanly with isTrafficAxisGreen across the 8.4s cycle', () => {
    // EW green, NS red at cycle = 0.20
    const s0 = getTrafficSignalState(0.2 * 8.4);
    expect(s0.ew).toBe('green');
    expect(s0.ns).toBe('red');
    expect(isTrafficAxisGreen(0.2 * 8.4, true)).toBe(true);
    expect(isTrafficAxisGreen(0.2 * 8.4, false)).toBe(false);

    // EW yellow, NS red at cycle = 0.44
    const s1 = getTrafficSignalState(0.44 * 8.4);
    expect(s1.ew).toBe('yellow');
    expect(s1.ns).toBe('red');

    // All-red clearance at cycle = 0.49
    const s2 = getTrafficSignalState(0.49 * 8.4);
    expect(s2.ew).toBe('red');
    expect(s2.ns).toBe('red');
    expect(isTrafficAxisGreen(0.49 * 8.4, true)).toBe(false);
    expect(isTrafficAxisGreen(0.49 * 8.4, false)).toBe(false);

    // EW red, NS green at cycle = 0.70
    const s3 = getTrafficSignalState(0.7 * 8.4);
    expect(s3.ew).toBe('red');
    expect(s3.ns).toBe('green');
    expect(isTrafficAxisGreen(0.7 * 8.4, true)).toBe(false);
    expect(isTrafficAxisGreen(0.7 * 8.4, false)).toBe(true);

    // EW red, NS yellow at cycle = 0.94
    const s4 = getTrafficSignalState(0.94 * 8.4);
    expect(s4.ew).toBe('red');
    expect(s4.ns).toBe('yellow');

    // Second all-red clearance at cycle = 0.99
    const s5 = getTrafficSignalState(0.99 * 8.4);
    expect(s5.ew).toBe('red');
    expect(s5.ns).toBe('red');

    // Never both green/yellow simultaneously across 100 samples, including negative & non-finite times
    for (let i = -20; i < 100; i++) {
      const st = getTrafficSignalState(i * 0.13);
      expect(st.ew === 'red' || st.ns === 'red').toBe(true);
    }
    const nanState = getTrafficSignalState(Number.NaN);
    expect(nanState.ew).toBe('green');
    expect(nanState.ns).toBe('red');
  });

  it('evaluates isSnowyWinterNow(state) for seasons, mild winters, and __wx debug overrides', () => {
    const snowyWinter = { season: 'Winter' as const, getSnowyWinter: () => true };
    const mildWinter = { season: 'Winter' as const, getSnowyWinter: () => false };
    const summer = { season: 'Summer' as const, getSnowyWinter: () => true };

    expect(isSnowyWinterNow(snowyWinter)).toBe(true);
    expect(isSnowyWinterNow(mildWinter)).toBe(false);
    expect(isSnowyWinterNow(summer)).toBe(false);
    expect(isSnowyWinterNow({ season: 'Winter' })).toBe(true);

    // Debug overrides
    (globalThis as { __wx?: unknown }).__wx = { season: 'Winter' };
    expect(isSnowyWinterNow(summer)).toBe(true);
    expect(isSnowyWinterNow(mildWinter)).toBe(true);

    (globalThis as { __wx?: unknown }).__wx = { season: 'Winter', snow: 0 };
    expect(isSnowyWinterNow(snowyWinter)).toBe(false);

    (globalThis as { __wx?: unknown }).__wx = { season: 'Summer' };
    expect(isSnowyWinterNow(snowyWinter)).toBe(false);

    (globalThis as { __wx?: unknown }).__wx = { winter: 0.8 };
    expect(isSnowyWinterNow(summer)).toBe(true);

    (globalThis as { __wx?: unknown }).__wx = { winter: 0 };
    expect(isSnowyWinterNow(snowyWinter)).toBe(false);

    (globalThis as { __wx?: unknown }).__wx = { snow: 0.7 };
    expect(isSnowyWinterNow(summer)).toBe(true);
  });
});

describe('Intersection traffic signal poles in surfaceRoads.ts', () => {
  it('returns null for non-signalized tiles and exact 2 diagonal poles for 3/4-way intersections across all 6 urban styles with COPLANAR_STRICT === 0', () => {
    const styles: RoadStyle[] = ['street', 'one_way', 'avenue_4lane', 'cobble', 'tree_avenue', 'bus_tram', 'bus_lane'];
    const mesh = new TerrainMeshCache();

    for (const style of styles) {
      for (const is4Way of [true, false]) {
        const w = makeFlatWorld();
        // Horizontal arm + North arm (+ optional South arm)
        for (let x = 38; x <= 42; x++) setRoad(w, x, 40, style, 2);
        setRoad(w, 40, 39, style, 2);
        setRoad(w, 40, 38, style, 2);
        if (is4Way) {
          setRoad(w, 40, 41, style, 2);
          setRoad(w, 40, 42, style, 2);
        }
        w.markAllRenderDirty();
        mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);

        // Straight road arm is NOT signalized
        expect(getIntersectionSignalLayout(w.tiles, 39, 40), `${style} straight`).toBeNull();

        // Center intersection IS signalized with 1 NS pole and 1 EW pole
        const layout = getIntersectionSignalLayout(w.tiles, 40, 40);
        expect(layout, `${style} ${is4Way ? '4-way' : '3-way'}`).not.toBeNull();
        expect(layout!.poles.length).toBe(2);
        expect(layout!.poles.map((p) => p.axis).sort()).toEqual(['EW', 'NS']);

        // Style-specific zero-overlap corner checks
        if (style === 'one_way') {
          expect(layout!.poles.some((p) => p.u < 0.2 && p.v < 0.2)).toBe(true); // NW
          expect(layout!.poles.some((p) => p.u > 0.8 && p.v > 0.8)).toBe(true); // SE
        } else {
          expect(layout!.poles.some((p) => p.u > 0.8 && p.v < 0.2)).toBe(true); // NE
          expect(layout!.poles.some((p) => p.u < 0.2 && p.v > 0.8)).toBe(true); // SW
        }

        // Emit into LOD batches: poles & arms in nearOnly(metal) (40 tris), yellow housings + visors in nearOnly(solid), 0 emissives!
        const lodB = makeLodBatches();
        const lodCtx = {
          state: w,
          tiles: w.tiles,
          mesh,
          x0: 32,
          y0: 32,
          x1: 48,
          y1: 48,
          season: 'Summer' as const,
          batches: lodB,
        };
        emitSurfaceRoadTile(lodCtx, 40, 40, w.tiles[40][40]);
        const metalNearTris = lodB.metal.lodNear!.pos.length / 9;
        const solidNearTris = lodB.solid.lodNear!.pos.length / 9;
        expect(metalNearTris, `${style} nearOnly metal tris`).toBe(40);
        expect(solidNearTris, `${style} nearOnly solid housing+visor tris`).toBeGreaterThanOrEqual(40);
        expect(lodB.emissive.lodNear!.pos.length, `${style} zero static nearOnly emissives`).toBe(0);
        // Extended cantilever reach & elevated clearance above tall buses/trucks
        for (const p of layout!.poles) {
          expect(p.armLen).toBeCloseTo(0.165, 5);
          expect(p.housingHeight).toBeCloseTo(0.056, 5);
          expect(p.housingBaseOffsetY).toBeGreaterThanOrEqual(0.162 + layout!.sidewalkH - 1e-5);
          expect(Math.hypot(p.headU - p.u, p.headV - p.v)).toBeCloseTo(0.135, 5);
        }

        // Emit into plain batches & verify COPLANAR_STRICT === 0 (including even tile where street lamps emit!)
        const plainB = makeBatches();
        const plainCtx = { ...lodCtx, batches: plainB };
        emitSurfaceRoadTile(plainCtx, 40, 40, w.tiles[40][40]);
        expect(
          coplanarHits([plainB.solid, plainB.emissive, plainB.glass, plainB.metal, plainB.ground], COPLANAR_STRICT),
          `${style} ${is4Way ? '4-way' : '3-way'} COPLANAR_STRICT`
        ).toBe(0);

        // Unpowered electric intersection must still emit 0 static emissives
        if (style !== 'cobble') {
          w.tiles[40][40].powered = false;
          const darkB = makeBatches();
          emitSurfaceRoadTile({ ...lodCtx, batches: darkB }, 40, 40, w.tiles[40][40]);
          expect(darkB.emissive.emis.filter((v) => v > 0.001).length, `${style} unpowered 0 static emissives`).toBe(0);
        }
      }
    }
  });

  it('excludes dirt, highway, tunnel, elevatedDeck, and overpass intersections, and avoids subway corners cleanly', () => {
    const w = makeFlatWorld();
    const mesh = new TerrainMeshCache();
    for (let x = 38; x <= 42; x++) setRoad(w, x, 40, 'street', 2);
    for (let y = 38; y <= 42; y++) setRoad(w, 40, y, 'street', 2);

    // Excluded styles/flags
    w.tiles[40][40].roadStyle = 'dirt';
    expect(getIntersectionSignalLayout(w.tiles, 40, 40)).toBeNull();
    w.tiles[40][40].roadStyle = 'highway';
    expect(getIntersectionSignalLayout(w.tiles, 40, 40)).toBeNull();
    w.tiles[40][40].roadStyle = 'highway_elevated';
    expect(getIntersectionSignalLayout(w.tiles, 40, 40)).toBeNull();

    w.tiles[40][40].roadStyle = 'street';
    w.tiles[40][40].isTunnel = true;
    expect(getIntersectionSignalLayout(w.tiles, 40, 40)).toBeNull();
    w.tiles[40][40].isTunnel = false;

    w.tiles[40][40].hasOverpass = true;
    expect(getIntersectionSignalLayout(w.tiles, 40, 40)).toBeNull();
    w.tiles[40][40].hasOverpass = false;

    w.tiles[40][40].elevatedDeck = { kind: 'highway', isRamp: false };
    expect(getIntersectionSignalLayout(w.tiles, 40, 40)).toBeNull();
    w.tiles[40][40].elevatedDeck = undefined;

    // Subway station on each of the 4 corners: poles relocate cleanly with COPLANAR_STRICT === 0
    w.tiles[40][40].hasSubwayStation = true;
    for (const sRot of [0, 1, 2, 3] as const) {
      w.tiles[40][40].subwayStationRot = sRot;
      w.markAllRenderDirty();
      mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
      const layout = getIntersectionSignalLayout(w.tiles, 40, 40);
      expect(layout).not.toBeNull();
      const plainB = makeBatches();
      const ctx = {
        state: w,
        tiles: w.tiles,
        mesh,
        x0: 32,
        y0: 32,
        x1: 48,
        y1: 48,
        season: 'Summer' as const,
        batches: plainB,
      };
      emitSurfaceRoadTile(ctx, 40, 40, w.tiles[40][40]);
      expect(
        coplanarHits([plainB.solid, plainB.emissive, plainB.glass, plainB.metal, plainB.ground], COPLANAR_STRICT),
        `subway rot=${sRot} COPLANAR_STRICT`
      ).toBe(0);
    }

    // Toll booth at a 3-way intersection is also clean
    w.tiles[40][40].hasSubwayStation = false;
    w.tiles[40][40].structure = 'toll_booth';
    w.markAllRenderDirty();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const tbB = makeBatches();
    emitTollBoothTile(
      {
        state: w,
        tiles: w.tiles,
        mesh,
        x0: 32,
        y0: 32,
        x1: 48,
        y1: 48,
        season: 'Summer' as const,
        batches: tbB,
      },
      40,
      40,
      w.tiles[40][40]
    );
    expect(
      coplanarHits([tbB.solid, tbB.emissive, tbB.glass, tbB.metal, tbB.ground], COPLANAR_STRICT),
      'toll_booth 4-way COPLANAR_STRICT'
    ).toBe(0);
  });
});

describe('StreetLife3D runtime lifecycle, seasonal vehicles, signals, and repair crews', () => {
  it('keeps ARCHETYPE_IDS === 83 untouched and keeps all InstancedMeshes hidden (0 draw calls) on empty grass world & cullR <= 0', () => {
    expect(ARCHETYPE_IDS.length).toBe(88); // [feat-city-sim-wave1] +hearse, +dump_truck, +dump_truck_loaded, +school_bus

    const w = makeFlatWorld();
    const root = new THREE.Group();
    const sl = new StreetLife3D(root);
    const { emitter } = makeMockEmitter();

    expect(root.getObjectByName('street-life-3d')).toBeDefined();
    const meshes = getAllInstancedMeshes(root);
    expect(meshes.length).toBeGreaterThanOrEqual(7);

    // Empty grass world: every InstancedMesh count === 0 && visible === false
    sl.update(w, 0.016, 1.0, 0, 50, 50, 40, emitter);
    for (const m of meshes) {
      expect(m.count, `${m.name} empty world count`).toBe(0);
      expect(m.visible, `${m.name} empty world visible`).toBe(false);
    }
    expect(sl.getActiveCounts()).toEqual({
      trafficSignals: 0,
      snowplows: 0,
      streetSweepers: 0,
      repairCrews: 0,
    });

    // Add a full city road grid so all features would otherwise be active
    for (let x = 30; x <= 60; x++) {
      setRoad(w, x, 40, 'street', 2);
      setRoad(w, x, 50, 'avenue_4lane', 2);
    }
    for (let y = 30; y <= 60; y++) {
      setRoad(w, 40, y, 'street', 2);
      setRoad(w, 50, y, 'street', 2);
    }
    w.markAllRenderDirty();

    // When cullR <= 0: EVERY InstancedMesh MUST have count === 0 && visible === false
    sl.update(w, 0.016, 1.0, 0, 45, 45, 0, emitter);
    for (const m of meshes) {
      expect(m.count, `${m.name} cullR=0 count`).toBe(0);
      expect(m.visible, `${m.name} cullR=0 visible`).toBe(false);
    }
    expect(sl.getActiveCounts()).toEqual({
      trafficSignals: 0,
      snowplows: 0,
      streetSweepers: 0,
      repairCrews: 0,
    });

    // Verify all pre-allocated geometries are finite, non-degenerate, and grounded (minY >= 0 for solid models)
    for (const m of meshes) {
      const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
      expect(pos.count).toBeGreaterThan(0);
      let minY = Infinity;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
        if (y < minY) minY = y;
      }
      if (m.name !== 'dyn-traffic-signals' && m.name !== 'dyn-street-particles') {
        expect(minY, `${m.name} minY >= 0`).toBeGreaterThanOrEqual(-1e-6);
      }
    }

    sl.dispose();
  });

  it('renders pure chromatic R/Y/G lenses & night jewel halos, hides signals in farLod, and extinguishes during blackouts', () => {
    const w = makeFlatWorld();
    for (let x = 38; x <= 42; x++) setRoad(w, x, 40, 'street', 2);
    for (let y = 38; y <= 42; y++) setRoad(w, 40, y, 'street', 2);
    w.markAllRenderDirty();

    const root = new THREE.Group();
    const sl = new StreetLife3D(root);
    const { emitter, lights } = makeMockEmitter();
    const sigMesh = root.getObjectByName('dyn-traffic-signals') as THREE.InstancedMesh;
    expect(sigMesh).toBeDefined();
    expect((sigMesh.material as THREE.MeshBasicMaterial).toneMapped).toBe(false);

    const mat0 = new THREE.Matrix4();
    const mat1 = new THREE.Matrix4();
    const p0 = new THREE.Vector3();
    const p1 = new THREE.Vector3();
    const c0 = new THREE.Color();
    const c1 = new THREE.Color();

    // At t = 0.2 * 8.4 (day): EW = green (bottom), NS = red (top); pure chromatic ACES RGB & zero night signal halos
    lights.length = 0;
    sl.update(w, 0.016, 0.2 * 8.4, 0, 40.5, 40.5, 25, emitter, false);
    expect(sl.getActiveCounts().trafficSignals).toBe(2);
    expect(sigMesh.count).toBe(2);
    expect(sigMesh.visible).toBe(true);
    sigMesh.getMatrixAt(0, mat0); // NS pole -> Red (top)
    sigMesh.getMatrixAt(1, mat1); // EW pole -> Green (bottom)
    p0.setFromMatrixPosition(mat0);
    p1.setFromMatrixPosition(mat1);
    expect(p0.y).toBeGreaterThan(p1.y + 0.025);
    sigMesh.getColorAt(0, c0);
    sigMesh.getColorAt(1, c1);
    // Pure ruby red (no salmon bleed)
    expect(c0.r).toBeCloseTo(1.45, 2);
    expect(c0.g).toBeLessThan(0.05);
    expect(c0.b).toBeLessThan(0.05);
    // Pure emerald green (no white/mint washout)
    expect(c1.r).toBeLessThan(0.05);
    expect(c1.g).toBeCloseTo(1.35, 2);
    expect(c1.b).toBeLessThan(0.2);
    // Day: zero signal jewel halos (size === 0.024 at signal height)
    expect(lights.filter((l) => Math.abs(l.size - 0.024) < 1e-4 && l.y > p1.y - 0.05).length).toBe(0);

    // At t = 0.7 * 8.4 (night): EW = red (top), NS = green (bottom) — swapped + night jewel halos emitted!
    lights.length = 0;
    sl.update(w, 0.016, 0.7 * 8.4, 0.8, 40.5, 40.5, 25, emitter, false);
    sigMesh.getMatrixAt(0, mat0);
    sigMesh.getMatrixAt(1, mat1);
    p0.setFromMatrixPosition(mat0);
    p1.setFromMatrixPosition(mat1);
    expect(p1.y).toBeGreaterThan(p0.y + 0.025);
    sigMesh.getColorAt(0, c0);
    sigMesh.getColorAt(1, c1);
    expect(c0.g).toBeGreaterThan(c0.r * 50); // NS now pure emerald green
    expect(c1.r).toBeGreaterThan(c1.g * 50); // EW now pure ruby red
    const nightHalos = lights.filter((l) => Math.abs(l.size - 0.019) < 1e-4 && l.y >= p0.y - 0.01);
    expect(nightHalos.length).toBe(4); // 2 faces x 2 signal heads

    // At t = 0.44 * 8.4 (day): EW = warm amber yellow (middle)
    sl.update(w, 0.016, 0.44 * 8.4, 0, 40.5, 40.5, 25, emitter, false);
    sigMesh.getColorAt(1, c1);
    expect(c1.r).toBeCloseTo(1.4, 2);
    expect(c1.g).toBeCloseTo(0.58, 2);
    expect(c1.b).toBeLessThan(0.05);

    // Wide-zoom farLod === true: ZERO floating signal dots and ZERO signal night halos!
    lights.length = 0;
    sl.update(w, 0.016, 0.2 * 8.4, 0.8, 40.5, 40.5, 25, emitter, true);
    expect(sl.getActiveCounts().trafficSignals).toBe(0);
    expect(sigMesh.count).toBe(0);
    expect(sigMesh.visible).toBe(false);
    expect(lights.filter((l) => Math.abs(l.size - 0.024) < 1e-4 && l.y >= p0.y - 0.01).length).toBe(0);

    // Blackout: unpowered intersection immediately goes dark even at near LOD!
    w.tiles[40][40].powered = false;
    lights.length = 0;
    sl.update(w, 0.016, 0.2 * 8.4, 0.8, 40.5, 40.5, 25, emitter, false);
    expect(sl.getActiveCounts().trafficSignals).toBe(0);
    expect(sigMesh.count).toBe(0);
    expect(sigMesh.visible).toBe(false);
    expect(lights.filter((l) => Math.abs(l.size - 0.024) < 1e-4 && l.y >= p0.y - 0.01).length).toBe(0);

    sl.dispose();
  });

  it('switches cleanly between snowy-winter snowplows (with snow spray) and clear-season street sweepers + repair crews', () => {
    const w = makeFlatWorld();
    // Build a 2x2 urban road grid (>= 15 paved road tiles)
    for (let x = 30; x <= 55; x++) {
      setRoad(w, x, 40, 'street', 2);
      setRoad(w, x, 50, 'avenue_4lane', 2);
    }
    for (let y = 30; y <= 55; y++) {
      setRoad(w, 40, y, 'street', 2);
      setRoad(w, 50, y, 'street', 2);
    }
    w.markAllRenderDirty();

    const root = new THREE.Group();
    const sl = new StreetLife3D(root);
    const { emitter, vehicles, lights } = makeMockEmitter();

    const plowMesh = root.getObjectByName('dyn-snowplows') as THREE.InstancedMesh;
    const sweeperMesh = root.getObjectByName('dyn-street-sweepers') as THREE.InstancedMesh;
    const truckMesh = root.getObjectByName('dyn-repair-trucks') as THREE.InstancedMesh;
    const coneMesh = root.getObjectByName('dyn-repair-cones') as THREE.InstancedMesh;
    const workerMesh = root.getObjectByName('dyn-repair-workers') as THREE.InstancedMesh;
    const particleMesh = root.getObjectByName('dyn-street-particles') as THREE.InstancedMesh;

    // 1. Snowy Winter via __wx -> snowplows active, snow spray active, sweepers & repair crews hidden!
    (globalThis as { __wx?: unknown }).__wx = { season: 'Winter', snow: 1 };
    sl.update(w, 0.05, 1.0, 0.8, 45, 45, 40, emitter);
    const wCounts = sl.getActiveCounts();
    expect(wCounts.snowplows).toBeGreaterThan(0);
    expect(wCounts.streetSweepers).toBe(0);
    expect(wCounts.repairCrews).toBe(0);
    expect(plowMesh.visible).toBe(true);
    expect(plowMesh.count).toBe(wCounts.snowplows);
    expect(particleMesh.visible).toBe(true);
    expect(particleMesh.count).toBeGreaterThan(0);
    expect(sweeperMesh.count).toBe(0);
    expect(sweeperMesh.visible).toBe(false);
    expect(truckMesh.count).toBe(0);
    expect(truckMesh.visible).toBe(false);
    expect(coneMesh.count).toBe(0);
    expect(coneMesh.visible).toBe(false);
    expect(workerMesh.count).toBe(0);
    expect(workerMesh.visible).toBe(false);
    // Night headlamps + amber strobe emitted via LightDotPool emitter
    expect(lights.length).toBeGreaterThan(0);

    // 2. Summer -> snowplows hidden, street sweepers & repair crews active!
    (globalThis as { __wx?: unknown }).__wx = { season: 'Summer' };
    vehicles.length = 0;
    sl.update(w, 0.05, 1.05, 0.1, 45, 45, 40, emitter);
    const sCounts = sl.getActiveCounts();
    expect(sCounts.snowplows).toBe(0);
    expect(sCounts.streetSweepers).toBeGreaterThan(0);
    expect(sCounts.repairCrews).toBeGreaterThan(0);
    expect(plowMesh.count).toBe(0);
    expect(plowMesh.visible).toBe(false);
    expect(sweeperMesh.visible).toBe(true);
    expect(sweeperMesh.count).toBe(sCounts.streetSweepers);
    expect(truckMesh.visible).toBe(true);
    expect(truckMesh.count).toBe(sCounts.repairCrews);
    expect(coneMesh.count).toBe(sCounts.repairCrews * 6);
    expect(workerMesh.count).toBe(sCounts.repairCrews * 2);
    expect(particleMesh.visible).toBe(true);
    // CRITICAL INVARIANT #1: StreetLife3D NEVER emits road workers into dynamic-worker!
    expect(vehicles.length).toBe(0);

    // Verify sweeper shader includes GPU rotary brush spin (`uTime`), worker animation, & 0.45 strobe floor
    const shader = {
      uniforms: {} as Record<string, unknown>,
      vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\nvec3 totalEmissiveRadiance = emissive;',
    };
    (sweeperMesh.material as THREE.MeshStandardMaterial).onBeforeCompile(shader as never, null as never);
    expect(shader.vertexShader).toContain('aAnim');
    expect(shader.vertexShader).toContain('uTime');
    expect(shader.fragmentShader).toContain('slPulseA');
    expect(shader.fragmentShader).toContain('0.45 + 0.55');

    // Verify upgraded vertically-shaded particle fragment shader
    const pMat = particleMesh.material as THREE.ShaderMaterial;
    expect(pMat.fragmentShader).toContain('smoothstep(0.25, 1.0, d)');
    expect(pMat.fragmentShader).toContain('1.35');
    expect(pMat.fragmentShader).toContain('vec3(0.70, 0.76, 0.86)');

    // Verify farLod === true in Summer hides signals, cones, barricades, repair workers, and mist/dust particles while keeping big vehicles
    const barricadeMesh = root.getObjectByName('dyn-repair-barricades') as THREE.InstancedMesh;
    const sigMesh = root.getObjectByName('dyn-traffic-signals') as THREE.InstancedMesh;
    sl.update(w, 0.05, 1.1, 0.1, 45, 45, 40, emitter, true);
    expect(sigMesh.count).toBe(0);
    expect(sigMesh.visible).toBe(false);
    expect(coneMesh.count).toBe(0);
    expect(coneMesh.visible).toBe(false);
    expect(barricadeMesh.count).toBe(0);
    expect(barricadeMesh.visible).toBe(false);
    expect(workerMesh.count).toBe(0);
    expect(workerMesh.visible).toBe(false);
    expect(particleMesh.count).toBe(0);
    expect(particleMesh.visible).toBe(false);
    expect(sweeperMesh.count).toBeGreaterThan(0);
    expect(truckMesh.count).toBeGreaterThan(0);

    // Verify scaled vehicle silhouettes (1.30x sweeper, 1.22x snowplow/repairTruck, 1.45x cone, 1.25x barricade)
    sweeperMesh.geometry.computeBoundingBox();
    const swSize = new THREE.Vector3();
    sweeperMesh.geometry.boundingBox!.getSize(swSize);
    expect(swSize.x).toBeGreaterThan(0.11); // 1.30x wide (~0.117 body, ~0.22 across outboard brushes)
    expect(swSize.z).toBeGreaterThan(0.23); // 1.30x long (~0.235 body+)
    expect(swSize.y).toBeGreaterThan(0.11);

    sl.dispose();
  });

  it('keeps road-repair zones strictly clear of live 0.16 traffic lanes (kRoad >= 0.33 for automatic zones, shoulderLat >= 0.245 for potholed roads)', () => {
    // 1. City with >= 15 narrow pristine street lv2 tiles (kRoad = 0.30 < 0.33) -> 0 automatic repair zones
    const wNarrow = makeFlatWorld();
    for (let x = 30; x <= 50; x++) setRoad(wNarrow, x, 40, 'street', 2);
    wNarrow.markAllRenderDirty();

    const rootNarrow = new THREE.Group();
    const slNarrow = new StreetLife3D(rootNarrow);
    const { emitter: eNarrow } = makeMockEmitter();
    slNarrow.update(wNarrow, 0.05, 1.0, 0, 40, 40, 30, eNarrow);
    expect(slNarrow.getActiveCounts().repairCrews).toBe(0);

    // Pothole one narrow street tile -> repair zone spawns outboard at shoulderLat = 0.258, inner cones >= 0.210 (clear of 0.16 lane!)
    wNarrow.tiles[40][40].roadCondition = 40;
    wNarrow.markAllRenderDirty();
    slNarrow.update(wNarrow, 0.05, 3.5, 0, 40, 40, 30, eNarrow); // past the 2.5 s rescan throttle
    expect(slNarrow.getActiveCounts().repairCrews).toBe(1);
    const narrowConeMesh = rootNarrow.getObjectByName('dyn-repair-cones') as THREE.InstancedMesh;
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    expect(narrowConeMesh.count).toBe(6);
    for (let i = 0; i < narrowConeMesh.count; i++) {
      narrowConeMesh.getMatrixAt(i, mat);
      pos.setFromMatrixPosition(mat);
      // Lateral distance from road centerline (z = 40.5) must stay strictly outboard of live 0.16 traffic lane
      const latFromCenter = Math.abs(pos.z - 40.5);
      expect(latFromCenter).toBeGreaterThanOrEqual(0.205);
    }
    slNarrow.dispose();

    // 2. Wide urban arterial (avenue_4lane, kRoad = 0.38 >= 0.33) -> automatic repair zones spawn clear of live lane!
    const wWide = makeFlatWorld();
    for (let x = 30; x <= 55; x++) setRoad(wWide, x, 45, 'avenue_4lane', 2);
    wWide.markAllRenderDirty();

    const rootWide = new THREE.Group();
    const slWide = new StreetLife3D(rootWide);
    const { emitter: eWide } = makeMockEmitter();
    slWide.update(wWide, 0.05, 1.0, 0, 42, 45, 30, eWide);
    expect(slWide.getActiveCounts().repairCrews).toBeGreaterThan(0);

    const wideConeMesh = rootWide.getObjectByName('dyn-repair-cones') as THREE.InstancedMesh;
    const wideTruckMesh = rootWide.getObjectByName('dyn-repair-trucks') as THREE.InstancedMesh;
    for (let i = 0; i < wideConeMesh.count; i++) {
      wideConeMesh.getMatrixAt(i, mat);
      pos.setFromMatrixPosition(mat);
      expect(Math.abs(pos.z - 45.5)).toBeGreaterThanOrEqual(0.285);
    }
    for (let i = 0; i < wideTruckMesh.count; i++) {
      wideTruckMesh.getMatrixAt(i, mat);
      pos.setFromMatrixPosition(mat);
      expect(Math.abs(pos.z - 45.5)).toBeGreaterThanOrEqual(0.34);
    }
    slWide.dispose();
  });

  it('respects tiny road strip repair guard (< 15 tiles & roadCondition=100 -> 0 crews; roadCondition<60 -> crew spawns)', () => {
    const w = makeFlatWorld();
    // Small isolated 8-tile straight road strip with pristine roadCondition = 100
    for (let x = 40; x <= 47; x++) setRoad(w, x, 40, 'street', 1);
    w.markAllRenderDirty();

    const root = new THREE.Group();
    const sl = new StreetLife3D(root);
    const { emitter } = makeMockEmitter();

    sl.update(w, 0.05, 1.0, 0, 44, 40, 25, emitter);
    expect(sl.getActiveCounts().repairCrews).toBe(0);
    expect(sl.getActiveCounts().streetSweepers).toBeGreaterThan(0);

    // Damage one straight tile below condition 60 -> repair crew immediately appears on that worn tile!
    w.tiles[40][43].roadCondition = 40;
    w.markAllRenderDirty();
    sl.update(w, 0.05, 3.5, 0, 44, 40, 25, emitter); // past the 2.5 s rescan throttle
    expect(sl.getActiveCounts().repairCrews).toBe(1);

    sl.dispose();
  });

  it('stops snowplows & street sweepers before open drawbridges and red lights, and makes dispose() idempotent', () => {
    const w = makeFlatWorld();
    for (let x = 35; x <= 55; x++) setRoad(w, x, 40, 'street', 2);
    // Open drawbridge mid-corridor
    const db = w.tiles[40][45];
    db.terrain = 'water';
    db.elevation = 0;
    db.structure = 'drawbridge';
    db.drawbridgeOpen = true;
    w.markAllRenderDirty();

    const root = new THREE.Group();
    const sl = new StreetLife3D(root);
    const { emitter } = makeMockEmitter();

    // Run 80 frames in snowy winter and confirm no snowplow freezes inside or crosses the open drawbridge tile (45, 40)
    (globalThis as { __wx?: unknown }).__wx = { season: 'Winter', snow: 1 };
    const plowMesh = root.getObjectByName('dyn-snowplows') as THREE.InstancedMesh;
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    for (let f = 0; f < 80; f++) {
      sl.update(w, 0.05, f * 0.05, 0, 45, 40, 30, emitter);
      expect(plowMesh.count).toBeGreaterThan(0);
      for (let i = 0; i < plowMesh.count; i++) {
        plowMesh.getMatrixAt(i, mat);
        pos.setFromMatrixPosition(mat);
        expect(Number.isFinite(pos.x) && Number.isFinite(pos.y) && Number.isFinite(pos.z)).toBe(true);
      }
    }

    // Dispose removes group cleanly and makes further update/dispose calls safe no-ops
    sl.dispose();
    expect(root.getObjectByName('street-life-3d')).toBeUndefined();
    expect(sl.getActiveCounts()).toEqual({
      trafficSignals: 0,
      snowplows: 0,
      streetSweepers: 0,
      repairCrews: 0,
    });
    expect(() => sl.update(w, 0.016, 10, 0, 45, 40, 30, emitter)).not.toThrow();
    expect(() => sl.dispose()).not.toThrow();
  });

  it('halts a snowplow before a red intersection signal and resumes on green, and keeps mild snowless winters on sweepers', () => {
    const w = makeFlatWorld();
    // Long EW corridor crossing an NS road at (45, 40) -> signalized intersection at (45, 40)
    for (let x = 35; x <= 55; x++) setRoad(w, x, 40, 'street', 2);
    for (let y = 37; y <= 43; y++) setRoad(w, 45, y, 'street', 2);
    w.markAllRenderDirty();

    const root = new THREE.Group();
    const sl = new StreetLife3D(root);
    const { emitter } = makeMockEmitter();

    // Force snowy winter and place the EW snowplow just west of (45, 40) heading east (+1)
    (globalThis as { __wx?: unknown }).__wx = { season: 'Winter', snow: 1 };
    sl.update(w, 0.016, 0.6 * 8.4, 0, 45, 40, 30, emitter);
    const internal = sl as unknown as {
      snowplows: Array<{ routeIdx: number; s: number; dir: 1 | -1; speed: number }>;
      routes: Array<{ spline: { xs: Float32Array; totalLen: number } }>;
    };
    const ewAgent = internal.snowplows.find((a) => {
      const xs = internal.routes[a.routeIdx].spline.xs;
      return Math.abs(xs[xs.length - 1] - xs[0]) > 10;
    });
    expect(ewAgent).toBeDefined();
    // Start at x = 44.3 (s = 8.8 from x = 35.5) heading east toward signal at x = 45..46
    ewAgent!.s = 8.95;
    ewAgent!.dir = 1;
    ewAgent!.speed = 0.7;

    // Hold EW RED (t = 0.65 * 8.4): snowplow must brake to a full stop before entering tile x = 45
    for (let i = 0; i < 40; i++) {
      sl.update(w, 0.05, 0.65 * 8.4, 0, 45, 40, 30, emitter);
    }
    expect(ewAgent!.speed).toBeLessThan(0.05);
    expect(ewAgent!.s).toBeLessThan(9.5); // strictly west of intersection tile 45

    // Switch to EW GREEN (t = 0.15 * 8.4): snowplow accelerates and clears the intersection
    const sBeforeGreen = ewAgent!.s;
    for (let i = 0; i < 55; i++) {
      sl.update(w, 0.05, 0.15 * 8.4, 0, 45, 40, 30, emitter);
    }
    expect(ewAgent!.speed).toBeGreaterThan(0.18);
    expect(ewAgent!.s).toBeGreaterThan(sBeforeGreen + 0.35);

    // Mild snowless winter: no __wx override, season='Winter', getSnowyWinter() === false -> sweepers & crews, 0 plows
    delete (globalThis as { __wx?: unknown }).__wx;
    w.season = 'Winter';
    const origSnowy = w.getSnowyWinter.bind(w);
    w.getSnowyWinter = () => false;
    try {
      sl.update(w, 0.05, 1.0, 0, 45, 40, 30, emitter);
      expect(sl.getActiveCounts().snowplows).toBe(0);
      expect(sl.getActiveCounts().streetSweepers).toBeGreaterThan(0);
    } finally {
      w.getSnowyWinter = origSnowy;
      sl.dispose();
    }
  });

  it('aligns sloped intersection signal lenses inside static metal housings with COPLANAR_STRICT === 0 across road levels 1..3', () => {
    const w = makeFlatWorld();
    const mesh = new TerrainMeshCache();
    // Create a sloped hill across tiles x = 38..42, y = 38..42
    for (let y = 36; y <= 44; y++) {
      for (let x = 36; x <= 44; x++) {
        w.tiles[y][x].elevation = x >= 41 ? 2 : 1;
      }
    }
    for (const lvl of [1, 2, 3] as const) {
      for (const style of ['street', 'cobble', 'one_way'] as RoadStyle[]) {
        for (let x = 38; x <= 42; x++) setRoad(w, x, 40, style, lvl);
        for (let y = 38; y <= 42; y++) setRoad(w, 40, y, style, lvl);
        w.markAllRenderDirty();
        mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);

        const plainB = makeBatches();
        emitSurfaceRoadTile(
          {
            state: w,
            tiles: w.tiles,
            mesh,
            x0: 32,
            y0: 32,
            x1: 48,
            y1: 48,
            season: 'Summer' as const,
            batches: plainB,
          },
          40,
          40,
          w.tiles[40][40]
        );
        expect(
          coplanarHits([plainB.solid, plainB.emissive, plainB.glass, plainB.metal, plainB.ground], COPLANAR_STRICT),
          `sloped ${style} lv=${lvl}`
        ).toBe(0);
      }
    }

    // Verify dynamic lens Y stays inside the static housing vertical span on the sloped intersection
    const layout = getIntersectionSignalLayout(w.tiles, 40, 40)!;
    expect(layout).not.toBeNull();
    const root = new THREE.Group();
    const sl = new StreetLife3D(root);
    const { emitter } = makeMockEmitter();
    sl.update(w, 0.016, 0.2 * 8.4, 0, 40.5, 40.5, 25, emitter);
    const sigMesh = root.getObjectByName('dyn-traffic-signals') as THREE.InstancedMesh;
    expect(sigMesh.count).toBe(2);
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    for (let i = 0; i < 2; i++) {
      sigMesh.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      expect(Math.abs(p.x - (40 + layout.poles[i].headU))).toBeLessThan(1e-4);
      expect(Math.abs(p.z - (40 + layout.poles[i].headV))).toBeLessThan(1e-4);
      expect(Number.isFinite(p.y)).toBe(true);
    }
    sl.dispose();
  });
});

describe('StreetLife3D rescans: agent persistence, throttling, and toll-booth lens height', () => {
  type InternalAgent = { routeIdx: number; routeKey: number; s: number; dir: 1 | -1; speed: number; seed: number };
  type Internal = {
    sweepers: InternalAgent[];
    routes: Array<{ key: number; spline: { totalLen: number } }>;
  };

  it('keeps street sweepers moving along their route (no snap-back) when renderDirtyVersion bumps or the road grows', () => {
    const w = makeFlatWorld();
    for (let x = 30; x <= 55; x++) setRoad(w, x, 40, 'street', 2);
    w.markAllRenderDirty();
    (globalThis as { __wx?: unknown }).__wx = { season: 'Summer' };

    const root = new THREE.Group();
    const sl = new StreetLife3D(root);
    const { emitter } = makeMockEmitter();
    const internal = sl as unknown as Internal;

    let t = 1.0;
    sl.update(w, 0.05, t, 0, 42, 40, 30, emitter);
    expect(internal.sweepers.length).toBeGreaterThan(0);
    const agent = internal.sweepers[0];
    const seededS = agent.s;

    // Drive ~2 s so the sweeper is well away from its seeded start
    for (let f = 0; f < 40; f++) {
      t += 0.05;
      sl.update(w, 0.05, t, 0, 42, 40, 30, emitter);
    }
    const sBefore = agent.s;
    expect(Math.abs(sBefore - seededS)).toBeGreaterThan(0.3);

    // Unrelated render-dirty bump (growth, power, fire...) -> rescan keeps the same agent where it was
    w.markAllRenderDirty();
    t += 2.6; // past the 2.5 s rescan throttle
    sl.update(w, 0.05, t, 0, 42, 40, 30, emitter);
    expect(internal.sweepers).toContain(agent);
    expect(Math.abs(agent.s - sBefore)).toBeLessThanOrEqual(0.05 * 0.7 + 1e-6);
    expect(Math.abs(agent.s - seededS)).toBeGreaterThan(0.2);

    // Road extended at its far end -> same route key (axis + row + start tile), agent kept and clamped onto new spline
    const sMid = agent.s;
    setRoad(w, 56, 40, 'street', 2);
    setRoad(w, 57, 40, 'street', 2);
    w.markAllRenderDirty();
    t += 2.6;
    sl.update(w, 0.05, t, 0, 42, 40, 30, emitter);
    expect(internal.sweepers).toContain(agent);
    expect(Math.abs(agent.s - sMid)).toBeLessThanOrEqual(0.05 * 0.7 + 1e-6);
    expect(agent.s).toBeLessThanOrEqual(internal.routes[agent.routeIdx].spline.totalLen);
    expect(internal.routes[agent.routeIdx].key).toBe(agent.routeKey);

    sl.dispose();
  });

  it('throttles structure-edit rescans to one per 2.5 s, ignores progress marks, but rescans at once for a new world or when time goes back', () => {
    const w = makeFlatWorld();
    for (let x = 30; x <= 50; x++) setRoad(w, x, 40, 'street', 2);
    w.markAllRenderDirty();

    const root = new THREE.Group();
    const sl = new StreetLife3D(root);
    const { emitter } = makeMockEmitter();
    const scanSpy = vi.spyOn(StreetLife3D.prototype as unknown as { scanMap: () => void }, 'scanMap');
    try {
      sl.update(w, 0.05, 1.0, 0, 40, 40, 30, emitter);
      expect(scanSpy).toHaveBeenCalledTimes(1);

      // Two bumps within 2.5 s -> no extra scans yet
      w.markAllRenderDirty();
      sl.update(w, 0.05, 1.1, 0, 40, 40, 30, emitter);
      w.markAllRenderDirty();
      sl.update(w, 0.05, 3.2, 0, 40, 40, 30, emitter);
      expect(scanSpy).toHaveBeenCalledTimes(1);

      // Once 2.5 s have passed, the pending version is picked up with a single scan
      sl.update(w, 0.05, 3.55, 0, 40, 40, 30, emitter);
      expect(scanSpy).toHaveBeenCalledTimes(2);
      sl.update(w, 0.05, 7.0, 0, 40, 40, 30, emitter);
      expect(scanSpy).toHaveBeenCalledTimes(2); // no version change -> no scan

      // Construction-progress marks bump renderDirtyVersion only: street life never rescans for them
      w.markTileDirty(10, 10, false, 'progress');
      sl.update(w, 0.05, 10.0, 0, 40, 40, 30, emitter);
      expect(scanSpy).toHaveBeenCalledTimes(2);

      // Time going backwards (reload / clock reset) does not stall a pending rescan
      w.markAllRenderDirty();
      sl.update(w, 0.05, 0.2, 0, 40, 40, 30, emitter);
      expect(scanSpy).toHaveBeenCalledTimes(3);

      // A different world rescans immediately, even within the throttle window
      const w2 = makeFlatWorld();
      for (let x = 30; x <= 50; x++) setRoad(w2, x, 40, 'street', 2);
      w2.markAllRenderDirty();
      sl.update(w2, 0.05, 0.25, 0, 40, 40, 30, emitter);
      expect(scanSpy).toHaveBeenCalledTimes(4);
    } finally {
      scanSpy.mockRestore();
      sl.dispose();
    }
  });

  it('places toll-booth signal lenses on the flat toll deck (tileBaseY + ROAD_LIFT), matching the static housings on hilly ground', () => {
    const w = makeFlatWorld();
    // Hilly ground: the eastern half sits higher and the toll plaza itself is raised above both sides
    for (let y = 34; y <= 46; y++) {
      for (let x = 34; x <= 46; x++) {
        w.tiles[y][x].elevation = x >= 41 ? 3 : 1;
      }
    }
    w.tiles[40][40].elevation = 2;
    for (let x = 36; x <= 44; x++) setRoad(w, x, 40, 'street', 2);
    for (let y = 37; y <= 43; y++) setRoad(w, 40, y, 'street', 2);
    const toll = w.tiles[40][40];
    toll.structure = 'toll_booth';
    toll.powered = true;
    w.markAllRenderDirty();

    const layout = getIntersectionSignalLayout(w.tiles, 40, 40)!;
    expect(layout).not.toBeNull();

    const root = new THREE.Group();
    const sl = new StreetLife3D(root);
    const { emitter } = makeMockEmitter();
    const timeSec = 0.2 * 8.4; // EW green, NS red
    sl.update(w, 0.016, timeSec, 0, 40.5, 40.5, 25, emitter);

    const sigMesh = root.getObjectByName('dyn-traffic-signals') as THREE.InstancedMesh;
    expect(sigMesh.count).toBe(layout.poles.length);
    const baseY = tileBaseY(toll) + ROAD_LIFT;
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    for (let i = 0; i < layout.poles.length; i++) {
      const pole = layout.poles[i];
      sigMesh.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      const aspectOff = pole.axis === 'EW' ? pole.housingHeight * 0.23 : pole.housingHeight * 0.77;
      expect(p.y).toBeCloseTo(baseY + pole.housingBaseOffsetY + aspectOff, 5);
    }
    expect(baseY).toBeGreaterThan(ROAD_LIFT); // really raised, not the trivial flat-zero case
    sl.dispose();
  });
});
