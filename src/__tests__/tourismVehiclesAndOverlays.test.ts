/**
 * Tests for Agent 4 — Tourism 3D Vehicles, Animation, Curbside Tour Bus Stops & 3D Overlays:
 *  - Pure vehicle geometry builders: regional_jet, widebody_airliner, cruise_ship, tour_bus
 *    (finite vertices, unit normals, non-empty triangles, grounded minY, valid aEmis bands <= 4.5, livery aTint)
 *  - Critical invariants: ARCHETYPE_IDS.length === 83, customProgramCacheKey() === 'iso-dyn-veh-v3'
 *  - TourismVehicles3D zero-draw-call idle invariant on empty map & cullR <= 0, castShadow === false on aircraft
 *  - Pure 42s airliner flight state machine across t = 0..42s (runway alignment, +14 deg rotation, +/-18 deg bank,
 *    safe climb altitude, 8 deg final approach, closed loop continuity, zero aircraft when airport unpowered)
 *  - Cruise ship rendering (scale 1.75, Kelvin V-wake while moving, zero wake while berthed)
 *  - Tour Bus integration in transitService, TransitManager, DynamicLayer3D, and SPLINE_TILE_FIELDS
 *  - Airport ATC radar & windsock animation in LandmarksAnim3D (reusing existing pools, 0 extra draw calls)
 *  - Sightseeing pedestrians at cultural landmarks/gateways & tourism/leisure WalkTripManager flows
 *  - Curbside Tour Bus shelter (Heritage Crimson + Tour Gold trim + Sightseeing Totem + power-gated advert, COPLANAR_STRICT === 0)
 *  - TransitLineOverlay3D tour_bus ribbon (curved tiles + Tour Gold #f4c430 outer halo ring on stop roundels)
 *  - DataOverlays3D 'tourism' tint layer + tourismFootfallColor ramp + civ.tourismTileMetrics draping
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import {
  CRUISE_TERMINAL_LAYOUT,
  INTL_AIRPORT_LAYOUT,
  REGIONAL_AIRPORT_LAYOUT,
} from '../render3d/buildings/tourismLayout.ts';
import { resolveRideLotFrame } from '../render3d/buildings/ridePaths.ts';
import { DynamicLayer3D } from '../render3d/dynamic3d.ts';
import { LandmarksAnim3D } from '../render3d/dynamic/landmarksAnim.ts';
import { getDynamicVehicleMaterial } from '../render3d/dynamic/materials.ts';
import { PedestrianManager } from '../render3d/dynamic/pedestrians.ts';
import {
  AIRPORT_FLIGHT_CYCLE_SEC,
  TourismVehicles3D,
  buildCruiseShipGeo,
  buildRegionalJetGeo,
  buildTourBusGeo,
  buildWidebodyAirlinerGeo,
  sampleAirportFlightPhase,
} from '../render3d/dynamic/tourismVehicles.ts';
import { SPLINE_TILE_FIELDS, TransitManager } from '../render3d/dynamic/transit.ts';
import {
  TRANSIT_MODE_ICON,
  TRANSIT_MODE_PALETTE,
  TRANSIT_MODE_SPECS,
  consistFor,
  isRunningSurface,
  planLineRoute,
} from '../render3d/dynamic/transitService.ts';
import { ARCHETYPE_IDS, POOL_CAPS, type DynamicEmitter } from '../render3d/dynamic/types.ts';
import {
  DataOverlays3D,
  TERRAIN_LIFT,
  TileHeightCache,
  buildTintGeometry,
  tourismFootfallColor,
} from '../render3d/overlays3d.ts';
import { emitSurfaceRoadTile } from '../render3d/roads/surfaceRoads.ts';
import { surfaceRoadYAt } from '../render3d/roads/splines.ts';
import { buildTransitOverlayGeometry } from '../render3d/transitOverlay3d.ts';
import { WorldState } from '../sim/engine.ts';
import type { SimulatedOdFlow, StructureType, Tile, TileTourismMetric, TransitLine, UnitAgent } from '../types.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { makeBatches, resetTile } from './helpers/render3dProbe.ts';

function makeFlatWorld(seed = 7711): WorldState {
  const w = new WorldState('living_pantheon', seed);
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  const civ = w.getChosenCiv();
  civ.era = 3;
  for (let y = 0; y < w.tiles.length; y++) {
    for (let x = 0; x < w.tiles[y].length; x++) {
      const t = w.tiles[y][x];
      resetTile(t);
      t.ownerCivId = civ.id;
      t.missingUtility = undefined;
      t.hasBusStop = false;
      t.hasTourBusStop = false;
      t.manualStopKind = undefined;
    }
  }
  return w;
}

function meshFor(w: WorldState): TerrainMeshCache {
  w.markAllRenderDirty();
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
  return mesh;
}

function placeMultiTile(
  w: WorldState,
  x: number,
  y: number,
  wDim: number,
  hDim: number,
  st: StructureType,
  opts: { powered?: boolean; buildProgress?: number; rot?: 0 | 1 | 2 | 3 } = {}
): Tile {
  const civ = w.getChosenCiv();
  const powered = opts.powered ?? true;
  const bp = opts.buildProgress ?? 100;
  for (let dy = 0; dy < hDim; dy++) {
    for (let dx = 0; dx < wDim; dx++) {
      const t = w.tiles[y + dy][x + dx];
      resetTile(t);
      t.ownerCivId = civ.id;
      t.structure = st;
      t.buildProgress = bp;
      t.powered = powered;
      t.roadConnected = true;
      t.missingUtility = powered ? undefined : 'power';
      t.buildingRot = opts.rot;
      t.multiTileOrigin = wDim > 1 || hDim > 1 ? { x, y } : null;
      t.multiTileSize = wDim > 1 || hDim > 1 ? { w: wDim, h: hDim } : null;
    }
  }
  w.renderDirtyVersion++;
  return w.tiles[y][x];
}

function createSpyEmitter(): {
  emitter: DynamicEmitter;
  vehicles: Array<{ id: string; x: number; y: number; z: number }>;
  wakes: Array<{ x: number; z: number; length: number; width: number; intensity: number }>;
  lights: Array<{ x: number; y: number; z: number; size: number }>;
  clear: () => void;
} {
  const vehicles: Array<{ id: string; x: number; y: number; z: number }> = [];
  const wakes: Array<{ x: number; z: number; length: number; width: number; intensity: number }> = [];
  const lights: Array<{ x: number; y: number; z: number; size: number }> = [];
  return {
    vehicles,
    wakes,
    lights,
    clear: () => {
      vehicles.length = 0;
      wakes.length = 0;
      lights.length = 0;
    },
    emitter: {
      emitVehicle: (id, x, y, z) => {
        vehicles.push({ id, x, y, z });
      },
      emitWake: (x, z, _dx, _dz, length, width, intensity = 1) => {
        wakes.push({ x, z, length, width, intensity });
      },
      emitTrailFromPoints: () => {},
      emitLight: (x, y, z, _r, _g, _b, size) => {
        lights.push({ x, y, z, size });
      },
    },
  };
}

function getAllInstancedMeshes(root: THREE.Object3D): THREE.InstancedMesh[] {
  const out: THREE.InstancedMesh[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) out.push(o);
  });
  return out;
}

describe('Tourism 3D vehicle geometries & core invariants', () => {
  it('preserves ARCHETYPE_IDS === 83 and getDynamicVehicleMaterial().customProgramCacheKey() === iso-dyn-veh-v3', () => {
    expect(ARCHETYPE_IDS.length).toBe(91); // +pride_float, +pride_float_trans, +pride_banner [feat-pride]
    expect(getDynamicVehicleMaterial().customProgramCacheKey()).toBe('iso-dyn-veh-v3');
    expect(SPLINE_TILE_FIELDS).toContain('hasTourBusStop');
  });

  it('builds finite, properly grounded, valid-emissive geometries for all 4 tourism vehicles', () => {
    const specs = [
      { name: 'regional_jet', geo: buildRegionalJetGeo(), minYFloor: -1e-5, expectL: 0.62, expectSpan: 0.56, expectH: 0.17 },
      { name: 'widebody_airliner', geo: buildWidebodyAirlinerGeo(), minYFloor: -1e-5, expectL: 1.12, expectSpan: 1.04, expectH: 0.28 },
      { name: 'cruise_ship', geo: buildCruiseShipGeo(), minYFloor: -0.04, expectL: 1.56, expectSpan: 0.44, expectH: 0.38 },
      { name: 'tour_bus', geo: buildTourBusGeo(), minYFloor: -1e-5, expectL: 0.248, expectSpan: 0.078, expectH: 0.124 },
    ];

    for (const s of specs) {
      const pos = s.geo.getAttribute('position');
      const nor = s.geo.getAttribute('normal');
      const col = s.geo.getAttribute('color');
      const aEmis = s.geo.getAttribute('aEmis');
      const aTint = s.geo.getAttribute('aTint');
      const aLimb = s.geo.getAttribute('aLimb');

      expect(pos.count, `${s.name} non-empty triangles`).toBeGreaterThan(36);
      expect(pos.count % 3, `${s.name} triangle multiple`).toBe(0);
      expect(nor.count).toBe(pos.count);
      expect(col.count).toBe(pos.count);
      expect(aEmis.count).toBe(pos.count);
      expect(aTint.count).toBe(pos.count);
      expect(aLimb.itemSize).toBe(3);

      let maxE = 0;
      let tintVerts = 0;
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i)), `${s.name} x finite`).toBe(true);
        expect(Number.isFinite(pos.getY(i)), `${s.name} y finite`).toBe(true);
        expect(Number.isFinite(pos.getZ(i)), `${s.name} z finite`).toBe(true);
        const nLen = Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i));
        expect(Math.abs(nLen - 1), `${s.name} unit normal`).toBeLessThan(1e-3);
        const e = aEmis.getX(i);
        expect(Number.isFinite(e)).toBe(true);
        expect(e).toBeGreaterThanOrEqual(0);
        if (e > maxE) maxE = e;
        if (aTint.getX(i) > 0.5) tintVerts++;
      }

      expect(maxE, `${s.name} maxEmis in valid dynamic/materials.ts bands`).toBeGreaterThan(0.5);
      expect(maxE, `${s.name} maxEmis <= 4.5`).toBeLessThanOrEqual(4.5);
      expect(tintVerts, `${s.name} has livery aTint vertices`).toBeGreaterThan(0);

      s.geo.computeBoundingBox();
      const bb = s.geo.boundingBox!;
      expect(bb.min.y, `${s.name} minY`).toBeGreaterThanOrEqual(s.minYFloor);
      const size = new THREE.Vector3();
      bb.getSize(size);
      expect(size.z, `${s.name} length`).toBeCloseTo(s.expectL, 1);
      expect(size.x, `${s.name} width/span`).toBeCloseTo(s.expectSpan, 1);
      expect(size.y, `${s.name} height`).toBeGreaterThanOrEqual(s.expectH - 0.03);
      s.geo.dispose();
    }
  });
});

describe('TourismVehicles3D idle invariant, airliner flight cycle & cruise ships', () => {
  it('maintains 0 draw calls (count === 0, visible === false) on empty world & cullR <= 0, with airborne shadows off', () => {
    const w = makeFlatWorld();
    const root = new THREE.Group();
    const tv = new TourismVehicles3D(root);
    const spy = createSpyEmitter();

    const meshes = getAllInstancedMeshes(root);
    expect(meshes.length).toBe(4);
    const jetMesh = root.getObjectByName('tourism-regional-jets') as THREE.InstancedMesh;
    const wbMesh = root.getObjectByName('tourism-widebody-airliners') as THREE.InstancedMesh;
    expect(jetMesh.castShadow).toBe(false);
    expect(wbMesh.castShadow).toBe(false);

    tv.beginFrame();
    tv.update(w, 0.016, 1.0, 0.0, 50, 50, 48, spy.emitter);
    for (const m of meshes) {
      expect(m.count, `${m.name} empty world count`).toBe(0);
      expect(m.visible, `${m.name} empty world visible`).toBe(false);
    }
    expect(tv.getActiveCounts()).toEqual({
      regionalJets: 0,
      widebodies: 0,
      cruiseShips: 0,
      tourBuses: 0,
    });

    // Also zero when cullR <= 0 even after tour bus submission
    tv.beginFrame();
    tv.emitTourBus(50, 0.3, 50, 1, 0, 0, 0xc42636);
    tv.update(w, 0.016, 2.0, 0.0, 50, 50, 0, spy.emitter);
    for (const m of meshes) {
      expect(m.count, `${m.name} cullR=0 count`).toBe(0);
      expect(m.visible, `${m.name} cullR=0 visible`).toBe(false);
    }
    tv.dispose();
  });

  it('samples continuous 42s airliner flight cycles with exact runway alignment, climb clearance, and bank/pitch limits', () => {
    for (const [isWidebody, layout, minPeakAlt] of [
      [false, REGIONAL_AIRPORT_LAYOUT, 2.6] as const,
      [true, INTL_AIRPORT_LAYOUT, 3.4] as const,
    ]) {
      let maxY = -Infinity;
      let maxPitchDeg = -Infinity;
      let minPitchDeg = Infinity;
      let maxAbsRollDeg = 0;
      let takeoffSamples = 0;
      let approachSamples = 0;

      const s0 = sampleAirportFlightPhase(0, layout, isWidebody);
      const sEnd = sampleAirportFlightPhase(AIRPORT_FLIGHT_CYCLE_SEC, layout, isWidebody);
      expect(Math.hypot(s0.u - sEnd.u, s0.y - sEnd.y, s0.v - sEnd.v)).toBeLessThan(1e-6);

      for (let t = 0; t <= AIRPORT_FLIGHT_CYCLE_SEC; t += 0.25) {
        const s = sampleAirportFlightPhase(t, layout, isWidebody);
        expect(Number.isFinite(s.u)).toBe(true);
        expect(Number.isFinite(s.y)).toBe(true);
        expect(Number.isFinite(s.v)).toBe(true);
        expect(Number.isFinite(s.pitchRad)).toBe(true);
        expect(Number.isFinite(s.rollRad)).toBe(true);
        expect(Math.abs(Math.hypot(s.du, s.dv) - 1)).toBeLessThan(1e-5);
        expect(s.y).toBeGreaterThanOrEqual(layout.runwayY - 1e-5);

        if (s.y > maxY) maxY = s.y;
        const pDeg = (s.pitchRad * 180) / Math.PI;
        const rDeg = Math.abs((s.rollRad * 180) / Math.PI);
        if (pDeg > maxPitchDeg) maxPitchDeg = pDeg;
        if (pDeg < minPitchDeg) minPitchDeg = pDeg;
        if (rDeg > maxAbsRollDeg) maxAbsRollDeg = rDeg;

        if (s.phase === 'takeoff_roll') {
          takeoffSamples++;
          expect(s.v).toBeCloseTo(layout.runwayV, 5);
        }
        if (s.phase === 'final_approach') {
          approachSamples++;
          expect(s.v).toBeCloseTo(layout.runwayV, 5);
        }
      }

      expect(takeoffSamples).toBeGreaterThan(10);
      expect(approachSamples).toBeGreaterThan(10);
      expect(maxY).toBeGreaterThanOrEqual(minPeakAlt);
      expect(maxPitchDeg).toBeCloseTo(14, 0);
      expect(minPitchDeg).toBeCloseTo(-8, 0);
      expect(maxAbsRollDeg).toBeCloseTo(18, 0);
    }
  });

  it('spawns regional jets & widebodies for powered airports across rotations and emits zero aircraft when unpowered', () => {
    const w = makeFlatWorld();
    const root = new THREE.Group();
    const tv = new TourismVehicles3D(root);
    const spy = createSpyEmitter();

    // Unpowered airports emit 0 aircraft
    placeMultiTile(w, 40, 40, 3, 2, 'regional_airport', { powered: false, rot: 0 });
    placeMultiTile(w, 50, 40, 5, 3, 'international_airport', { powered: false, rot: 2 });
    tv.beginFrame();
    tv.update(w, 0.016, 6.0, 0.8, 48, 42, 48, spy.emitter);
    expect(tv.getActiveCounts().regionalJets).toBe(0);
    expect(tv.getActiveCounts().widebodies).toBe(0);

    // Power them on -> 2 regional jets + 3 widebodies + landing/strobe light dots
    w.tiles[40][40].powered = true;
    w.tiles[40][40].missingUtility = undefined;
    w.tiles[40][50].powered = true;
    w.tiles[40][50].missingUtility = undefined;
    w.renderDirtyVersion++;

    tv.beginFrame();
    tv.update(w, 0.016, 7.0, 0.85, 48, 42, 48, spy.emitter);
    expect(tv.getActiveCounts().regionalJets).toBe(2);
    expect(tv.getActiveCounts().widebodies).toBe(3);

    const jetMesh = root.getObjectByName('tourism-regional-jets') as THREE.InstancedMesh;
    const wbMesh = root.getObjectByName('tourism-widebody-airliners') as THREE.InstancedMesh;
    expect(jetMesh.count).toBe(2);
    expect(jetMesh.visible).toBe(true);
    expect(wbMesh.count).toBe(3);
    expect(wbMesh.visible).toBe(true);

    // Verify all 4 buildingRot orientations produce finite matrices aligned with the lot frame
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    for (const rot of [0, 1, 2, 3] as const) {
      w.tiles[40][40].buildingRot = rot;
      w.renderDirtyVersion++;
      tv.beginFrame();
      tv.update(w, 0.016, 8.0 + rot, 0.2, 48, 42, 48, spy.emitter);
      jetMesh.getMatrixAt(0, mat);
      pos.setFromMatrixPosition(mat);
      expect(Number.isFinite(pos.x) && Number.isFinite(pos.y) && Number.isFinite(pos.z)).toBe(true);
      const fr = resolveRideLotFrame(w.tiles, w.tiles[40][40], 40, 40);
      expect(Math.hypot(pos.x - fr.cx, pos.z - fr.cz)).toBeLessThan(20);
    }

    tv.dispose();
  });

  it('renders cruise ships on water with Kelvin V-wake while moving and zero wake when berthed', () => {
    const w = makeFlatWorld();
    for (let y = 30; y <= 50; y++) {
      for (let x = 30; x <= 50; x++) {
        w.tiles[y][x].terrain = 'water';
        w.tiles[y][x].elevation = 0;
      }
    }
    const ship: UnitAgent = {
      id: 901,
      civId: w.chosenCivId,
      role: 'cruise_ship',
      x: 40.5,
      y: 40.5,
      tx: 46.5,
      ty: 40.5,
      homeX: 40,
      homeY: 40,
      hp: 100,
      maxHp: 100,
      state: 'moving',
      animPhase: 0,
    } as unknown as UnitAgent;
    w.units = [ship];

    const root = new THREE.Group();
    const tv = new TourismVehicles3D(root);
    const spy = createSpyEmitter();

    // Moving cruise ship -> 1 ship instance + grand Kelvin V-wake
    tv.beginFrame();
    tv.update(w, 0.016, 1.0, 0.0, 40, 40, 40, spy.emitter);
    expect(tv.getActiveCounts().cruiseShips).toBe(1);
    expect(spy.wakes.length).toBe(1);
    expect(spy.wakes[0].length).toBeCloseTo(2.05, 2);
    expect(spy.wakes[0].width).toBeCloseTo(0.92, 2);

    // Berthed (idle at berth) -> 1 ship instance, 0 wakes!
    spy.clear();
    ship.state = 'idle';
    ship.tx = ship.x;
    ship.ty = ship.y;
    tv.beginFrame();
    tv.update(w, 0.016, 1.05, 0.9, 40, 40, 40, spy.emitter);
    expect(tv.getActiveCounts().cruiseShips).toBe(1);
    expect(spy.wakes.length).toBe(0);

    // Gate B P1: Berthed cruise ship near a coastal cruise_terminal aligns seaward to CRUISE_TERMINAL_LAYOUT.berthShipV (2.30)
    // Land band y = 28..29, open harbor water y = 30..50 -> 3x2 cruise_terminal at (39, 28) has center (40.5, 29.0) facing +Z water
    for (let y = 28; y <= 29; y++) {
      for (let x = 36; x <= 45; x++) {
        w.tiles[y][x].terrain = 'grass';
        w.tiles[y][x].elevation = 1;
      }
    }
    placeMultiTile(w, 39, 28, 3, 2, 'cruise_terminal', { powered: true });
    const berthedShip: UnitAgent = {
      id: 902,
      civId: w.chosenCivId,
      role: 'cruise_ship',
      x: 40.5,
      y: 30.5, // vOff = 1.5 from terminal center (40.5, 29.0) -> shallow near shore before deepwater offset
      tx: 40.5,
      ty: 30.5,
      homeX: 39,
      homeY: 28,
      hp: 100,
      maxHp: 100,
      state: 'idle',
      animPhase: 0,
    } as unknown as UnitAgent;
    w.units = [berthedShip];
    w.renderDirtyVersion++;
    tv.invalidate();
    spy.clear();
    tv.beginFrame();
    tv.update(w, 0.016, 2.0, 0.2, 40.5, 31, 40, spy.emitter);
    expect(tv.getActiveCounts().cruiseShips).toBe(1);
    expect(spy.wakes.length).toBe(0);
    const cruiseMesh = root.getObjectByName('tourism-cruise-ships') as THREE.InstancedMesh;
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    cruiseMesh.getMatrixAt(0, mat);
    pos.setFromMatrixPosition(mat);
    // Expected rendered z = terminal cz (29.0) + CRUISE_TERMINAL_LAYOUT.berthShipV (2.30) = 31.30
    expect(pos.z).toBeCloseTo(29.0 + CRUISE_TERMINAL_LAYOUT.berthShipV, 2);

    tv.dispose();
  });
});

describe('Tour Bus service, TransitManager, LandmarksAnim3D airports & sightseeing pedestrians', () => {
  it('configures tour_bus mode specs, single-deck consist, and routes through TransitManager into TourismVehicles3D', () => {
    expect(TRANSIT_MODE_SPECS.tour_bus).toEqual({ cruise: 0.36, accel: 0.38, dwell: 3.0, terminusDwell: 4.5 });
    expect(TRANSIT_MODE_PALETTE.tour_bus[0]).toBe('#c42636');
    expect(TRANSIT_MODE_ICON.tour_bus).toBe('🚍');
    // Even if overcrowded/articulated flag is true, tour_bus stays 1 single double-decker vehicle
    const consist = consistFor('tour_bus', true, 12);
    expect(consist.cars.length).toBe(1);

    const w = makeFlatWorld();
    const roadPath: Array<{ x: number; y: number }> = [];
    for (let x = 40; x <= 52; x++) {
      w.tiles[45][x].structure = 'road';
      w.tiles[45][x].roadStyle = 'street';
      w.tiles[45][x].level = 2;
      roadPath.push({ x, y: 45 });
    }
    w.tiles[45][46].hasTourBusStop = true;
    expect(isRunningSurface('tour_bus', w.tiles[45][46])).toBe(true);

    const line: TransitLine = {
      id: 'tour-loop-1',
      civId: w.chosenCivId,
      from: { x: 40, y: 45 },
      to: { x: 52, y: 45 },
      mode: 'tour_bus',
      riders: 45,
      fleetSize: 2,
      loop: true,
      path: roadPath,
      stops: [{ x: 46, y: 45 }],
    };
    w.transitLines = [line];

    const planned = planLineRoute(line, w.tiles);
    expect(planned).not.toBeNull();
    expect(planned!.stopIdx.length).toBeGreaterThanOrEqual(1);

    const mesh = meshFor(w);
    const tm = new TransitManager();
    const root = new THREE.Group();
    const tv = new TourismVehicles3D(root);
    const spy = createSpyEmitter();

    tv.beginFrame();
    tm.update(w, mesh, 0.016, 4.0, 0.0, 46, 45, 40, spy.emitter, undefined, (x, y, z, dx, dy, dz, tint) => {
      tv.emitTourBus(x, y, z, dx, dy, dz, tint);
    });
    tv.update(w, 0.016, 4.0, 0.0, 46, 45, 40, spy.emitter);

    expect(tv.getActiveCounts().tourBuses).toBe(2);
    // Tour buses must NOT spill into the generic bus pool
    expect(spy.vehicles.filter((v) => v.id === 'bus').length).toBe(0);
    const busPool = root.getObjectByName('tourism-tour-buses') as THREE.InstancedMesh;
    expect(busPool.count).toBe(2);
    expect(busPool.visible).toBe(true);

    // Verify TransitManager building a tour_bus spline reads ONLY fields listed in SPLINE_TILE_FIELDS (+ x, y)
    const fieldsRead = new Set<string>();
    const proxiedTiles = w.tiles.map((row) =>
      row.map(
        (tile) =>
          new Proxy(tile, {
            get(target, prop, receiver) {
              if (typeof prop === 'string') fieldsRead.add(prop);
              return Reflect.get(target, prop, receiver);
            },
          })
      )
    );
    w.tiles = proxiedTiles;
    const tmProxy = new TransitManager();
    tmProxy.update(w, mesh, 0.016, 5.0, 0.0, 46, 45, 0, spy.emitter);
    const allowed = new Set<string>(SPLINE_TILE_FIELDS);
    allowed.add('x');
    allowed.add('y');
    expect([...fieldsRead].filter((f) => !allowed.has(f))).toEqual([]);

    tmProxy.dispose();
    tm.dispose();
    tv.dispose();
  });

  it('wires TourismVehicles3D cleanly inside DynamicLayer3D lifecycle', () => {
    const w = makeFlatWorld();
    const scene = new THREE.Scene();
    const dyn = new DynamicLayer3D(scene);
    expect(scene.getObjectByName('tourism-vehicles-3d')).toBeDefined();

    dyn.update(w, 1.0, 0.0, new THREE.Vector3(50, 0, 50), 36);
    expect(dyn.tourismVehicles.getActiveCounts()).toEqual({
      regionalJets: 0,
      widebodies: 0,
      cruiseShips: 0,
      tourBuses: 0,
    });
    dyn.dispose();
  });

  it('emits rotating ATC radars and flapping windsocks for regional & international airports in LandmarksAnim3D', () => {
    const w = makeFlatWorld();
    placeMultiTile(w, 40, 40, 3, 2, 'regional_airport', { powered: true, rot: 1 });
    placeMultiTile(w, 48, 40, 5, 3, 'international_airport', { powered: true, rot: 3 });

    const root = new THREE.Group();
    const lm = new LandmarksAnim3D(root);
    const spy = createSpyEmitter();

    lm.update(w, 0.016, 3.0, 0.5, 46, 42, 40, spy.emitter);
    const counts = lm.getActiveCounts();
    expect(counts.radarDishes).toBe(2);
    expect(counts.windsocks).toBe(2);
    expect(spy.lights.length).toBeGreaterThanOrEqual(2);

    const radarMesh = root.getObjectByName('lm-atc-radars') as THREE.InstancedMesh;
    const sockMesh = root.getObjectByName('lm-windsocks') as THREE.InstancedMesh;
    expect(radarMesh.count).toBe(2);
    expect(sockMesh.count).toBe(2);
    lm.dispose();
  });

  it('spawns sightseeing pedestrians proportional to visitorsTotal and handles tourism/leisure walk trips', () => {
    const w = makeFlatWorld();
    const civ = w.getChosenCiv();
    civ.tourism = {
      visitorsTotal: 420,
      arrivalsByGateway: { ferry: 50, grandCentral: 80, highway: 100, airdock: 20, airport: 120, cruise: 50 },
      culturalAppealScore: 80,
      curationSetCount: 1,
      heritageBoostMult: 1.2,
      leisureDistrictGold: 25,
      nightlifeGold: 15,
      totalTourismGold: 60,
      isNightlifeActive: false,
      crimeNightlifeDamping: 1,
      activeEventSurges: [],
      eventTransitRidershipBoost: 0,
      eventSurgeCongestionTiles: 0,
    };
    placeMultiTile(w, 40, 40, 2, 2, 'museum');
    placeMultiTile(w, 44, 40, 2, 2, 'grand_hotel');

    // Add a walkable road strip with a tourism walk OD flow
    const walkPath: Array<{ x: number; y: number }> = [];
    for (let x = 40; x <= 46; x++) {
      w.tiles[43][x].structure = 'road';
      w.tiles[43][x].roadStyle = 'street';
      w.tiles[43][x].level = 2;
      walkPath.push({ x, y: 43 });
    }
    const tourismFlow: SimulatedOdFlow = {
      origin: { x: 40, y: 43 },
      dest: { x: 46, y: 43 },
      category: 'leisure',
      purpose: 'tourism',
      primaryMode: 'walk',
      trips: 60,
      travelMin: 6,
      path: walkPath,
    };
    w.odFlowIndex = new Map([['40,43', [tourismFlow]]]);

    const mesh = meshFor(w);
    const pm = new PedestrianManager();
    const spy = createSpyEmitter();

    pm.update(w, mesh, 0.016, 1.0, 0.0, 43, 41, 32, spy.emitter, false, 0);
    expect(pm.walkTrips.walkers.length).toBeGreaterThan(0);
    expect(pm.walkTrips.walkers[0].sightseeing).toBe(true);
    expect(spy.vehicles.length).toBeGreaterThan(0);
    expect(spy.vehicles.filter((v) => v.id === 'pedestrian').length).toBeLessThanOrEqual(POOL_CAPS.pedestrian);
    pm.dispose();
  });
});

describe('Curbside Tour Bus Shelter & 3D Transit / Tourism Overlays', () => {
  it('renders Crimson/Gold curbside Tour Bus shelter + Sightseeing Totem with zero COPLANAR_STRICT hits and power-gated advert', () => {
    const w = makeFlatWorld();
    for (let x = 38; x <= 42; x++) {
      w.tiles[40][x].structure = 'road';
      w.tiles[40][x].roadStyle = 'street';
      w.tiles[40][x].level = 2;
    }
    w.tiles[40][40].hasTourBusStop = true;
    w.tiles[40][40].manualStopKind = 'tour_bus';
    w.tiles[40][40].powered = true;
    const mesh = meshFor(w);

    const poweredBatches = makeBatches();
    emitSurfaceRoadTile(
      { state: w, tiles: w.tiles, mesh, x0: 32, y0: 32, x1: 48, y1: 48, season: 'Summer', batches: poweredBatches },
      40,
      40,
      w.tiles[40][40]
    );
    expect(
      coplanarHits(
        [poweredBatches.solid, poweredBatches.emissive, poweredBatches.glass, poweredBatches.metal, poweredBatches.ground],
        COPLANAR_STRICT
      ),
      'tour_bus shelter COPLANAR_STRICT'
    ).toBe(0);
    expect(poweredBatches.emissive.pos.length).toBeGreaterThan(0);
    // Gate B P2: Raised h = 0.19 Sightseeing Flagpole + gold finial extends cleanly above standard 0.133 shelter roof
    let maxSolidY = -Infinity;
    for (let i = 1; i < poweredBatches.solid.pos.length; i += 3) {
      if (poweredBatches.solid.pos[i] > maxSolidY) maxSolidY = poweredBatches.solid.pos[i];
    }
    const baseSidewalkY = surfaceRoadYAt(mesh, w.tiles, 40.5, 40.5) + 0.018;
    expect(maxSolidY - baseSidewalkY).toBeGreaterThanOrEqual(0.20); // Gold finial atop h = 0.19 flagpole (~0.205)
    // Pennant sign emissive e = 2.75 present when powered
    expect(poweredBatches.emissive.emis.some((e) => Math.abs(e - 2.75) < 1e-3)).toBe(true);

    // Unpowered tour bus stop must suppress emissive advert, pennant & glass panel
    w.tiles[40][40].powered = false;
    const unpoweredBatches = makeBatches();
    emitSurfaceRoadTile(
      { state: w, tiles: w.tiles, mesh, x0: 32, y0: 32, x1: 48, y1: 48, season: 'Summer', batches: unpoweredBatches },
      40,
      40,
      w.tiles[40][40]
    );
    expect(unpoweredBatches.emissive.pos.length).toBeLessThan(poweredBatches.emissive.pos.length);
    expect(unpoweredBatches.emissive.emis.some((e) => Math.abs(e - 2.75) < 1e-3)).toBe(false);
  });

  it('builds TransitLineOverlay3D for a tour_bus loop with curved street support and Tour Gold #f4c430 stop halos', () => {
    const w = makeFlatWorld();
    const pts: Array<{ x: number; y: number }> = [];
    for (let x = 40; x <= 48; x++) {
      w.tiles[45][x].structure = 'road';
      w.tiles[45][x].roadStyle = 'street';
      pts.push({ x, y: 45 });
    }
    w.tiles[45][44].hasTourBusStop = true;
    w.tiles[45][44].curveGeom = {
      inPt: [0, 0.5],
      ctrlPt: [0.5, 0.58],
      outPt: [1, 0.5],
      tangent: [1, 0],
      tIn: [1, 0],
      tOut: [1, 0],
      curvature: 0.1,
      t0: 0,
      t1: 1,
    };
    const line: TransitLine = {
      id: 'tour-sightseeing',
      civId: w.chosenCivId,
      from: { x: 40, y: 45 },
      to: { x: 48, y: 45 },
      mode: 'tour_bus',
      riders: 50,
      fleetSize: 2,
      loop: true,
      path: pts,
      stops: [{ x: 44, y: 45 }],
    };
    const mesh = meshFor(w);
    const data = buildTransitOverlayGeometry([line], w.tiles, mesh);
    expect(data.lineCount).toBe(1);
    expect(data.stopCount).toBeGreaterThanOrEqual(3);
    expect(data.indices.length).toBeGreaterThan(0);

    // Verify Tour Gold #f4c430 in linear RGB halo vertices were stamped on stop roundels
    const srgbToLin = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    const gR = srgbToLin(0xf4 / 255);
    const gG = srgbToLin(0xc4 / 255);
    const gB = srgbToLin(0x30 / 255);
    let goldHaloVerts = 0;
    for (let i = 0; i < data.colors.length; i += 4) {
      const r = data.colors[i];
      const g = data.colors[i + 1];
      const b = data.colors[i + 2];
      if (Math.abs(r - gR) < 0.02 && Math.abs(g - gG) < 0.02 && Math.abs(b - gB) < 0.02) {
        goldHaloVerts++;
      }
    }
    expect(goldHaloVerts).toBeGreaterThanOrEqual(data.stopCount * 11);
  });

  it('implements tourismFootfallColor ramp and drapes DataOverlays3D tourism tint from civ.tourismTileMetrics', () => {
    // Verify Mint-Aqua -> Sunlit Gold -> Sunset Coral -> Radiant Magenta-Rose smoothness and bounds
    let prev = tourismFootfallColor(0);
    expect(prev[1]).toBeGreaterThan(prev[0]); // Mint-Aqua start
    const peak = tourismFootfallColor(1);
    expect(peak[0]).toBeGreaterThan(peak[1]); // Radiant Magenta-Rose peak
    expect(peak[2]).toBeGreaterThan(peak[1]);
    for (let i = 1; i <= 100; i++) {
      const c = tourismFootfallColor(i / 100);
      for (let ch = 0; ch < 3; ch++) {
        expect(c[ch]).toBeGreaterThanOrEqual(0);
        expect(c[ch]).toBeLessThanOrEqual(1);
        expect(Math.abs(c[ch] - prev[ch])).toBeLessThan(0.06);
      }
      prev = c;
    }

    const w = makeFlatWorld();
    placeMultiTile(w, 60, 60, 2, 2, 'grand_hotel');
    placeMultiTile(w, 65, 60, 1, 1, 'museum');
    // Surrounding street & deep water tile to verify Gate B P1 radial halo splat (r <= 3) hits roads & skips deep water
    for (let x = 58; x <= 68; x++) {
      w.tiles[62][x].structure = 'road';
      w.tiles[62][x].roadStyle = 'street';
    }
    w.tiles[58][65].terrain = 'deep_water';
    w.tiles[58][65].elevation = 0;

    const metrics = new Map<number, TileTourismMetric>([
      [60 * 256 + 60, { visitors: 120, goldPerTick: 18, tourBusServed: true, spendBoostPct: 25, role: 'lodging' }],
      [60 * 256 + 65, { visitors: 40, goldPerTick: 6, tourBusServed: false, spendBoostPct: 10, role: 'sightseeing' }],
    ]);
    w.getChosenCiv().tourismTileMetrics = metrics;
    const mesh = meshFor(w);

    // Pure sync build: empty metrics -> 0 triangles; populated metrics -> radial halo splat onto surrounding streets/plazas
    const emptyGeo = buildTintGeometry(w.tiles, mesh, 'tourism', { x0: 55, y0: 55, x1: 70, y1: 70 }, new TileHeightCache(), new Map());
    expect(emptyGeo.tileCount).toBe(0);
    expect(emptyGeo.indices.length).toBe(0);

    const geo = buildTintGeometry(w.tiles, mesh, 'tourism', { x0: 55, y0: 55, x1: 70, y1: 70 }, new TileHeightCache(), metrics);
    // Radial splat (r <= 3) around 2x2 hotel + museum blooms across surrounding dry/road tiles
    expect(geo.tileCount).toBeGreaterThan(25);
    expect(geo.indices.length).toBeGreaterThan(0);
    let hitStreetAtOffset2 = false;
    for (let i = 0; i < geo.positions.length; i += 3) {
      const px = geo.positions[i];
      const py = geo.positions[i + 1];
      const pz = geo.positions[i + 2];
      expect(Number.isFinite(py)).toBe(true);
      expect(py).toBeGreaterThanOrEqual(TERRAIN_LIFT);
      if (px >= 60 && px <= 62 && pz >= 62.5 && pz <= 63.5) hitStreetAtOffset2 = true;
    }
    expect(hitStreetAtOffset2).toBe(true);

    // Live DataOverlays3D integration reading civ.tourismTileMetrics from WorldState
    const scene = new THREE.Scene();
    const ov = new DataOverlays3D(scene);
    ov.tintSliceMs = 50;
    const tourMesh = ov.group.children.find((m) => m.name === 'overlay-tourism') as THREE.Mesh;
    expect(tourMesh).toBeDefined();
    const mat = tourMesh.material as THREE.MeshBasicMaterial;
    expect(mat.depthTest).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.polygonOffset).toBe(true);

    const flags = { traffic: false, landValue: false, pollution: false, tourism: true };
    let t = 10;
    for (let step = 0; step < 30; step++) {
      t += 0.05;
      ov.update(w.tiles, mesh, w.renderDirtyVersion, flags, t, 0.05, 62, 60, w);
    }
    expect(ov.triangleCount('tourism')).toBeGreaterThan(0);
    expect(tourMesh.visible).toBe(true);
    expect(mat.opacity).toBeGreaterThan(0.5);
    ov.dispose();
  });
});
