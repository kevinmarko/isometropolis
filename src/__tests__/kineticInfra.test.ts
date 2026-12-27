import * as THREE from 'three';
import { describe, expect, it, onTestFinished } from 'vitest';
import { preloadAllCatalogPacks } from '../render3d/buildings/catalogLoader.ts';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { tileStyleEra } from '../render/styleEra.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { hash01 } from '../render3d/coords3d.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { emitBridgeTile } from '../render3d/roads/bridges.ts';
import { getRoadDeckHeightAt } from '../render3d/roads/splines.ts';
import type { ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { resolveRideLotFrame, lotLocalToWorld } from '../render3d/buildings/ridePaths.ts';
import { pocketParkStyleIndex } from '../render3d/buildings/waterfrontParkStyles.ts';
import { setBaseDesignsOnly } from '../render3d/buildings/designSeed.ts';
import {
  KineticInfra3D,
  drawbridgeKinematics,
  windSpeedFactor,
} from '../render3d/dynamic/kineticInfra.ts';
import {
  clearDrawbridgeLiftPhases,
  getDrawbridgeLiftPhase,
  isDrawbridgeBlocked,
  mustStopForDrawbridge,
  noteDrawbridgeVehicle,
} from '../render3d/dynamic/drawbridgeState.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import { MAP_SIZE, type StructureType, type Tile, type WeatherCell } from '../types.ts';

function createEmptyWorld(): WorldState {
  const w = new WorldState();
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = null;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.powered = true;
      t.missingUtility = 'none';
      t.buildProgress = 100;
      t.onFire = 0;
      t.blockaded = false;
      t.drawbridgeOpen = false;
      t.parkStyle = undefined;
      t.casinoTheme = undefined;
    }
  }
  w.weather = [];
  w.season = 'Summer';
  w.markAllRenderDirty();
  return w;
}

function placeStruct(
  world: WorldState,
  ox: number,
  oy: number,
  st: StructureType,
  opts: Partial<Tile> = {}
): Tile {
  const dims = getFixedMultiTileDims(st) ?? { w: 1, h: 1 };
  const isMulti = dims.w > 1 || dims.h > 1;
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const cell = world.tiles[oy + dy][ox + dx];
      cell.structure = st;
      cell.ownerCivId = 1;
      cell.structureEra = opts.structureEra ?? 3;
      cell.level = opts.level ?? 1;
      cell.maxHp = STRUCTURE_DEFS[st].maxHp;
      cell.hp = opts.hp ?? cell.maxHp;
      cell.buildProgress = opts.buildProgress ?? 100;
      cell.powered = opts.powered ?? true;
      cell.missingUtility = opts.missingUtility ?? 'none';
      cell.multiTileOrigin = isMulti ? { x: ox, y: oy } : null;
      cell.multiTileSize = isMulti ? { w: dims.w, h: dims.h } : null;
      Object.assign(cell, opts);
    }
  }
  world.markAllRenderDirty();
  return world.tiles[oy][ox];
}

function makeMockEmitter(): { emitter: DynamicEmitter; lights: Array<[number, number, number, number, number, number, number]> } {
  const lights: Array<[number, number, number, number, number, number, number]> = [];
  const emitter: DynamicEmitter = {
    emitVehicle: () => {},
    emitWake: () => {},
    emitTrailFromPoints: () => {},
    emitLight: (x, y, z, r, g, b, size) => {
      lights.push([x, y, z, r, g, b, size]);
    },
  };
  return { emitter, lights };
}

function findPool(root: THREE.Group, name: string): THREE.InstancedMesh {
  let found: THREE.InstancedMesh | null = null;
  root.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh && o.name === name) {
      found = o as THREE.InstancedMesh;
    }
  });
  if (!found) throw new Error(`Missing pool: ${name}`);
  return found;
}

function countVisibleMeshes(root: THREE.Group): number {
  let n = 0;
  root.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh && o.visible) n++;
  });
  return n;
}

describe('KineticInfra3D pure helpers', () => {
  it('windSpeedFactor scales cleanly with nearby rain, storm, and tornado cells', () => {
    const calm = windSpeedFactor({ weatherCells: [] }, 40, 40);
    expect(calm).toBeCloseTo(1.0, 5);

    const mkCell = (type: WeatherCell['type'], x: number, y: number, radius = 10): WeatherCell => ({
      id: 1,
      type,
      x,
      y,
      vx: 0,
      vy: 0,
      radius,
      duration: 100,
      maxDuration: 100,
    });

    const rain = windSpeedFactor({ weatherCells: [mkCell('rain', 40, 40, 10)] }, 40, 40);
    const storm = windSpeedFactor({ weatherCells: [mkCell('storm', 40, 40, 10)] }, 40, 40);
    const tornado = windSpeedFactor({ weatherCells: [mkCell('tornado', 40, 40, 10)] }, 40, 40);
    const farStorm = windSpeedFactor({ weatherCells: [mkCell('storm', 120, 120, 10)] }, 40, 40);

    expect(rain).toBeCloseTo(1.4, 2);
    expect(storm).toBeCloseTo(2.2, 2);
    expect(tornado).toBeGreaterThan(storm);
    expect(tornado).toBeLessThanOrEqual(2.4);
    expect(farStorm).toBeCloseTo(1.0, 5);
  });

  it('drawbridgeKinematics follows exact two-stage interlock (gates 88°->0° then leaves 0°->52°)', () => {
    const deg = (r: number) => (r * 180) / Math.PI;

    const k0 = drawbridgeKinematics(0, 0);
    expect(deg(k0.gateAngleRad)).toBeCloseTo(88, 3);
    expect(deg(k0.leafAngleRad)).toBeCloseTo(0, 5);
    expect(k0.lightsActive).toBe(false);

    // Mid stage 1: gates lowering, leaves strictly flat
    const kMidGate = drawbridgeKinematics(0.125, 0.2);
    expect(deg(kMidGate.gateAngleRad)).toBeGreaterThan(20);
    expect(deg(kMidGate.gateAngleRad)).toBeLessThan(70);
    expect(deg(kMidGate.leafAngleRad)).toBeCloseTo(0, 5);
    expect(kMidGate.lightsActive).toBe(true);

    // End of stage 1: gates fully down at 0°, leaves just starting
    const kStage1End = drawbridgeKinematics(0.25, 0.5);
    expect(deg(kStage1End.gateAngleRad)).toBeCloseTo(0, 5);
    expect(deg(kStage1End.leafAngleRad)).toBeCloseTo(0, 5);
    expect(kStage1End.lightsActive).toBe(true);

    // Mid stage 2: gates stay 0°, leaves half-raised
    const kMidLeaf = drawbridgeKinematics(0.625, 0.5);
    expect(deg(kMidLeaf.gateAngleRad)).toBeCloseTo(0, 5);
    expect(deg(kMidLeaf.leafAngleRad)).toBeCloseTo(26, 2);

    // Fully open: gates 0°, leaves 52°
    const k1 = drawbridgeKinematics(1.0, 1.0);
    expect(deg(k1.gateAngleRad)).toBeCloseTo(0, 5);
    expect(deg(k1.leafAngleRad)).toBeCloseTo(52, 3);
    expect(k1.lightsActive).toBe(true);

    // Lamp phase alternates over time
    const phases = new Set([0, 0.35, 0.7, 1.05].map((t) => drawbridgeKinematics(0.5, t).lampPhase));
    expect(phases.has(0)).toBe(true);
    expect(phases.has(1)).toBe(true);
  });
});

describe('KineticInfra3D zero-idle cost, culling & disposal', () => {
  it('draws 0 meshes on empty map, 0 when cullR <= 0, and makes update safe no-op after dispose', () => {
    const world = createEmptyWorld();
    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    const { emitter } = makeMockEmitter();

    expect(root.getObjectByName('kinetic-infra-3d')).toBeTruthy();
    expect(countVisibleMeshes(root)).toBe(0);

    kin.update(world, 0.016, 1.0, 0, 50, 50, 100, emitter);
    expect(kin.getActiveCounts()).toEqual({
      windTurbines: 0,
      windmills: 0,
      gantryCranes: 0,
      drawbridgeLeaves: 0,
      fountains: 0,
    });
    expect(countVisibleMeshes(root)).toBe(0);

    // Add a wind turbine and verify cullR <= 0 hides everything
    placeStruct(world, 50, 50, 'wind_turbine');
    kin.invalidate();
    kin.update(world, 0.016, 1.5, 0, 50, 50, 50, emitter);
    expect(kin.getActiveCounts().windTurbines).toBe(1);
    expect(countVisibleMeshes(root)).toBe(1);

    kin.update(world, 0.016, 1.6, 0, 50, 50, 0, emitter);
    expect(kin.getActiveCounts().windTurbines).toBe(0);
    expect(countVisibleMeshes(root)).toBe(0);

    // Dispose cleans up group and makes subsequent update() safe no-op
    kin.dispose();
    expect(root.getObjectByName('kinetic-infra-3d')).toBeUndefined();
    expect(() => kin.update(world, 0.016, 2.0, 0, 50, 50, 100, emitter)).not.toThrow();
    expect(kin.getActiveCounts().windTurbines).toBe(0);
  });
});

describe('KineticInfra3D wind turbines & era-3 farm windmills', () => {
  it('spins wind turbines in the v-y plane at exact hub, accelerates in storms, and freezes broken 2-blade when damaged/burning', () => {
    const world = createEmptyWorld();
    const t = placeStruct(world, 40, 40, 'wind_turbine');
    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    const { emitter } = makeMockEmitter();

    const m0 = new THREE.Matrix4();
    const m1 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat0 = new THREE.Quaternion();
    const quat1 = new THREE.Quaternion();
    const sc = new THREE.Vector3();

    kin.update(world, 0.0, 1.0, 0, 40, 40, 40, emitter);
    expect(kin.getActiveCounts().windTurbines).toBe(1);
    const pool3 = findPool(root, 'kin-wind-turbine-rotors');
    const pool2 = findPool(root, 'kin-wind-turbine-broken');
    expect(pool3.count).toBe(1);
    expect(pool2.count).toBe(0);

    // Verify exact hub world coordinates
    pool3.getMatrixAt(0, m0);
    m0.decompose(pos, quat0, sc);
    const fr = resolveRideLotFrame(world.tiles, t, 40, 40);
    const Ht = 0.78 + hash01(40, 40, 712) * 0.06;
    const expectedHub = lotLocalToWorld(fr, 0.075, 0.034 + Ht, 0);
    expect(pos.x).toBeCloseTo(expectedHub[0], 4);
    expect(pos.y).toBeCloseTo(expectedHub[1], 4);
    expect(pos.z).toBeCloseTo(expectedHub[2], 4);

    // Advance in calm wind and measure angular delta
    kin.update(world, 0.5, 1.5, 0, 40, 40, 40, emitter);
    pool3.getMatrixAt(0, m1);
    m1.decompose(pos, quat1, sc);
    const calmAngle = quat0.angleTo(quat1);
    expect(calmAngle).toBeGreaterThan(0.5);

    // Add storm cell overhead and verify faster rotation for same dt = 0.5
    world.weather = [
      { id: 1, type: 'storm', x: 40.5, y: 40.5, vx: 0, vy: 0, radius: 12, duration: 50, maxDuration: 50 },
    ];
    const m2 = new THREE.Matrix4();
    const quat2 = new THREE.Quaternion();
    kin.update(world, 0.5, 2.0, 0, 40, 40, 40, emitter);
    pool3.getMatrixAt(0, m2);
    m2.decompose(pos, quat2, sc);
    const stormAngle = quat1.angleTo(quat2);
    expect(stormAngle).toBeGreaterThan(calmAngle * 1.8);

    // Damage turbine (< 45% HP) -> switches to frozen 2-blade broken rotor
    t.hp = t.maxHp * 0.2;
    kin.update(world, 0.5, 2.5, 0, 40, 40, 40, emitter);
    expect(pool3.count).toBe(0);
    expect(pool2.count).toBe(1);
    const b0 = new THREE.Matrix4();
    const b1 = new THREE.Matrix4();
    pool2.getMatrixAt(0, b0);
    kin.update(world, 1.0, 3.5, 0, 40, 40, 40, emitter);
    pool2.getMatrixAt(0, b1);
    expect(b0.elements).toEqual(b1.elements);

    kin.dispose();
  });

  it('spins era-3 farm windmills matching predicate and freezes them when burning', () => {
    const world = createEmptyWorld();
    // Find a coordinate where tileStyleEra(2, tx, ty) === 3 and hash01(tx, ty, 402) >= 0.6 so base buildFarm renders windmill
    let wx = 30;
    let wy = 30;
    for (let y = 20; y < 80; y++) {
      let ok = false;
      for (let x = 20; x < 80; x++) {
        if (tileStyleEra(2, x, y) === 3 && hash01(x, y, 402) >= 0.6) {
          wx = x;
          wy = y;
          ok = true;
          break;
        }
      }
      if (ok) break;
    }

    const farm = placeStruct(world, wx, wy, 'farm', { structureEra: 2, variant: 1 });
    // Also place a non-windmill age-3 (style era 4/5) farm next door to ensure predicate filters cleanly
    placeStruct(world, wx + 4, wy, 'farm', { structureEra: 3, variant: 2 });

    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    const { emitter } = makeMockEmitter();

    kin.update(world, 0.0, 1.0, 0, wx, wy, 40, emitter);
    expect(kin.getActiveCounts().windmills).toBe(1);

    const wmPool = findPool(root, 'kin-farm-windmills');
    const m0 = new THREE.Matrix4();
    const m1 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    wmPool.getMatrixAt(0, m0);
    pos.setFromMatrixPosition(m0);
    // Verify windmill sail hub clears the flared masonry tower wall (-hv + 0.292 -> hub at -hv + 0.308)
    const fr = resolveRideLotFrame(world.tiles, farm, wx, wy);
    const expectedHub = lotLocalToWorld(fr, -fr.hu + 0.21, 0.215, -fr.hv + 0.308);
    expect(pos.x).toBeCloseTo(expectedHub[0], 4);
    expect(pos.y).toBeCloseTo(expectedHub[1], 4);
    expect(pos.z).toBeCloseTo(expectedHub[2], 4);

    kin.update(world, 0.8, 1.8, 0, wx, wy, 40, emitter);
    wmPool.getMatrixAt(0, m1);
    expect(m0.elements).not.toEqual(m1.elements);

    // Freeze on fire
    farm.onFire = 5;
    kin.update(world, 0.5, 2.3, 0, wx, wy, 40, emitter);
    wmPool.getMatrixAt(0, m0);
    kin.update(world, 1.0, 3.3, 0, wx, wy, 40, emitter);
    wmPool.getMatrixAt(0, m1);
    expect(m0.elements).toEqual(m1.elements);

    kin.dispose();
  });
});

describe('KineticInfra3D gantry cranes & Titan Foundry overhead crane', () => {
  it('animates twin cargo_seaport cranes with containers and freezes empty when blockaded', () => {
    const world = createEmptyWorld();
    // Place water south of seaport (+Z)
    for (let x = 48; x < 54; x++) {
      world.tiles[52][x].terrain = 'water';
      world.tiles[52][x].elevation = 0;
    }
    const seaport = placeStruct(world, 50, 50, 'cargo_seaport');
    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    const { emitter } = makeMockEmitter();

    const trolleyPool = findPool(root, 'kin-gantry-trolleys');
    const containerPool = findPool(root, 'kin-crane-containers');

    let sawContainer = false;
    const pStart = new THREE.Vector3();
    const pLater = new THREE.Vector3();
    const mat = new THREE.Matrix4();

    kin.update(world, 0.016, 0.0, 0, 51, 51, 50, emitter);
    expect(kin.getActiveCounts().gantryCranes).toBe(2);
    trolleyPool.getMatrixAt(0, mat);
    pStart.setFromMatrixPosition(mat);

    for (let t = 0.5; t <= 14.0; t += 0.5) {
      kin.update(world, 0.5, t, 0, 51, 51, 50, emitter);
      if (containerPool.count > 0) sawContainer = true;
      trolleyPool.getMatrixAt(0, mat);
      pLater.setFromMatrixPosition(mat);
      if (pLater.distanceTo(pStart) > 0.25) break;
    }
    expect(sawContainer).toBe(true);
    expect(pLater.distanceTo(pStart)).toBeGreaterThan(0.25);

    // Blockade freezes cranes empty with zero lit flag
    seaport.blockaded = true;
    kin.update(world, 0.5, 20.0, 1.0, 51, 51, 50, emitter);
    expect(containerPool.count).toBe(0);
    const litAttr = trolleyPool.geometry.getAttribute('aInstLit') as THREE.InstancedBufferAttribute;
    expect(litAttr.getX(0)).toBe(0);
    expect(litAttr.getX(1)).toBe(0);

    kin.dispose();
  });

  it('animates port-district quay harbour crane and skips non-port quays', () => {
    const world = createEmptyWorld();
    // Open water south of quay
    for (let y = 51; y <= 55; y++) {
      for (let x = 47; x <= 55; x++) {
        world.tiles[y][x].terrain = 'water';
        world.tiles[y][x].elevation = 0;
      }
    }
    // Place warehouses + dock adjacent so visual district is 'port'
    placeStruct(world, 49, 49, 'warehouse');
    placeStruct(world, 50, 49, 'warehouse');
    placeStruct(world, 51, 49, 'warehouse');
    placeStruct(world, 48, 50, 'dock');
    // Find a quay x where working quay or harbour crane rolls true
    let qx = 50;
    for (let x = 49; x <= 53; x++) {
      if (hash01(x, 50, 402) < 0.6 || hash01(x, 50, 461) < 0.8) {
        qx = x;
        break;
      }
    }
    placeStruct(world, qx, 50, 'quay', { structureEra: 3 });
    // Non-port isolated quay far away
    world.tiles[91][90].terrain = 'water';
    world.tiles[91][90].elevation = 0;
    placeStruct(world, 90, 90, 'quay', { structureEra: 3 });

    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    const { emitter } = makeMockEmitter();

    kin.update(world, 0.016, 1.0, 0, qx, 50, 100, emitter);
    expect(kin.getActiveCounts().gantryCranes).toBe(1);

    kin.dispose();
  });

  it('animates titan_foundry ladle over casting trough, emits molten pour stream & glow when active, and stays dark when unpowered', () => {
    const world = createEmptyWorld();
    const foundry = placeStruct(world, 60, 60, 'titan_foundry');
    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    const { emitter, lights } = makeMockEmitter();

    const ladlePool = findPool(root, 'kin-foundry-ladles');
    const pourPool = findPool(root, 'kin-foundry-pour');
    const cablePool = findPool(root, 'kin-crane-cables');
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    let minX = Infinity;
    let maxX = -Infinity;
    let sawPourStream = false;
    let cableSpan = 0;

    for (let t = 0; t <= 18.0; t += 0.3) {
      kin.update(world, 0.3, t, 0.8, 62, 62, 60, emitter);
      expect(kin.getActiveCounts().gantryCranes).toBe(1);
      ladlePool.getMatrixAt(0, mat);
      pos.setFromMatrixPosition(mat);
      minX = Math.min(minX, pos.x);
      maxX = Math.max(maxX, pos.x);
      if (pourPool.count > 0) {
        sawPourStream = true;
        expect(pourPool.visible).toBe(true);
        const pourLit = pourPool.geometry.getAttribute('aInstLit') as THREE.InstancedBufferAttribute;
        expect(pourLit.getX(0)).toBe(1);
      }
      if (cablePool.count >= 2 && cableSpan === 0) {
        const p0 = new THREE.Vector3();
        const p1 = new THREE.Vector3();
        cablePool.getMatrixAt(0, mat);
        p0.setFromMatrixPosition(mat);
        cablePool.getMatrixAt(1, mat);
        p1.setFromMatrixPosition(mat);
        cableSpan = p0.distanceTo(p1);
      }
    }
    // Traverses across the casting yard (u in [-0.98, +0.98]) and attaches cables to outer trunnions (tu ± 0.074 -> span 0.148)
    expect(maxX - minX).toBeGreaterThan(1.4);
    expect(cableSpan).toBeCloseTo(0.148, 3);
    // Emitted glowing molten pour stream & warm light dot during center pour phase
    expect(sawPourStream).toBe(true);
    expect(lights.length).toBeGreaterThan(0);

    // Unpowered foundry -> 0 molten pour streams, 0 light dots & aInstLit === 0
    lights.length = 0;
    foundry.powered = false;
    foundry.missingUtility = 'power';
    for (let t = 19; t <= 36; t += 0.5) {
      kin.update(world, 0.5, t, 1.0, 62, 62, 60, emitter);
      expect(pourPool.count).toBe(0);
      expect(pourPool.visible).toBe(false);
    }
    expect(lights.length).toBe(0);
    const ladleLit = ladlePool.geometry.getAttribute('aInstLit') as THREE.InstancedBufferAttribute;
    expect(ladleLit.getX(0)).toBe(0);

    kin.dispose();
  });
});

describe('KineticInfra3D smooth-lifting bascule drawbridges & bridges.ts integration', () => {
  it('bridges.ts skips static bascule leaves only when ctx.dynamicDrawbridgeLeaves is true', () => {
    const world = createEmptyWorld();
    world.tiles[20][20].terrain = 'water';
    world.tiles[20][20].elevation = 0;
    const t = placeStruct(world, 20, 20, 'drawbridge');
    t.roadStyle = 'street';
    t.roadDir = 2;
    t.bridgeKind = 'drawbridge';
    t.bridgeGroupId = 7;
    t.drawbridgeOpen = true;

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    const buildWith = (dynamicLeaves: boolean) => {
      const ctx: ChunkBuildContext = {
        state: world,
        tiles: world.tiles,
        mesh,
        x0: 16,
        y0: 16,
        x1: 32,
        y1: 32,
        season: 'Summer',
        dynamicDrawbridgeLeaves: dynamicLeaves,
        batches: {
          solid: new GeoBatch(),
          emissive: new GeoBatch(),
          glass: new GeoBatch(),
          metal: new GeoBatch(),
          ground: new GeoBatch(),
          water: new GeoBatch(),
        },
      };
      buildRoadsChunk(ctx);
      return ctx.batches;
    };

    const staticBatches = buildWith(false);
    const dynamicBatches = buildWith(true);

    // Dynamic mode omits static leaves from metal batch, while emitting flush abutment deck apron + masonry towers!
    expect(staticBatches.metal.vertexCount).toBeGreaterThan(0);
    expect(dynamicBatches.metal.vertexCount).toBe(0);
    expect(dynamicBatches.ground.vertexCount).toBeGreaterThan(0);
    expect(dynamicBatches.solid.vertexCount).toBeGreaterThan(0);
    expect(dynamicBatches.emissive.vertexCount).toBeGreaterThan(0);
  });

  it('smoothly slews drawbridge gates & leaves on toggle, uses dedicated short/long pools, and guards T5-04 light dots', () => {
    const world = createEmptyWorld();
    // 1-tile drawbridge at (30, 30) -> 2 short leaves in kin-drawbridge-leaves
    world.tiles[30][30].terrain = 'water';
    world.tiles[30][30].elevation = 0;
    const db1 = placeStruct(world, 30, 30, 'drawbridge');
    db1.roadStyle = 'street';
    db1.roadDir = 2;
    db1.bridgeKind = 'drawbridge';
    db1.bridgeGroupId = 10;
    db1.drawbridgeOpen = false;

    // 2-tile drawbridge at (36, 30)-(37, 30) -> 2 long leaves in kin-drawbridge-leaves-long
    for (const x of [36, 37]) {
      world.tiles[30][x].terrain = 'water';
      world.tiles[30][x].elevation = 0;
      const db2 = placeStruct(world, x, 30, 'drawbridge');
      db2.roadStyle = 'street';
      db2.roadDir = 2;
      db2.bridgeKind = 'drawbridge';
      db2.bridgeGroupId = 11;
      db2.drawbridgeOpen = false;
    }

    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    const { emitter, lights } = makeMockEmitter();
    const leafPool = findPool(root, 'kin-drawbridge-leaves');
    const leafLongPool = findPool(root, 'kin-drawbridge-leaves-long');
    const gatePool = findPool(root, 'kin-drawbridge-gates');
    const postPool = findPool(root, 'kin-drawbridge-posts');

    // Verify matte vs metal material split across pools
    expect((leafPool.material as THREE.MeshStandardMaterial).roughness).toBeCloseTo(0.84, 2);
    expect((leafLongPool.material as THREE.MeshStandardMaterial).roughness).toBeCloseTo(0.84, 2);
    expect((gatePool.material as THREE.MeshStandardMaterial).roughness).toBeCloseTo(0.84, 2);
    expect((postPool.material as THREE.MeshStandardMaterial).roughness).toBeCloseTo(0.4, 2);

    // Initial state: closed (2 short leaves on 1-tile + 2 long leaves on 2-tile = 4 leaves total)
    kin.update(world, 0.016, 0.0, 0.5, 33, 30, 50, emitter);
    expect(kin.getActiveCounts().drawbridgeLeaves).toBe(4);
    expect(leafPool.count).toBe(2);
    expect(leafLongPool.count).toBe(2);
    expect(lights.length).toBe(0);

    // Leaves are never widened or thickened; along the road they stretch only enough to span a sloped seat
    const pTmp = new THREE.Vector3();
    const qTmp = new THREE.Quaternion();
    const sTmp = new THREE.Vector3();
    const mTmp = new THREE.Matrix4();
    leafPool.getMatrixAt(0, mTmp);
    mTmp.decompose(pTmp, qTmp, sTmp);
    expect(sTmp.x).toBeGreaterThanOrEqual(1);
    expect(sTmp.x).toBeLessThan(1.4);
    expect(sTmp.y).toBeCloseTo(1, 4);
    expect(sTmp.z).toBeCloseTo(1, 4);
    leafLongPool.getMatrixAt(0, mTmp);
    mTmp.decompose(pTmp, qTmp, sTmp);
    expect(sTmp.x).toBeGreaterThanOrEqual(1);
    expect(sTmp.x).toBeLessThan(1.4);
    expect(sTmp.y).toBeCloseTo(1, 4);
    expect(sTmp.z).toBeCloseTo(1, 4);

    const leafTipY = (idx: number): number => {
      const m = new THREE.Matrix4();
      leafPool.getMatrixAt(idx, m);
      return new THREE.Vector3(0.38, 0, 0).applyMatrix4(m).y;
    };
    const gateTipY = (idx: number): number => {
      const m = new THREE.Matrix4();
      gatePool.getMatrixAt(idx, m);
      return new THREE.Vector3(0.33, 0, 0).applyMatrix4(m).y;
    };

    const closedLeafY = leafTipY(0);
    const openGateY = gateTipY(0);

    // Toggle db1 open -> after 0.5s (phase ~0.21), gates are lowering & lamps flashing, leaves STILL flat!
    db1.drawbridgeOpen = true;
    kin.update(world, 0.5, 0.5, 0.5, 33, 30, 50, emitter);
    expect(gateTipY(0)).toBeLessThan(openGateY - 0.1);
    expect(leafTipY(0)).toBeCloseTo(closedLeafY, 4);
    expect(lights.length).toBeGreaterThan(0);
    // Verify T5-04 guard: all approach-edge flasher lights stay outside the bridge tile interior [30, 31]
    for (const [lx] of lights) {
      expect(lx < 30 || lx > 31).toBe(true);
    }

    // After another 2.5s (phase = 1.0), gates horizontal and short leaves fully lifted (at least 52°)
    kin.update(world, 2.5, 3.0, 0.5, 33, 30, 50, emitter);
    const openLeafY = leafTipY(0);
    const hingeToTip = (): number => {
      const m = new THREE.Matrix4();
      leafPool.getMatrixAt(0, m);
      const d = new THREE.Vector3(0.38, 0, 0).applyMatrix4(m).sub(new THREE.Vector3(0, 0, 0).applyMatrix4(m));
      return Math.asin(d.y / d.length());
    };
    expect(hingeToTip()).toBeGreaterThan((51 * Math.PI) / 180);
    expect(openLeafY).toBeGreaterThan(closedLeafY + 0.1);

    // Unpowered drawbridge emits ZERO warning flasher lights!
    lights.length = 0;
    db1.powered = false;
    kin.update(world, 0.1, 3.1, 1.0, 33, 30, 50, emitter);
    expect(lights.length).toBe(0);
    db1.powered = true;

    // Reverse: toggle closed -> leaves lower first while gates stay down, then gates lift!
    db1.drawbridgeOpen = false;
    kin.update(world, 1.0, 4.1, 0.5, 33, 30, 50, emitter); // phase ~0.58
    const loweringLeafY = leafTipY(0);
    expect(loweringLeafY).toBeGreaterThan(closedLeafY + 0.01);
    expect(loweringLeafY).toBeLessThan(openLeafY - 0.01);

    kin.update(world, 2.0, 6.1, 0.5, 33, 30, 50, emitter); // phase = 0
    expect(leafTipY(0)).toBeCloseTo(closedLeafY, 4);
    expect(gateTipY(0)).toBeCloseTo(openGateY, 3);

    kin.dispose();
  });
});

describe('short drawbridge spans meet the road', () => {
  // On a 1 or 2 tile crossing the deck climbs from the shore inside the leaf's own length. A level leaf at mid-span
  // height left the whole bridge floating above the road, with cars driving underneath it.
  for (const len of [1, 2]) {
    it(`${len}-tile span: lowered leaves and aprons follow the road deck, raised leaves clear a hull`, () => {
      const world = createEmptyWorld();
      const x0 = 30;
      const y = 30;
      for (let x = x0; x < x0 + len; x++) {
        world.tiles[y][x].terrain = 'water';
        world.tiles[y][x].elevation = 0;
        const db = placeStruct(world, x, y, 'drawbridge');
        db.roadStyle = 'street';
        db.roadDir = 2;
        db.bridgeKind = 'drawbridge';
        db.bridgeGroupId = 31;
        db.drawbridgeOpen = false;
      }
      for (const x of [x0 - 1, x0 + len]) {
        const road = placeStruct(world, x, y, 'road');
        road.roadStyle = 'street';
        road.roadDir = 2;
      }
      world.markAllRenderDirty();
      const mesh = getTerrainMeshCache();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion, undefined, undefined, world.renderFullDirtyVersion);
      const road = (x: number) => getRoadDeckHeightAt(mesh, world.tiles, x, y + 0.5);

      const root = new THREE.Group();
      const kin = new KineticInfra3D(root);
      const { emitter } = makeMockEmitter();
      kin.update(world, 0.016, 0.0, 0.5, x0, y, 50, emitter);
      const pool = findPool(root, len === 1 ? 'kin-drawbridge-leaves' : 'kin-drawbridge-leaves-long');
      const run = len === 1 ? 0.38 : 0.86;
      const at = (i: number, localX: number): THREE.Vector3 => {
        const m = new THREE.Matrix4();
        pool.getMatrixAt(i, m);
        return new THREE.Vector3(localX, 0, 0).applyMatrix4(m);
      };
      expect(pool.count).toBe(2);
      const lowered: number[] = [];
      for (let i = 0; i < pool.count; i++) {
        for (let k = 0; k <= 4; k++) {
          const p = at(i, (run * k) / 4);
          expect(Math.abs(p.y - road(p.x))).toBeLessThan(0.08);
        }
        lowered.push(at(i, run).y);
      }

      const batches = {
        solid: new GeoBatch(),
        emissive: new GeoBatch(),
        glass: new GeoBatch(),
        metal: new GeoBatch(),
        ground: new GeoBatch(),
        water: new GeoBatch(),
      };
      for (let x = x0; x < x0 + len; x++) {
        emitBridgeTile(
          { state: world, tiles: world.tiles, mesh, x0: 16, y0: 16, x1: 48, y1: 48, season: 'Summer', dynamicDrawbridgeLeaves: true, batches },
          x,
          y,
          world.tiles[y][x]
        );
      }
      // The aprons start at road height at both ends of the crossing
      for (const edge of [x0, x0 + len]) {
        const { pos } = batches.ground;
        const ys: number[] = [];
        for (let i = 0; i < batches.ground.vertexCount; i++) {
          if (Math.abs(pos[i * 3] - edge) < 0.01) ys.push(pos[i * 3 + 1]);
        }
        expect(ys.length).toBeGreaterThan(0);
        for (const h of ys) expect(Math.abs(h - road(edge === x0 ? edge + 0.001 : edge - 0.001))).toBeLessThan(0.02);
      }

      // Fully raised: just in from the hinge the leaf is above where the lowered deck was
      for (let x = x0; x < x0 + len; x++) world.tiles[y][x].drawbridgeOpen = true;
      kin.update(world, 3.0, 3.0, 0.5, x0, y, 50, emitter);
      for (let i = 0; i < pool.count; i++) {
        const hinge = at(i, 0);
        const tip = at(i, run);
        const k = 0.1 / Math.abs(tip.x - hinge.x);
        expect(hinge.y + (tip.y - hinge.y) * k).toBeGreaterThan(lowered[i] + 0.1);
      }
      kin.dispose();
      clearDrawbridgeLiftPhases();
    });
  }
});

describe('canal drawbridge crossing', () => {
  it('no canal bank stands proud of the road across the carriageway', () => {
    const world = createEmptyWorld();
    const x = 30;
    const y = 30;
    for (let cy = y - 2; cy <= y + 2; cy++) if (cy !== y) placeStruct(world, x, cy, 'canal');
    const db = placeStruct(world, x, y, 'drawbridge');
    db.underCanal = true;
    db.roadStyle = 'street';
    db.roadDir = 2;
    db.bridgeKind = 'drawbridge';
    db.bridgeGroupId = 32;
    for (const rx of [x - 1, x + 1]) {
      const road = placeStruct(world, rx, y, 'road');
      road.roadStyle = 'street';
      road.roadDir = 2;
    }
    world.markAllRenderDirty();
    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion, undefined, undefined, world.renderFullDirtyVersion);
    const batches = {
      solid: new GeoBatch(),
      emissive: new GeoBatch(),
      glass: new GeoBatch(),
      metal: new GeoBatch(),
      ground: new GeoBatch(),
      water: new GeoBatch(),
    };
    emitBridgeTile(
      { state: world, tiles: world.tiles, mesh, x0: 16, y0: 16, x1: 48, y1: 48, season: 'Summer', dynamicDrawbridgeLeaves: true, batches },
      x,
      y,
      db
    );
    for (const edge of [x, x + 1]) {
      const limit = getRoadDeckHeightAt(mesh, world.tiles, edge === x ? x + 0.001 : x + 0.999, y + 0.5) + 0.01;
      const { pos } = batches.solid;
      let highest = -Infinity;
      for (let i = 0; i < batches.solid.vertexCount; i++) {
        const [vx, vy, vz] = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
        // the bank occupies the 0.12 strip inside each crossed edge; the middle of its end faces is what a car would hit
        if (Math.abs(vx - edge) <= 0.121 && vz > y - 0.001 && vz < y + 1.001 && Math.abs(vz - y) < 0.01) highest = Math.max(highest, vy);
      }
      expect(highest).toBeGreaterThan(-Infinity);
      expect(highest).toBeLessThanOrEqual(limit);
    }
  });
});

describe('KineticInfra3D published drawbridge lift phase', () => {
  function buildSpan(world: WorldState, y: number, x0: number, len: number, group: number): Tile[] {
    const out: Tile[] = [];
    for (let x = x0; x < x0 + len; x++) {
      world.tiles[y][x].terrain = 'water';
      world.tiles[y][x].elevation = 0;
      const db = placeStruct(world, x, y, 'drawbridge');
      db.roadStyle = 'street';
      db.roadDir = 2;
      db.bridgeKind = 'drawbridge';
      db.bridgeGroupId = group;
      db.drawbridgeOpen = false;
      out.push(db);
    }
    return out;
  }

  it('keeps every span tile blocked until the slewed phase reaches 0, even on non-leaf tiles', () => {
    clearDrawbridgeLiftPhases();
    const world = createEmptyWorld();
    const span = buildSpan(world, 30, 50, 3, 20); // leaf lives on the middle tile only
    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    const { emitter } = makeMockEmitter();

    kin.update(world, 0.016, 0.0, 0.5, 51, 30, 50, emitter);
    for (let i = 0; i < 3; i++) expect(isDrawbridgeBlocked(span[i], 50 + i, 30)).toBe(false);

    for (const t of span) t.drawbridgeOpen = true;
    kin.update(world, 3.0, 3.0, 0.5, 51, 30, 50, emitter);
    expect(getDrawbridgeLiftPhase(50, 30)).toBe(1);

    for (const t of span) t.drawbridgeOpen = false;
    kin.update(world, 1.0, 4.0, 0.5, 51, 30, 50, emitter); // phase ~0.58
    for (let i = 0; i < 3; i++) {
      expect(getDrawbridgeLiftPhase(50 + i, 30)).toBeGreaterThan(0.001);
      expect(isDrawbridgeBlocked(span[i], 50 + i, 30)).toBe(true);
    }
    kin.update(world, 3.0, 7.0, 0.5, 51, 30, 50, emitter);
    for (let i = 0; i < 3; i++) {
      expect(getDrawbridgeLiftPhase(50 + i, 30)).toBe(0);
      expect(isDrawbridgeBlocked(span[i], 50 + i, 30)).toBe(false);
    }
    kin.dispose();
    expect(getDrawbridgeLiftPhase(50, 30)).toBeUndefined();
  });

  it('leaves wait, gates down, for a vehicle still on them, but not forever', () => {
    const world = createEmptyWorld();
    const span = buildSpan(world, 30, 30, 2, 42);
    world.markAllRenderDirty();
    const kin = new KineticInfra3D(new THREE.Group());
    const { emitter } = makeMockEmitter();
    kin.update(world, 0.1, 0, 0.5, 30, 30, 50, emitter);
    span.forEach((t) => (t.drawbridgeOpen = true));
    let time = 0;
    const run = (seconds: number, carOnLeaf: boolean): number => {
      for (let i = 0; i < Math.round(seconds * 10); i++) {
        if (carOnLeaf) noteDrawbridgeVehicle(30, 30);
        time += 0.1;
        kin.update(world, 0.1, time, 0.5, 30, 30, 50, emitter);
      }
      return getDrawbridgeLiftPhase(31, 30)!; // the other leaf waits with it
    };
    expect(run(1.5, true)).toBeCloseTo(0.25, 5);
    expect(run(0.5, false)).toBeGreaterThan(0.4); // it drove off: up they go

    // A car that never leaves holds them only a few seconds
    span.forEach((t) => (t.drawbridgeOpen = false));
    run(5, false);
    span.forEach((t) => (t.drawbridgeOpen = true));
    expect(run(7, true)).toBe(1);
    kin.dispose();
  });

  it('publishes which tile of a span holds the leaves', () => {
    const world = createEmptyWorld();
    const span = buildSpan(world, 30, 30, 3, 41);
    world.markAllRenderDirty();
    const kin = new KineticInfra3D(new THREE.Group());
    const { emitter } = makeMockEmitter();
    span.forEach((t) => (t.drawbridgeOpen = true));
    kin.update(world, 3.0, 3.0, 0.5, 30, 30, 50, emitter);
    const stop = (from: number, to: number) => mustStopForDrawbridge(span[from], 30 + from, 30, span[to], 30 + to, 30);
    expect(stop(0, 1)).toBe(true);
    expect(stop(2, 1)).toBe(true);
    expect(stop(1, 2)).toBe(false);
    kin.dispose();
  });

  it('still slews and publishes phase for drawbridges outside the cull radius', () => {
    clearDrawbridgeLiftPhases();
    const world = createEmptyWorld();
    const span = buildSpan(world, 30, 50, 3, 21);
    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    const { emitter } = makeMockEmitter();

    // Camera far away, small cull radius: nothing is emitted, but phase must still settle.
    kin.update(world, 0.016, 0.0, 0.5, 200, 200, 10, emitter);
    for (const t of span) t.drawbridgeOpen = true;
    kin.update(world, 3.0, 3.0, 0.5, 200, 200, 10, emitter);
    expect(kin.getActiveCounts().drawbridgeLeaves).toBe(0);
    expect(getDrawbridgeLiftPhase(51, 30)).toBe(1);
    for (const t of span) t.drawbridgeOpen = false;
    kin.update(world, 1.0, 4.0, 0.5, 200, 200, 0, emitter); // cullR <= 0 still slews
    expect(getDrawbridgeLiftPhase(50, 30)).toBeGreaterThan(0.001);
    expect(isDrawbridgeBlocked(span[0], 50, 30)).toBe(true);
    kin.update(world, 3.0, 7.0, 0.5, 200, 200, 10, emitter);
    expect(isDrawbridgeBlocked(span[0], 50, 30)).toBe(false);
    kin.dispose();
  });
});

describe('KineticInfra3D animated fountains', () => {
  it('animates fountains across parks, civic, landmarks & casinos, turns off unpowered/boarded & snowy winter', () => {
    // the fountains belong to the base designs; a catalog look on the same lot has no basin to fill
    setBaseDesignsOnly(true);
    onTestFinished(() => setBaseDesignsOnly(false));
    const world = createEmptyWorld();
    const parkSq = placeStruct(world, 20, 20, 'park', { parkStyle: 'town_square' });
    // Classic park with variant === 0 fountain
    let px = 22;
    const py = 20;
    let neededVar = 0;
    while (pocketParkStyleIndex(px, py, neededVar) !== 0) neededVar++;
    placeStruct(world, px, py, 'park', { variant: neededVar });
    placeStruct(world, 26, 20, 'campus_quad');
    placeStruct(world, 32, 20, 'art_museum'); // 2 fountains
    placeStruct(world, 40, 20, 'theme_park_gate');
    placeStruct(world, 46, 20, 'neon_casino', { casinoTheme: 'paris' }); // 2 fountains

    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    const { emitter } = makeMockEmitter();

    const jetPool = findPool(root, 'kin-fountain-jets');
    const ripplePool = findPool(root, 'kin-fountain-ripples');

    // Summer: 1 + 1 + 1 + 2 + 1 + 2 = 8 active fountains
    kin.update(world, 0.016, 1.0, 0.8, 32, 20, 60, emitter);
    expect(kin.getActiveCounts().fountains).toBe(8);
    const nearJets = jetPool.count;
    expect(nearJets).toBeGreaterThan(70);
    expect(ripplePool.count).toBeGreaterThanOrEqual(8);
    const jetLit = jetPool.geometry.getAttribute('aInstLit') as THREE.InstancedBufferAttribute;
    expect(jetLit.getX(0)).toBe(1);

    // Wide-zoom farLod skips radial micro-droplets, leaving only central crowns & ripples
    kin.update(world, 0.016, 1.05, 0.8, 32, 20, 60, emitter, true);
    expect(kin.getActiveCounts().fountains).toBe(8);
    expect(jetPool.count).toBe(8);
    expect(jetPool.count).toBeLessThan(nearJets);
    expect(ripplePool.count).toBeGreaterThanOrEqual(8);

    // Unpower one park -> count drops from 8 to 7
    parkSq.powered = false;
    parkSq.missingUtility = 'power';
    kin.update(world, 0.016, 1.2, 0.8, 32, 20, 60, emitter);
    expect(kin.getActiveCounts().fountains).toBe(7);

    // Freezing snowy winter -> all fountains shut off!
    world.season = 'Winter';
    world.getSnowyWinter = () => true;
    kin.update(world, 0.016, 1.5, 0.8, 32, 20, 60, emitter);
    expect(kin.getActiveCounts().fountains).toBe(0);
    expect(jetPool.count).toBe(0);
    expect(jetPool.visible).toBe(false);
    expect(ripplePool.count).toBe(0);
    expect(ripplePool.visible).toBe(false);

    kin.dispose();
  });

  it('puts no base fountain in front of a museum that draws a catalog look', async () => {
    await preloadAllCatalogPacks();
    const count = (): number => {
      const world = createEmptyWorld();
      placeStruct(world, 32, 20, 'art_museum');
      const kin = new KineticInfra3D(new THREE.Group());
      kin.update(world, 0.016, 1.0, 0.8, 32, 20, 60, makeMockEmitter().emitter);
      const n = kin.getActiveCounts().fountains;
      kin.dispose();
      return n;
    };
    expect(count()).toBe(0); // this lot draws a catalog museum
    setBaseDesignsOnly(true);
    onTestFinished(() => setBaseDesignsOnly(false));
    expect(count()).toBe(2); // the base museum on the same lot keeps both
  });

  it('skips central crown on 2x2 town_square statue fountain and raises ripples above water disk', () => {
    const world = createEmptyWorld();
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const cell = world.tiles[24 + dy][24 + dx];
        cell.structure = 'park';
        cell.parkStyle = 'town_square';
        cell.ownerCivId = 1;
        cell.buildProgress = 100;
        cell.powered = true;
        cell.multiTileOrigin = { x: 24, y: 24 };
        cell.multiTileSize = { w: 2, h: 2 };
      }
    }
    world.markAllRenderDirty();

    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    const { emitter } = makeMockEmitter();
    const jetPool = findPool(root, 'kin-fountain-jets');
    const ripplePool = findPool(root, 'kin-fountain-ripples');

    // Near view: radial jets emitted outside statue plinth, no central crown
    kin.update(world, 0.016, 1.0, 0.5, 25, 25, 40, emitter, false);
    expect(kin.getActiveCounts().fountains).toBe(1);
    expect(jetPool.count).toBeGreaterThan(0);
    expect(ripplePool.count).toBeGreaterThan(0);

    // Verify ripple height is fn.wy + 0.033 (strictly above town_square's +0.031 water disk!)
    const fr = resolveRideLotFrame(world.tiles, world.tiles[24][24], 24, 24);
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    ripplePool.getMatrixAt(0, m);
    pos.setFromMatrixPosition(m);
    expect(pos.y).toBeCloseTo(fr.y0 + 0.015 + 0.033, 4);

    // Far LOD skips radial droplets AND statue fountain skips central crown -> 0 jet stipple!
    kin.update(world, 0.016, 1.05, 0.5, 25, 25, 40, emitter, true);
    expect(jetPool.count).toBe(0);
    expect(ripplePool.count).toBeGreaterThan(0);

    kin.dispose();
  });
});

describe('KineticInfra3D showcase metropolis integration', () => {
  it('runs cleanly on showcase metropolis with finite transforms and compact draw call count', () => {
    const world = createShowcaseMetropolis();
    world.month = 6; // Ensure non-winter for fountain verification
    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    const { emitter } = makeMockEmitter();
    const c = MAP_SIZE / 2;

    kin.update(world, 0.016, 10.0, 0.7, c, c, 1e4, emitter);
    kin.update(world, 0.032, 10.032, 0.7, c, c, 1e4, emitter);

    const counts = kin.getActiveCounts();
    expect(counts.windTurbines + counts.windmills + counts.gantryCranes + counts.drawbridgeLeaves + counts.fountains).toBeGreaterThan(0);
    expect(countVisibleMeshes(root)).toBeLessThanOrEqual(16);

    // Verify all uploaded matrices are strictly finite
    const mat = new THREE.Matrix4();
    root.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      if (m.isInstancedMesh && m.visible) {
        for (let i = 0; i < m.count; i++) {
          m.getMatrixAt(i, mat);
          for (let k = 0; k < 16; k++) {
            expect(Number.isFinite(mat.elements[k])).toBe(true);
          }
        }
      }
    });

    kin.dispose();
  });
});
