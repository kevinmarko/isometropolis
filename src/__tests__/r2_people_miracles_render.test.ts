import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { centerCameraOnTile } from '../render/isoMath.ts';
import { renderWorld, getTerrainMeshCache } from '../render/sprites.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import {
  CHUNKS_PER_SIDE,
  ELEV_UNIT,
  groundHeightAt,
} from '../render3d/coords3d.ts';
import { DynamicLayer3D } from '../render3d/dynamic3d.ts';
import { getDynamicVehicleMaterial } from '../render3d/dynamic/materials.ts';
import { createArchetypeGeometries } from '../render3d/dynamic/models.ts';
import { ARCHETYPE_ANIMATED, ARCHETYPE_IDS } from '../render3d/dynamic/types.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { roadWidthSpec, surfaceRoadYAt } from '../render3d/roads/splines.ts';
import { buildMiracleHighlightInstances, computeChunkSignature, computeShadowHalfExtent, MAX_LAMP_POOLS, MAX_MIRACLE_RINGS, MAX_MIRACLE_TILES, collectChunksToEnqueueOnDirty } from '../render3d/renderer3d.ts';
import { buildTerrainChunk } from '../render3d/terrain3d.ts';
import { terrainSurfaceHeightAt } from '../render3d/terrainField.ts';
import { WorldState } from '../sim/engine.ts';
import { SHOWCASE_OFFSET, createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import {
  MAP_SIZE,
  type CameraState,
  type MapPreset,
  type Tile,
  type UnitRole,
  type WorldSnapshot,
} from '../types.ts';
import { resolveUnitArch } from '../render3d/dynamic/pedestrians.ts';

const SNAP_CACHE = new Map<string, WorldSnapshot>();

function createIsolatedWorld(preset: MapPreset = 'living_pantheon', seed = 2026): WorldState {
  const key = `${preset}:${seed}`;
  let snap = SNAP_CACHE.get(key);
  if (!snap) {
    const base = new WorldState(preset, seed);
    snap = base.toSnapshot();
    SNAP_CACHE.set(key, snap);
  }
  const w = new WorldState(preset, seed, true);
  w.restoreFromSnapshot(snap, true);
  for (const c of w.civs) c.autoBuild = false;
  return w;
}

function clearFlat(world: WorldState, terrain: Tile['terrain'] = 'grass', elev: 0 | 1 | 2 | 3 | 4 = 1): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.elevation = elev;
      t.terrain = terrain;
      t.moisture = elev === 0 ? 100 : 20;
      t.ownerCivId = 1;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
      t.structureEra = 3;
      t.level = 1;
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.blessedTimer = 0;
      t.plagueTimer = 0;
      t.onFire = 0;
      t.wasteLoad = 0;
      t.pollution = 0;
      t.districtId = null;
      t.roadStyle = undefined;
      t.roadDir = undefined;
      t.diagEdges = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      t.drawbridgeOpen = false;
      t.subwayTunnel = false;
      t.hasSubwayStation = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  world.units = [];
  world.effects = [];
  world.weather = [];
  world.tradeRoutes = [];
  world.transitLines = [];
  world.miracleHighlights = [];
  for (const c of world.civs) c.rallyPoint = null;
  world.markAllRenderDirty();
}

function createTrackingMockCtx() {
  let fillRectCalls = 0;
  let fillCalls = 0;
  let strokeCalls = 0;
  let ellipseCalls = 0;
  let arcCalls = 0;
  let saveDepth = 0;
  const fillStyles: string[] = [];
  const strokeStyles: string[] = [];
  let currentFill = '#000';
  let currentStroke = '#000';

  const ctx = {
    canvas: { width: 1440, height: 900 },
    get fillStyle() {
      return currentFill;
    },
    set fillStyle(v: string) {
      currentFill = v;
      if (typeof v === 'string') fillStyles.push(v);
    },
    get strokeStyle() {
      return currentStroke;
    },
    set strokeStyle(v: string) {
      currentStroke = v;
      if (typeof v === 'string') strokeStyles.push(v);
    },
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDashOffset: 0,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: () => {
      saveDepth++;
    },
    restore: () => {
      saveDepth--;
    },
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    bezierCurveTo: () => {},
    arc: () => {
      arcCalls++;
    },
    ellipse: () => {
      ellipseCalls++;
    },
    rect: () => {},
    roundRect: () => {},
    fillRect: () => {
      fillRectCalls++;
    },
    strokeRect: () => {},
    clearRect: () => {},
    fill: () => {
      fillCalls++;
    },
    stroke: () => {
      strokeCalls++;
    },
    clip: () => {},
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    setTransform: () => {},
    setLineDash: () => {},
    fillText: () => {},
    strokeText: () => {},
    measureText: (txt: string) => ({ width: (txt?.length ?? 0) * 6.5 }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
  } as unknown as CanvasRenderingContext2D;

  return {
    ctx,
    get fillRectCalls() {
      return fillRectCalls;
    },
    get fillCalls() {
      return fillCalls;
    },
    get strokeCalls() {
      return strokeCalls;
    },
    get ellipseCalls() {
      return ellipseCalls;
    },
    get arcCalls() {
      return arcCalls;
    },
    get saveDepth() {
      return saveDepth;
    },
    fillStyles,
    strokeStyles,
    reset() {
      fillRectCalls = 0;
      fillCalls = 0;
      strokeCalls = 0;
      ellipseCalls = 0;
      arcCalls = 0;
      saveDepth = 0;
      fillStyles.length = 0;
      strokeStyles.length = 0;
    },
  };
}

function assertValidBatch(batch: GeoBatch, label: string): void {
  expect(batch.pos.length % 9, `${label}: pos len multiple of 9`).toBe(0);
  expect(batch.nor.length, `${label}: nor len`).toBe(batch.pos.length);
  expect(batch.col.length, `${label}: col len`).toBe(batch.pos.length);
  for (let i = 0; i < batch.pos.length; i++) {
    expect(Number.isFinite(batch.pos[i]), `${label}: pos[${i}] finite`).toBe(true);
    expect(Number.isFinite(batch.nor[i]), `${label}: nor[${i}] finite`).toBe(true);
    expect(Number.isFinite(batch.col[i]), `${label}: col[${i}] finite`).toBe(true);
  }
  for (let i = 0; i < batch.nor.length; i += 3) {
    const len = Math.hypot(batch.nor[i], batch.nor[i + 1], batch.nor[i + 2]);
    expect(Math.abs(len - 1), `${label}: unit normal`).toBeLessThan(1e-3);
  }
}

describe('M3 R2 3D People, R5 Miracle Fade, R4 Scaling & R6 Terrain/Overlay', () => {
  it('R2: all 35 dynamic archetypes have finite geometry, grounded min.y, and articulated aLimb attributes', () => {
    expect(ARCHETYPE_IDS.length).toBe(79);
    const geos = createArchetypeGeometries();
    const waterIds = new Set(['ferry', 'cargo_ship', 'boat', 'warship', 'aegis_cruiser', 'canoe', 'trireme', 'dreadnought', 'kraken', 'leviathan', 'abyssal_kraken', 'void_kraken']);

    for (const id of ARCHETYPE_IDS) {
      const g = geos[id];
      expect(g, `geometry exists for ${id}`).toBeDefined();
      const pos = g.getAttribute('position');
      const nor = g.getAttribute('normal');
      const aTint = g.getAttribute('aTint');
      const aEmis = g.getAttribute('aEmis');
      const aLimb = g.getAttribute('aLimb');
      expect(pos.count).toBeGreaterThan(0);
      expect(aLimb).toBeDefined();
      expect(aLimb.itemSize).toBe(3);
      expect(g.boundingBox).not.toBeNull();
      expect(g.boundingSphere).not.toBeNull();

      const minY = g.boundingBox!.min.y;
      expect(minY, `${id} minY`).toBeGreaterThanOrEqual(waterIds.has(id) ? -0.04 : -1e-5);

      let nonZeroLimb = 0;
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
        expect(Number.isFinite(aTint.getX(i))).toBe(true);
        expect(Number.isFinite(aEmis.getX(i))).toBe(true);
        const nLen = Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i));
        expect(Math.abs(nLen - 1)).toBeLessThan(1e-3);
        if (Math.abs(aLimb.getX(i)) > 0.001) nonZeroLimb++;
      }

      if (ARCHETYPE_ANIMATED[id]) {
        expect(pos.count, `${id} vertex count`).toBeGreaterThan(36);
        expect(nonZeroLimb, `${id} articulated limb vertices`).toBeGreaterThan(0);
      }
      g.dispose();
    }
  });

  it('R2: DynamicLayer3D emits grounded showcase pedestrians, all 20 new UnitRoles, obeys T5-04 drawbridge & cullR=0', () => {
    const showcase = createShowcaseMetropolis();
    const scene = new THREE.Scene();
    const dyn = new DynamicLayer3D(scene);
    const target = new THREE.Vector3(56 + SHOWCASE_OFFSET, 0, 56 + SHOWCASE_OFFSET);

    dyn.update(showcase, 0.016, 2.5, 0.38, target, 40, 0.0);
    const pedMesh = scene.getObjectByName('dynamic-pedestrian') as THREE.InstancedMesh;
    const comMesh = scene.getObjectByName('dynamic-commuter') as THREE.InstancedMesh;
    expect(pedMesh).toBeDefined();
    expect(comMesh).toBeDefined();
    expect(pedMesh.count).toBeGreaterThan(0);
    expect(comMesh.count).toBeGreaterThan(0);

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const swingAttr = pedMesh.geometry.getAttribute('aSwing') as THREE.InstancedBufferAttribute;
    expect(swingAttr).toBeDefined();
    for (let i = 0; i < pedMesh.count; i++) {
      pedMesh.getMatrixAt(i, mat);
      pos.setFromMatrixPosition(mat);
      expect(Number.isFinite(pos.x) && Number.isFinite(pos.y) && Number.isFinite(pos.z)).toBe(true);
      expect(Number.isFinite(swingAttr.getX(i))).toBe(true);
      const gy = groundHeightAt(mesh, showcase.tiles, pos.x, pos.z);
      expect(Math.abs(pos.y - gy)).toBeLessThanOrEqual(0.06);
    }

    // Spawn all 20 non-vehicle UnitRoles on valid tiles
    const world = createIsolatedWorld();
    clearFlat(world, 'grass', 1);
    for (let x = 20; x < 30; x++) {
      world.tiles[30][x].elevation = 0;
      world.tiles[30][x].terrain = 'water';
    }
    world.tiles[25][25].structure = 'drawbridge';
    world.tiles[25][25].terrain = 'water';
    world.tiles[25][25].elevation = 0;
    world.tiles[25][25].drawbridgeOpen = true;
    world.markAllRenderDirty();

    const rolesAndCoords: Array<[UnitRole, number, number, string]> = [
      ['villager', 22.5, 22.5, 'dynamic-pedestrian'],
      ['trader', 23.5, 22.5, 'dynamic-commuter'],
      ['builder', 24.5, 22.5, 'dynamic-worker'],
      ['scholar', 25.5, 22.5, 'dynamic-scholar'],
      ['priest', 26.5, 22.5, 'dynamic-priest'],
      ['soldier', 27.5, 22.5, 'dynamic-vanguard'],
      ['sapper', 28.5, 22.5, 'dynamic-sapper'],
      ['archer', 22.5, 23.5, 'dynamic-marksman'],
      ['ranger', 23.5, 23.5, 'dynamic-ranger'],
      ['mage', 24.5, 23.5, 'dynamic-technomancer'],
      ['cavalry', 25.5, 23.5, 'dynamic-interceptor'],
      ['paladin', 26.5, 23.5, 'dynamic-paladin'],
      ['avatar', 27.5, 23.5, 'dynamic-avatar'],
      ['wildlife', 28.5, 23.5, 'dynamic-wildlife'],
      ['siege', 22.5, 24.5, 'dynamic-pulse_artillery'],
      ['parade_float', 23.5, 24.5, 'dynamic-parade_float'],
      ['dragon', 24.5, 24.5, 'dynamic-sky_drake'],
      ['behemoth', 25.5, 24.5, 'dynamic-iron_colossus'],
      ['warship', 22.5, 30.5, 'dynamic-aegis_cruiser'],
      ['kraken', 25.5, 30.5, 'dynamic-abyssal_kraken'],
    ];

    for (const [role, x, y] of rolesAndCoords) {
      world.spawnUnit({
        role,
        civId: 1,
        x,
        y,
        tx: x + 1,
        ty: y,
        state: 'move',
        homeX: Math.floor(x),
        homeY: Math.floor(y),
        carryType: 'none',
        carryAmount: 0,
        hp: 100,
        maxHp: 100,
        attack: 5,
        cooldown: 0,
        era: 3,
        animPhase: 0,
        stateTimer: 0,
      });
    }
    // Also spawn a villager inside open drawbridge (25.5, 25.5) -> must be suppressed
    world.spawnUnit({
      role: 'villager',
      civId: 1,
      x: 25.5,
      y: 25.5,
      tx: 26.5,
      ty: 25.5,
      state: 'move',
      homeX: 24,
      homeY: 25,
      carryType: 'none',
      carryAmount: 0,
      hp: 100,
      maxHp: 100,
      attack: 0,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });

    dyn.update(world, 0.016, 3.0, 0.38, new THREE.Vector3(25, 0, 26), 50, 0.0);
    // Age III units are drawn modern or astral depending on the unit (styleEra.ts): ask the resolver which model
    const ERA_KIT_ROLES = new Set<UnitRole>(['soldier', 'archer', 'mage', 'cavalry', 'siege', 'dragon', 'behemoth', 'warship', 'kraken']);
    for (const [role, , , listed] of rolesAndCoords) {
      const u = world.units.find((v) => v.role === role)!;
      const meshName = ERA_KIT_ROLES.has(role) ? `dynamic-${resolveUnitArch(u)}` : listed;
      const im = scene.getObjectByName(meshName) as THREE.InstancedMesh;
      expect(im.count, `${meshName} emitted`).toBeGreaterThan(0);
    }
    // Open drawbridge villager was skipped -> only 1 villager emitted
    expect(pedMesh.count).toBe(1);

    // cullR = 0 clears all active instances
    dyn.update(world, 0.016, 3.5, 0.38, new THREE.Vector3(25, 0, 26), 0, 0.0);
    for (const id of ARCHETYPE_IDS) {
      const im = scene.getObjectByName(`dynamic-${id}`) as THREE.InstancedMesh;
      expect(im.count, `cullR=0 ${id}`).toBe(0);
      expect(im.visible).toBe(false);
    }

    dyn.dispose();
  }, 15000);

  it('R2 & R5 & R6: sprites.ts suppresses 2D units/zone-pads/blessedTimer/solar_blessing/effects in 3D & bounds subway X-ray', () => {
    const world = createIsolatedWorld();
    clearFlat(world, 'grass', 1);
    world.season = 'Summer';
    world.dayTime = 0.4;

    const houseTile = world.tiles[50][50];
    houseTile.structure = 'house';
    houseTile.zone = 'residential';
    houseTile.zoneDensity = 2;
    houseTile.blessedTimer = 16;
    houseTile.wasteLoad = 80;
    houseTile.onFire = 5;
    houseTile.pollution = 80;

    for (const role of ['wildlife', 'villager', 'builder', 'soldier'] as const) {
      world.spawnUnit({
        role,
        civId: 1,
        x: 51.5,
        y: 50.5,
        tx: 52.5,
        ty: 50.5,
        state: 'move',
        homeX: 50,
        homeY: 50,
        carryType: 'none',
        carryAmount: 0,
        hp: 100,
        maxHp: 100,
        attack: 5,
        cooldown: 0,
        era: 3,
        animPhase: 0,
        stateTimer: 0,
      });
    }

    const cam: CameraState = { x: 0, y: 0, zoom: 1.2, rotation: 0 };
    centerCameraOnTile(cam, 50, 50);
    const mock = createTrackingMockCtx();

    // 1. overlayOnly: true suppresses 2D wildlife specks, 2D humanoids, drawZonePad on built lots, blessedTimer & waste/fire/pollution bleeds
    renderWorld(mock.ctx, world, cam, 1440, 900, {
      hoverTile: null,
      selectedTile: null,
      previewTiles: [],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'zone_res',
      overlay: 'none',
      timeSec: 2.0,
      gridMode: 'off',
      showProblemBadges: false,
      overlayOnly: true,
      viewLayer: 'surface',
    });
    expect(mock.fillRectCalls).toBe(0);
    expect(mock.ellipseCalls).toBe(0);
    expect(mock.fillCalls).toBe(0);
    expect(mock.arcCalls).toBe(0);
    expect(mock.strokeCalls).toBeLessThanOrEqual(12);
    expect(mock.saveDepth).toBe(0);

    // 2. Empty zoned lot still gets drawZonePad in overlayOnly: true, while built lot does not
    houseTile.onFire = 0;
    houseTile.wasteLoad = 0;
    houseTile.pollution = 0;
    world.tiles[50][52].zone = 'residential';
    world.tiles[50][52].structure = 'none';
    mock.reset();
    renderWorld(mock.ctx, world, cam, 1440, 900, {
      hoverTile: null,
      selectedTile: null,
      previewTiles: [],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'zone_res',
      overlay: 'zoning',
      timeSec: 2.0,
      gridMode: 'off',
      showProblemBadges: false,
      overlayOnly: true,
      viewLayer: 'surface',
    });
    // Built tile (50,50) + empty tile (50,52): only empty tile draws parcel gridlines + density pip
    expect(mock.arcCalls).toBe(1);
    expect(mock.fillCalls).toBe(4); // 2 drawOverlayTint + 1 empty drawZonePad + 1 pip

    // 3. 2D fallback (overlayOnly: false): blessedTimer=16 & solar_blessing draw 0 persistent yellow/amber overlays, while miracleHighlights fades cleanly
    world.weather.push({
      id: 99,
      type: 'solar_blessing',
      x: 50,
      y: 50,
      vx: 0,
      vy: 0,
      radius: 3,
      duration: 10,
      maxDuration: 18,
    });
    mock.reset();
    renderWorld(mock.ctx, world, cam, 1440, 900, {
      hoverTile: null,
      selectedTile: null,
      previewTiles: [],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'inspect',
      overlay: 'none',
      timeSec: 2.0,
      gridMode: 'off',
      showProblemBadges: false,
      overlayOnly: false,
      viewLayer: 'surface',
    });
    expect(mock.fillStyles).not.toContain('rgba(253, 224, 71, 0.22)');
    expect(mock.fillRectCalls).toBeGreaterThan(0); // 2D fallback still draws units

    // 4. Subway X-ray viewport bounding on 256x256 (must not scan all 82,944 tiles)
    let tileReads = 0;
    const origRows = world.tiles;
    const proxiedRows = origRows.map((row) =>
      new Proxy(row, {
        get(target, prop, receiver) {
          if (typeof prop === 'string' && /^\d+$/.test(prop)) tileReads++;
          return Reflect.get(target, prop, receiver);
        },
      })
    );
    (world as unknown as { tiles: Tile[][] }).tiles = proxiedRows;
    let baseReads = 0;
    let xrayReads = 0;
    try {
      mock.reset();
      renderWorld(mock.ctx, world, cam, 1440, 900, {
        hoverTile: null,
        selectedTile: null,
        previewTiles: [],
        previewCostFaith: 0,
        previewLabel: '',
        activeTool: 'inspect',
        overlay: 'none',
        timeSec: 2.0,
        gridMode: 'off',
        showProblemBadges: false,
        overlayOnly: true,
        viewLayer: 'surface',
      });
      baseReads = tileReads;
      tileReads = 0;
      mock.reset();
      renderWorld(mock.ctx, world, cam, 1440, 900, {
        hoverTile: null,
        selectedTile: null,
        previewTiles: [],
        previewCostFaith: 0,
        previewLabel: '',
        activeTool: 'civ_subway',
        overlay: 'traffic',
        timeSec: 2.0,
        gridMode: 'off',
        showProblemBadges: false,
        overlayOnly: true,
        viewLayer: 'surface',
      });
      xrayReads = tileReads;
    } finally {
      (world as unknown as { tiles: Tile[][] }).tiles = origRows;
    }
    const deltaReads = xrayReads - baseReads;
    expect(deltaReads).toBeGreaterThan(0);
    expect(deltaReads).toBeLessThan(8000);
  });

  it('R5: buildMiracleHighlightInstances fades smoothly with smoothstep and clears to 0 when miracleHighlights empties', () => {
    const world = createIsolatedWorld();
    clearFlat(world, 'grass', 1);
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    const tileMatrices = new Float32Array(MAX_MIRACLE_TILES * 16);
    const tileColors = new Float32Array(MAX_MIRACLE_TILES * 3);
    const tileAlphas = new Float32Array(MAX_MIRACLE_TILES);
    const ringMatrices = new Float32Array(MAX_MIRACLE_RINGS * 16);
    const ringColors = new Float32Array(MAX_MIRACLE_RINGS * 3);
    const ringAlphas = new Float32Array(MAX_MIRACLE_RINGS);

    // Persistent blessedTimer alone must emit 0 highlight instances
    world.tiles[70][70].blessedTimer = 18;
    const emptyRes = buildMiracleHighlightInstances(
      world,
      mesh,
      tileMatrices,
      tileColors,
      tileAlphas,
      ringMatrices,
      ringColors,
      ringAlphas
    );
    expect(emptyRes.tileCount).toBe(0);
    expect(emptyRes.ringCount).toBe(0);

    // Cast bless_fertility (explicit tiles) and decay via stepVisualEffectsRealtime (sim paused)
    world.infiniteMana = true;
    const resBless = world.applyToolToTiles('bless_fertility', [{ x: 70, y: 70 }, { x: 71, y: 70 }]);
    expect(resBless.appliedCount).toBe(2);
    expect(world.miracleHighlights.length).toBe(1);

    const rStart = buildMiracleHighlightInstances(
      world,
      mesh,
      tileMatrices,
      tileColors,
      tileAlphas,
      ringMatrices,
      ringColors,
      ringAlphas
    );
    expect(rStart.tileCount).toBeGreaterThan(0);
    expect(rStart.ringCount).toBe(1);
    const alphaStart = tileAlphas[0];
    const ringStart = ringAlphas[0];
    expect(alphaStart).toBeCloseTo(0.5, 2);
    expect(ringStart).toBeCloseTo(0.78, 2);

    // Step 0.9s while paused -> monotonic fade
    world.stepVisualEffectsRealtime(0.9);
    const rMid = buildMiracleHighlightInstances(
      world,
      mesh,
      tileMatrices,
      tileColors,
      tileAlphas,
      ringMatrices,
      ringColors,
      ringAlphas
    );
    expect(rMid.tileCount).toBe(rStart.tileCount);
    expect(tileAlphas[0]).toBeLessThan(alphaStart);
    expect(tileAlphas[0]).toBeGreaterThan(0.05);
    expect(ringAlphas[0]).toBeLessThan(ringStart);

    // Step another 0.75s -> near zero
    world.stepVisualEffectsRealtime(0.75);
    buildMiracleHighlightInstances(
      world,
      mesh,
      tileMatrices,
      tileColors,
      tileAlphas,
      ringMatrices,
      ringColors,
      ringAlphas
    );
    expect(tileAlphas[0]).toBeLessThan(0.1);

    // Step past maxDuration -> disappears completely even while simSpeed === 0
    world.stepVisualEffectsRealtime(1.0);
    expect(world.miracleHighlights.length).toBe(0);
    const rEnd = buildMiracleHighlightInstances(
      world,
      mesh,
      tileMatrices,
      tileColors,
      tileAlphas,
      ringMatrices,
      ringColors,
      ringAlphas
    );
    expect(rEnd.tileCount).toBe(0);
    expect(rEnd.ringCount).toBe(0);
  });

  it('R4: Renderer3D scaling constants (MAX_LAMP_POOLS, computeShadowHalfExtent, 16x16=256 chunks)', () => {
    expect(MAX_LAMP_POOLS).toBeGreaterThanOrEqual(4096);
    expect(CHUNKS_PER_SIDE).toBe(16);
    expect(computeShadowHalfExtent(163.2)).toBe(180);
    expect(computeShadowHalfExtent(20)).toBe(27);

    const world = createIsolatedWorld();
    const edgeSig = computeChunkSignature(world.tiles, CHUNKS_PER_SIDE - 1, CHUNKS_PER_SIDE - 1);
    expect(Number.isFinite(edgeSig)).toBe(true);

    const sigs = new Array(CHUNKS_PER_SIDE * CHUNKS_PER_SIDE).fill(0);
    for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        sigs[cy * CHUNKS_PER_SIDE + cx] = computeChunkSignature(world.tiles, cx, cy);
      }
    }
    const sync = { lastDirtyVersion: -1, lastFullDirtyVersion: -1, lastDirtyArrLen: 0 };
    world.tiles[MAP_SIZE - 1][MAP_SIZE - 1].structure = 'house';
    world.markTileDirty(MAP_SIZE - 1, MAP_SIZE - 1);
    const res = collectChunksToEnqueueOnDirty(sync, world, sigs);
    expect(res.chunks).toContain(CHUNKS_PER_SIDE * CHUNKS_PER_SIDE - 1);
  });

  it('R6: terrain3d beach-to-seawall wedge fix and cooled scorched blending produce valid geometry without sand pyramids or limestone cliffs', () => {
    const world = createIsolatedWorld();
    clearFlat(world, 'grass', 1);

    // Replicate f4_coast.png & bridges.jpg beach/seawall/water junction in chunk (3, 4) -> tiles [48..63, 64..79]
    for (let y = 63; y <= 65; y++) {
      for (let x = 45; x <= 48; x++) {
        world.tiles[y][x].elevation = 2;
      }
    }
    world.tiles[66][48].terrain = 'sand';
    world.tiles[67][48].terrain = 'sand';
    world.tiles[68][48].terrain = 'sand';
    world.tiles[67][49].structure = 'quay';
    world.tiles[68][49].elevation = 0;
    world.tiles[68][49].terrain = 'water';

    // bridges.jpg flat beach sloping to water next to quay
    world.tiles[67][52].structure = 'quay';
    world.tiles[68][52].elevation = 0;
    world.tiles[68][52].terrain = 'water';
    world.tiles[68][53].terrain = 'sand';
    world.tiles[69][53].elevation = 0;
    world.tiles[69][53].terrain = 'water';

    // Cooled scorched tile
    world.tiles[70][55].terrain = 'scorched';
    world.tiles[70][55].onFire = 0;
    world.markAllRenderDirty();

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const batches: ChunkBatches = {
      solid: new GeoBatch(),
      emissive: new GeoBatch(),
      glass: new GeoBatch(),
      metal: new GeoBatch(),
      ground: new GeoBatch(),
      water: new GeoBatch(),
    };
    const ctx: ChunkBuildContext = {
      state: world,
      tiles: world.tiles,
      mesh,
      x0: 48,
      y0: 64,
      x1: 64,
      y1: 80,
      season: 'Summer',
      batches,
    };
    buildTerrainChunk(ctx);
    assertValidBatch(batches.ground, 'beach-wedge-ground');
    assertValidBatch(batches.solid, 'beach-wedge-solid');

    // Verify elevated vertices on (48,66) (y >= 1.25 * ELEV_UNIT) are not painted bright yellow beach sand
    const gPos = batches.ground.pos;
    const gCol = batches.ground.col;
    let checkedElevated = 0;
    for (let i = 0; i < gPos.length; i += 3) {
      const x = gPos[i], y = gPos[i + 1], z = gPos[i + 2];
      if (x >= 48 && x <= 49 && z >= 66 && z <= 67 && y >= ELEV_UNIT * 1.25) {
        checkedElevated++;
        const r = gCol[i], g = gCol[i + 1], b = gCol[i + 2];
        // Bright beach sand is ~(0.94, 0.86, 0.61) where r > 0.85, r > g, and r - b > 0.25;
        // elevated corner should fade to grass (g > r) or limestone rock (r - b ~ 0.13)
        expect(r > 0.85 && r > g && (r - b) > 0.25, `elevated corner (${x},${y},${z}) should not stay bright sand (${r},${g},${b})`).toBe(false);
      }
      // Verify low beach (53..54, 68..69) does not turn into limestone rock (bright pale grey-beige #e6dcc4 where r>0.85 && g>0.80 && b>0.72)
      if (x >= 53 && x <= 54 && z >= 68 && z <= 69 && y <= ELEV_UNIT * 1.15) {
        const r = gCol[i], g = gCol[i + 1], b = gCol[i + 2];
        const looksLikeLimestone = r > 0.85 && g > 0.80 && b > 0.72;
        expect(looksLikeLimestone, `low beach slope should stay sand, not limestone (${r},${g},${b})`).toBe(false);
      }
    }
    expect(checkedElevated).toBeGreaterThan(0);

    // Verify cooled scorched tile (55,70) has sub-divided grassy/blended surface vertices (not flat unblended block)
    let scorchedVerts = 0;
    for (let i = 0; i < gPos.length; i += 3) {
      if (gPos[i] >= 55 && gPos[i] <= 56 && gPos[i + 2] >= 70 && gPos[i + 2] <= 71) {
        scorchedVerts++;
      }
    }
    expect(scorchedVerts).toBeGreaterThanOrEqual(6);
  });

  it('R2 remediation (a): DynamicLayer3D invalidates TerrainMeshCache on WorldState and state.tiles switch with identical renderDirtyVersion', () => {
    const w1 = createIsolatedWorld();
    clearFlat(w1, 'grass', 1);
    const w3 = createIsolatedWorld();
    clearFlat(w3, 'grass', 3);

    // Force identical renderDirtyVersion on both worlds
    w1.renderDirtyVersion = 42;
    w3.renderDirtyVersion = 42;

    const spawnVillager = (w: WorldState) =>
      w.spawnUnit({
        role: 'villager',
        civId: 1,
        x: 40.5,
        y: 40.5,
        tx: 40.5,
        ty: 40.5,
        state: 'idle',
        homeX: 40,
        homeY: 40,
        carryType: 'none',
        carryAmount: 0,
        hp: 100,
        maxHp: 100,
        attack: 0,
        cooldown: 0,
        era: 3,
        animPhase: 0,
        stateTimer: 0,
      });

    spawnVillager(w1);
    spawnVillager(w3);

    getTerrainMeshCache().invalidate();
    const scene = new THREE.Scene();
    const dyn = new DynamicLayer3D(scene);
    const target = new THREE.Vector3(40.5, 0, 40.5);
    const pedMesh = scene.getObjectByName('dynamic-pedestrian') as THREE.InstancedMesh;
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();

    // 1. Render w1 (elev=1)
    const refMesh = new TerrainMeshCache();
    refMesh.rebuildIfNeeded(w1.tiles, w1.renderDirtyVersion);
    dyn.update(w1, 0.016, 1.0, 0.38, target, 30, 0.0);
    expect(pedMesh.count).toBe(1);
    pedMesh.getMatrixAt(0, mat);
    pos.setFromMatrixPosition(mat);
    expect(pos.y).toBeCloseTo(terrainSurfaceHeightAt(refMesh, w1.tiles, 40.5, 40.5), 3);

    // 2. Switch to w3 (elev=3) with identical renderDirtyVersion=42 without manually invalidating cache
    refMesh.invalidate();
    refMesh.rebuildIfNeeded(w3.tiles, w3.renderDirtyVersion);
    dyn.update(w3, 0.016, 1.016, 0.38, target, 30, 0.0);
    expect(pedMesh.count).toBe(1);
    pedMesh.getMatrixAt(0, mat);
    pos.setFromMatrixPosition(mat);
    expect(pos.y).toBeCloseTo(terrainSurfaceHeightAt(refMesh, w3.tiles, 40.5, 40.5), 3);
    expect(pos.y).toBeGreaterThan(1.0);

    // 3. Replace state.tiles on same WorldState w3 (elev=2) while keeping renderDirtyVersion=42
    const w2 = createIsolatedWorld();
    clearFlat(w2, 'grass', 2);
    w3.tiles = w2.tiles;
    refMesh.invalidate();
    refMesh.rebuildIfNeeded(w3.tiles, w3.renderDirtyVersion);
    dyn.update(w3, 0.016, 1.032, 0.38, target, 30, 0.0);
    expect(pedMesh.count).toBe(1);
    pedMesh.getMatrixAt(0, mat);
    pos.setFromMatrixPosition(mat);
    expect(pos.y).toBeCloseTo(terrainSurfaceHeightAt(refMesh, w3.tiles, 40.5, 40.5), 3);

    dyn.dispose();
  });

  it('R2 remediation (b): aLimb vec3 shader rotation keeps animatedMinY >= 0 across aSwing in [-1, 1] for all animated land archetypes', () => {
    const dynMat = getDynamicVehicleMaterial();
    expect(dynMat.customProgramCacheKey()).toBe('iso-dyn-veh-v3');

    const animatedLandIds = [
      'pedestrian',
      'commuter',
      'worker',
      'scholar',
      'priest',
      'soldier',
      'archer',
      'mage',
      'cavalry',
      'avatar',
      'wildlife',
      'behemoth',
      'dragon',
      'vanguard',
      'marksman',
      'sapper',
      'ranger',
      'raider',
      'paladin',
      'tribesman',
      'hunter',
      'hoplite',
      'bowman',
      'chariot',
      'tribal_rider',
      'shaman',
      'oracle',
      'technomancer',
      'astral_sage',
      'wyrm',
      'sky_drake',
      'star_wyrm',
      'earth_titan',
      'iron_colossus',
      'crystal_titan',
      'ram',
      'interceptor',
      'celestial',
      'starbow',
      'pegasus',
    ] as const;

    const geos = createArchetypeGeometries();
    const swings: number[] = [];
    for (let s = -20; s <= 20; s++) swings.push(s / 20);
    swings.push(-0.02, 0.02, -0.05, 0.05);

    for (const id of animatedLandIds) {
      const g = geos[id];
      const pos = g.getAttribute('position');
      const aLimb = g.getAttribute('aLimb');
      let minAnimatedY = Infinity;

      for (const aSwing of swings) {
        for (let i = 0; i < pos.count; i++) {
          let tx = pos.getX(i);
          let ty = pos.getY(i);
          let tz = pos.getZ(i);
          const lx = aLimb.getX(i);
          const ly = aLimb.getY(i);
          const lz = aLimb.getZ(i);

          if (Math.abs(lx) > 0.001) {
            if (ly < 0.0) {
              const wingSide = tx >= 0.0 ? 1.0 : -1.0;
              const dynLimbAng = aSwing * lx * 0.52 * wingSide;
              const dc = Math.cos(dynLimbAng);
              const ds = Math.sin(dynLimbAng);
              const pivY = -ly;
              const px = tx;
              const py = ty - pivY;
              tx = px * dc - py * ds;
              ty = pivY + px * ds + py * dc;
            } else {
              const dynLimbAng = aSwing * lx * 0.52;
              const dc = Math.cos(dynLimbAng);
              const ds = Math.sin(dynLimbAng);
              const py = ty - ly;
              const pz = tz - lz;
              ty = ly + py * dc - pz * ds + Math.abs(ds) * 0.010;
              tz = lz + py * ds + pz * dc;
            }
          }
          if (ty < minAnimatedY) minAnimatedY = ty;
        }
      }

      expect(minAnimatedY, `${id} animatedMinY >= 0`).toBeGreaterThanOrEqual(-1e-6);
    }

    for (const id of ARCHETYPE_IDS) {
      geos[id].dispose();
    }
  });

  it('R2 remediation (c): mixed street and avenue_4lane adjacent sidewalk runs keep every pedestrian outside kRoad and at surfaceRoadYAt + sidewalkH', () => {
    const world = createIsolatedWorld();
    clearFlat(world, 'grass', 1);

    // Horizontal mixed corridor: 4 street tiles + 4 avenue_4lane tiles
    for (let x = 40; x <= 47; x++) {
      const t = world.tiles[40][x];
      t.structure = 'road';
      t.roadStyle = x < 44 ? 'street' : 'avenue_4lane';
      t.level = 1;
    }
    // Vertical mixed corridor: 4 street tiles + 4 avenue_4lane tiles
    for (let y = 40; y <= 47; y++) {
      const t = world.tiles[y][60];
      t.structure = 'road';
      t.roadStyle = y < 44 ? 'street' : 'avenue_4lane';
      t.level = 1;
    }
    world.markAllRenderDirty();

    const mesh = getTerrainMeshCache();
    mesh.invalidate();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    const scene = new THREE.Scene();
    const dyn = new DynamicLayer3D(scene);
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const sidewalkMeshes = [
      scene.getObjectByName('dynamic-pedestrian') as THREE.InstancedMesh,
      scene.getObjectByName('dynamic-commuter') as THREE.InstancedMesh,
      scene.getObjectByName('dynamic-worker') as THREE.InstancedMesh,
      scene.getObjectByName('dynamic-scholar') as THREE.InstancedMesh,
    ];

    let totalChecked = 0;
    let sawStreet = 0;
    let sawAvenue = 0;
    for (const timeSec of [0.5, 1.75, 3.25, 4.9]) {
      dyn.update(world, 0.016, timeSec, 0.38, new THREE.Vector3(50, 0, 44), 40, 0.0);
      for (const im of sidewalkMeshes) {
        for (let i = 0; i < im.count; i++) {
          im.getMatrixAt(i, mat);
          pos.setFromMatrixPosition(mat);
          const tx = Math.floor(pos.x);
          const ty = Math.floor(pos.z);
          const tile = world.tiles[ty]?.[tx];
          expect(tile?.structure).toBe('road');
          const spec = roadWidthSpec(tile!.roadStyle ?? 'cobble', tile!.level);
          const latDist = Math.max(Math.abs(pos.x - (tx + 0.5)), Math.abs(pos.z - (ty + 0.5)));
          expect(latDist, `walker at (${pos.x.toFixed(3)}, ${pos.z.toFixed(3)}) on ${tile!.roadStyle} must stay outside kRoad=${spec.kRoad}`).toBeGreaterThan(spec.kRoad);
          const expectedY = surfaceRoadYAt(mesh, world.tiles, pos.x, pos.z) + spec.sidewalkH;
          expect(pos.y - expectedY).toBeGreaterThanOrEqual(-1e-5);
          expect(pos.y - expectedY).toBeLessThanOrEqual(0.003);
          totalChecked++;
          if (tile!.roadStyle === 'street') sawStreet++;
          if (tile!.roadStyle === 'avenue_4lane') sawAvenue++;
        }
      }
    }

    expect(totalChecked).toBeGreaterThan(0);
    expect(sawStreet).toBeGreaterThan(0);
    expect(sawAvenue).toBeGreaterThan(0);
    dyn.dispose();
  });
});
