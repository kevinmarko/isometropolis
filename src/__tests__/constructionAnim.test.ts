import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { computeConstructionRate, formatConstructionInspectorSummary } from '../sim/construction.ts';
import { ConstructionAnim3D } from '../render3d/dynamic/constructionAnim.ts';
import { DynamicLayer3D } from '../render3d/dynamic3d.ts';
import type { ArchetypeId, DynamicEmitter } from '../render3d/dynamic/types.ts';
import type { StructureType, ZoneDensity } from '../types.ts';

function setupFlatGrassWorld(seed = 9201): WorldState {
  const w = new WorldState('living_pantheon', seed);
  w.infiniteMana = true;
  const civ = w.getChosenCiv();
  civ.era = 3;
  for (let y = 0; y < w.tiles.length; y++) {
    for (let x = 0; x < w.tiles[y].length; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.zone = 'none';
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.roadConnected = true;
      t.powered = true;
      t.watered = true;
      t.missingUtility = undefined;
      t.onFire = 0;
      t.plagueTimer = 0;
      t.floodTimer = 0;
    }
  }
  return w;
}

function placeUnderConstruction(
  w: WorldState,
  tx: number,
  ty: number,
  structure: StructureType,
  progress: number,
  width = 1,
  height = 1,
  opts: { level?: 1 | 2 | 3 | 4; density?: ZoneDensity; powered?: boolean; missingUtility?: 'power' | 'road' | 'water' } = {}
): void {
  const civ = w.getChosenCiv();
  const level: 1 | 2 | 3 | 4 = opts.level ?? 1;
  const powered = opts.powered ?? true;
  for (let dy = 0; dy < height; dy++) {
    for (let dx = 0; dx < width; dx++) {
      const t = w.tiles[ty + dy][tx + dx];
      t.ownerCivId = civ.id;
      t.structure = structure;
      t.level = level;
      if (opts.density !== undefined) t.zoneDensity = opts.density;
      t.buildProgress = progress;
      t.hp = 100;
      t.maxHp = 100;
      t.powered = powered;
      t.watered = true;
      t.roadConnected = true;
      t.missingUtility = opts.missingUtility;
      if (width > 1 || height > 1) {
        t.multiTileOrigin = { x: tx, y: ty };
        t.multiTileSize = { w: width, h: height };
      } else {
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      }
    }
  }
  w.renderDirtyVersion++;
}

interface SpyEmitter {
  emitter: DynamicEmitter;
  workers: Array<{ x: number; y: number; z: number; tint: number; swing: number }>;
  lights: Array<{ x: number; y: number; z: number; r: number; g: number; b: number; size: number }>;
  reset(): void;
}

function createSpyEmitter(): SpyEmitter {
  const workers: SpyEmitter['workers'] = [];
  const lights: SpyEmitter['lights'] = [];
  const emitter: DynamicEmitter = {
    emitVehicle: (id: ArchetypeId, x, y, z, _dx, _dy, _dz, tintHex, _scale, swing = 0) => {
      if (id === 'worker') {
        workers.push({ x, y, z, tint: tintHex, swing });
      }
    },
    emitWake: () => {},
    emitTrailFromPoints: () => {},
    emitLight: (x, y, z, r, g, b, size) => {
      lights.push({ x, y, z, r, g, b, size });
    },
  };
  return {
    emitter,
    workers,
    lights,
    reset() {
      workers.length = 0;
      lights.length = 0;
    },
  };
}

function collectVisibleMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const visible: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if ((obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) && obj.visible) {
      visible.push(obj);
    }
  });
  return visible;
}

function assertAllMatricesFinite(mesh: THREE.InstancedMesh): void {
  const m = new THREE.Matrix4();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    for (let k = 0; k < 16; k++) {
      expect(Number.isFinite(m.elements[k])).toBe(true);
    }
  }
}

describe('Real-Time 3D Construction Animations (`ConstructionAnim3D`)', () => {
  it('incurs zero cost on the finished showcase city (0 active sites, 0 visible meshes)', () => {
    const showcase = createShowcaseMetropolis();
    const root = new THREE.Group();
    const anim = new ConstructionAnim3D(root);
    const spy = createSpyEmitter();
    try {
      anim.update(showcase, 0.016, 1.0, 0.2, 32, 32, 64, spy.emitter);
      expect(anim.activeSiteCount).toBe(0);
      expect(anim.lastCraneCount).toBe(0);
      expect(anim.lastBurstCount).toBe(0);
      expect(spy.workers.length).toBe(0);
      expect(spy.lights.length).toBe(0);
      expect(collectVisibleMeshes(root)).toHaveLength(0);
    } finally {
      anim.dispose();
    }
  });

  it('animates a small house (progress = 35) with mixer, workers, and dust — but 0 tower cranes and finite matrices', () => {
    const w = setupFlatGrassWorld(9202);
    placeUnderConstruction(w, 24, 24, 'house', 35, 1, 1);

    const root = new THREE.Group();
    const anim = new ConstructionAnim3D(root);
    const spy = createSpyEmitter();
    try {
      anim.update(w, 0.016, 1.2, 0.1, 24, 24, 48, spy.emitter);
      expect(anim.activeSiteCount).toBe(1);
      expect(anim.lastCraneCount).toBe(0);
      expect(anim.lastMixerCount).toBe(1);
      expect(anim.lastDustCount).toBeGreaterThan(0);
      expect(spy.workers.length).toBeGreaterThanOrEqual(1);

      const craneMesh = root.getObjectByName('dyn-crane-jibs') as THREE.InstancedMesh;
      const mixerMesh = root.getObjectByName('dyn-concrete-mixers') as THREE.InstancedMesh;
      const dustMesh = root.getObjectByName('dyn-construction-dust') as THREE.Mesh;
      expect(craneMesh.visible).toBe(false);
      expect(craneMesh.count).toBe(0);
      expect(mixerMesh.visible).toBe(true);
      expect(mixerMesh.count).toBe(1);
      expect(dustMesh.visible).toBe(true);
      assertAllMatricesFinite(mixerMesh);
    } finally {
      anim.dispose();
    }
  });

  it('transitions a medium hospital from excavation (excavator active) to framing/cladding (1 compact crane + trolley + cable + payload + sparks + workers)', () => {
    const w = setupFlatGrassWorld(9203);
    placeUnderConstruction(w, 20, 20, 'hospital', 10, 2, 2);

    const root = new THREE.Group();
    const anim = new ConstructionAnim3D(root);
    const spy = createSpyEmitter();
    try {
      // Excavation stage (progress = 10): excavator digs, no tower crane yet
      anim.update(w, 0.016, 0.8, 0.1, 21, 21, 48, spy.emitter);
      expect(anim.activeSiteCount).toBe(1);
      expect(anim.lastExcavatorCount).toBe(1);
      expect(anim.lastCraneCount).toBe(0);
      const excMesh = root.getObjectByName('dyn-excavators') as THREE.InstancedMesh;
      expect(excMesh.visible).toBe(true);
      assertAllMatricesFinite(excMesh);

      // Advance to framing/cladding (progress = 55): 1 compact crane + trolley + cable + payload + sparks + workers
      spy.reset();
      placeUnderConstruction(w, 20, 20, 'hospital', 55, 2, 2);
      anim.update(w, 0.016, 1.5, 0.1, 21, 21, 48, spy.emitter);
      expect(anim.lastExcavatorCount).toBe(0);
      expect(anim.lastCraneCount).toBe(1);
      expect(anim.lastSparkCount).toBeGreaterThan(0);
      expect(spy.workers.length).toBeGreaterThanOrEqual(2);

      for (const name of ['dyn-crane-jibs', 'dyn-crane-trolleys', 'dyn-crane-cables', 'dyn-crane-payloads']) {
        const mesh = root.getObjectByName(name) as THREE.InstancedMesh;
        expect(mesh.visible).toBe(true);
        expect(mesh.count).toBe(1);
        assertAllMatricesFinite(mesh);
      }
      const sparkMesh = root.getObjectByName('dyn-construction-sparks') as THREE.Mesh;
      expect(sparkMesh.visible).toBe(true);
    } finally {
      anim.dispose();
    }
  });

  it('renders skyscraper (1 crane + exterior hoist + sparks + workers) and 3x3 mega project (2 staggered cranes + hoist + sparks)', () => {
    const w = setupFlatGrassWorld(9204);
    placeUnderConstruction(w, 16, 16, 'office_tower', 55, 2, 2, { level: 3, density: 3 });

    const root = new THREE.Group();
    const anim = new ConstructionAnim3D(root);
    const spy = createSpyEmitter();
    try {
      anim.update(w, 0.016, 2.0, 0.2, 20, 20, 64, spy.emitter);
      expect(anim.activeSiteCount).toBe(1);
      expect(anim.lastCraneCount).toBe(1);
      expect(anim.lastHoistCount).toBe(1);
      expect(anim.lastSparkCount).toBeGreaterThan(0);
      expect(spy.workers.length).toBeGreaterThanOrEqual(2);

      // Now add a 3x3 Mega project (`neon_casino` 3x3 at progress = 55) -> adds 2 staggered cranes + 1 hoist!
      spy.reset();
      placeUnderConstruction(w, 24, 16, 'neon_casino', 55, 3, 3, { level: 2 });
      anim.update(w, 0.016, 2.5, 0.2, 22, 18, 64, spy.emitter);
      expect(anim.activeSiteCount).toBe(2);
      expect(anim.lastCraneCount).toBe(3); // 1 from 2x2 skyscraper + 2 staggered from 3x3 mega project
      expect(anim.lastHoistCount).toBe(2);
      expect(anim.lastSparkCount).toBeGreaterThan(0);

      // Verify the mega project's twin luffing cranes have staggered heights (different Y so booms never collide)
      expect(anim.lastLuffingCraneCount).toBe(3);
      expect(anim.lastGlassPayloadCount).toBe(3); // all 3 are in cladding stage (progress = 55)
      const luffMesh = root.getObjectByName('dyn-luffing-turrets') as THREE.InstancedMesh;
      const boomMesh = root.getObjectByName('dyn-luffing-booms') as THREE.InstancedMesh;
      const glassPanelMesh = root.getObjectByName('dyn-crane-glass-panels') as THREE.InstancedMesh;
      expect(luffMesh.visible).toBe(true);
      expect(boomMesh.visible).toBe(true);
      expect(glassPanelMesh.visible).toBe(true);
      const mA = new THREE.Matrix4();
      const mB = new THREE.Matrix4();
      luffMesh.getMatrixAt(1, mA);
      luffMesh.getMatrixAt(2, mB);
      const yA = new THREE.Vector3().setFromMatrixPosition(mA).y;
      const yB = new THREE.Vector3().setFromMatrixPosition(mB).y;
      expect(Math.abs(yB - yA)).toBeGreaterThan(0.1);
      assertAllMatricesFinite(luffMesh);
      assertAllMatricesFinite(boomMesh);
      assertAllMatricesFinite(glassPanelMesh);
    } finally {
      anim.dispose();
    }
  });

  it('progresses luffing crane yaw & boom pitch, hoist cage height, and mixer drum swing continuously over time (t = 0 vs t = 3.5)', () => {
    const w = setupFlatGrassWorld(9205);
    placeUnderConstruction(w, 18, 18, 'office_tower', 55, 2, 2, { level: 3, density: 3 });
    placeUnderConstruction(w, 22, 18, 'house', 35, 1, 1);

    const root = new THREE.Group();
    const anim = new ConstructionAnim3D(root);
    try {
      anim.update(w, 0.016, 0.0, 0.1, 20, 20, 64);

      const boomMesh = root.getObjectByName('dyn-luffing-booms') as THREE.InstancedMesh;
      const hoistMesh = root.getObjectByName('dyn-hoist-cages') as THREE.InstancedMesh;
      const mixerMesh = root.getObjectByName('dyn-concrete-mixers') as THREE.InstancedMesh;
      const mixerSwingAttr = mixerMesh.geometry.getAttribute('aSwing') as THREE.InstancedBufferAttribute;

      const mBoom0 = new THREE.Matrix4();
      const mHoist0 = new THREE.Matrix4();
      boomMesh.getMatrixAt(0, mBoom0);
      hoistMesh.getMatrixAt(0, mHoist0);
      const swing0 = mixerSwingAttr.getX(0);

      anim.update(w, 0.016, 3.5, 0.1, 20, 20, 64);

      const mBoom1 = new THREE.Matrix4();
      const mHoist1 = new THREE.Matrix4();
      boomMesh.getMatrixAt(0, mBoom1);
      hoistMesh.getMatrixAt(0, mHoist1);
      const swing1 = mixerSwingAttr.getX(0);

      // Luffing crane boom forward vector both slews and pitches smoothly
      const fwd0 = new THREE.Vector3().setFromMatrixColumn(mBoom0, 2).normalize();
      const fwd1 = new THREE.Vector3().setFromMatrixColumn(mBoom1, 2).normalize();
      expect(fwd0.distanceTo(fwd1)).toBeGreaterThan(0.02);
      expect(Math.abs(fwd1.y - fwd0.y)).toBeGreaterThan(0.02);

      // Hoist cage climbs or descends vertically
      const hY0 = new THREE.Vector3().setFromMatrixPosition(mHoist0).y;
      const hY1 = new THREE.Vector3().setFromMatrixPosition(mHoist1).y;
      expect(Math.abs(hY1 - hY0)).toBeGreaterThan(0.01);

      // Mixer drum spins continuously
      expect(Math.abs(swing1 - swing0)).toBeGreaterThan(5.0);
    } finally {
      anim.dispose();
    }
  });

  it('emits 0 instances and hides every mesh when cullR = 0', () => {
    const w = setupFlatGrassWorld(9206);
    placeUnderConstruction(w, 20, 20, 'office_tower', 55, 2, 2, { level: 3 });

    const root = new THREE.Group();
    const anim = new ConstructionAnim3D(root);
    const spy = createSpyEmitter();
    try {
      anim.update(w, 0.016, 1.0, 0.5, 20, 20, 0, spy.emitter);
      expect(anim.lastCraneCount).toBe(0);
      expect(anim.lastHoistCount).toBe(0);
      expect(spy.workers.length).toBe(0);
      expect(spy.lights.length).toBe(0);
      expect(collectVisibleMeshes(root)).toHaveLength(0);
    } finally {
      anim.dispose();
    }
  });

  it('respects dark/unpowered lots strictly (aInstLit === 0 and 0 emitLight beacons)', () => {
    const w = setupFlatGrassWorld(9207);
    placeUnderConstruction(w, 20, 20, 'office_tower', 55, 2, 2, {
      level: 3,
      powered: false,
      missingUtility: 'power',
    });

    const root = new THREE.Group();
    const anim = new ConstructionAnim3D(root);
    const spy = createSpyEmitter();
    try {
      // Sample several timestamps across the beacon blink & weld cycle at full night
      for (const t of [0.2, 0.9, 1.7, 2.4]) {
        spy.reset();
        anim.update(w, 0.016, t, 1.0, 21, 21, 64, spy.emitter);
        expect(spy.lights.length).toBe(0);

        const turretMesh = root.getObjectByName('dyn-luffing-turrets') as THREE.InstancedMesh;
        const boomMesh = root.getObjectByName('dyn-luffing-booms') as THREE.InstancedMesh;
        const hoistMesh = root.getObjectByName('dyn-hoist-cages') as THREE.InstancedMesh;
        const turretLit = turretMesh.geometry.getAttribute('aInstLit') as THREE.InstancedBufferAttribute;
        const boomLit = boomMesh.geometry.getAttribute('aInstLit') as THREE.InstancedBufferAttribute;
        const hoistLit = hoistMesh.geometry.getAttribute('aInstLit') as THREE.InstancedBufferAttribute;
        expect(turretLit.getX(0)).toBe(0);
        expect(boomLit.getX(0)).toBe(0);
        expect(hoistLit.getX(0)).toBe(0);
      }

      // Powering the site restores `aInstLit === 1` and allows night beacons to blink
      placeUnderConstruction(w, 20, 20, 'office_tower', 55, 2, 2, { level: 3, powered: true });
      let sawLight = false;
      for (const t of [3.0, 3.5, 4.0, 4.5]) {
        spy.reset();
        anim.update(w, 0.016, t, 1.0, 21, 21, 64, spy.emitter);
        if (spy.lights.length > 0) sawLight = true;
        const turretMesh = root.getObjectByName('dyn-luffing-turrets') as THREE.InstancedMesh;
        const boomMesh = root.getObjectByName('dyn-luffing-booms') as THREE.InstancedMesh;
        const turretLit = turretMesh.geometry.getAttribute('aInstLit') as THREE.InstancedBufferAttribute;
        const boomLit = boomMesh.geometry.getAttribute('aInstLit') as THREE.InstancedBufferAttribute;
        expect(turretLit.getX(0)).toBe(1);
        expect(boomLit.getX(0)).toBe(1);
      }
      expect(sawLight).toBe(true);
    } finally {
      anim.dispose();
    }
  });

  it('spawns a 1.5s completion unveil burst when buildProgress transitions 85 -> 100 and clears cleanly after > 1.6s', () => {
    const w = setupFlatGrassWorld(9208);
    placeUnderConstruction(w, 22, 22, 'office_tower', 85, 2, 2, { level: 2 });

    const root = new THREE.Group();
    const anim = new ConstructionAnim3D(root);
    try {
      anim.update(w, 0.016, 1.0, 0.1, 23, 23, 64);
      expect(anim.activeSiteCount).toBe(1);
      expect(anim.lastBurstCount).toBe(0);

      // Complete the building (`85 -> 100`)
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          w.tiles[22 + dy][22 + dx].buildProgress = 100;
        }
      }
      w.renderDirtyVersion++;

      // Next frame spawns the completion unveil burst (dust ring + celebratory golden glints)
      anim.update(w, 0.016, 1.1, 0.1, 23, 23, 64);
      expect(anim.activeSiteCount).toBe(0);
      expect(anim.lastCraneCount).toBe(0);
      expect(anim.lastBurstCount).toBe(1);
      expect(anim.lastDustCount).toBeGreaterThan(0);
      expect(anim.lastSparkCount).toBeGreaterThan(0);

      // Mid-burst (0.6s later) still active
      anim.update(w, 0.6, 1.7, 0.1, 23, 23, 64);
      expect(anim.lastBurstCount).toBe(1);

      // After > 1.6s total elapsed, burst settles and clears cleanly to 0 visible meshes
      anim.update(w, 1.1, 2.8, 0.1, 23, 23, 64);
      expect(anim.lastBurstCount).toBe(0);
      expect(collectVisibleMeshes(root)).toHaveLength(0);
    } finally {
      anim.dispose();
    }
  });

  it('disposes cleanly, turns subsequent update() into a safe no-op, and integrates with DynamicLayer3D & Tile Inspector summary', () => {
    const w = setupFlatGrassWorld(9209);
    placeUnderConstruction(w, 20, 20, 'office_tower', 42, 2, 2, { level: 2 });

    // Verify Tile Inspector construction summary formatting
    const tile = w.tiles[20][20];
    const rate = computeConstructionRate(w, w.getChosenCiv(), tile);
    const summary = formatConstructionInspectorSummary(tile, rate);
    expect(summary).toContain('42%');
    expect(summary).toContain('Core & Steel Superstructure');

    // Verify ConstructionAnim3D dispose + safe no-op update
    const root = new THREE.Group();
    const anim = new ConstructionAnim3D(root);
    anim.update(w, 0.016, 1.0, 0.1, 21, 21, 64);
    expect(anim.lastCraneCount).toBe(1);
    anim.dispose();
    expect(root.children.length).toBe(0);
    expect(() => anim.update(w, 0.016, 2.0, 0.1, 21, 21, 64)).not.toThrow();

    // Verify DynamicLayer3D hookup & disposal
    const scene = new THREE.Scene();
    const dyn = new DynamicLayer3D(scene);
    try {
      dyn.update(w, 0.016, 1.0, 0.5, new THREE.Vector3(21, 0, 21), 64);
      expect(dyn.constructionAnim.activeSiteCount).toBe(1);
      expect(dyn.constructionAnim.lastCraneCount).toBe(1);
    } finally {
      dyn.dispose();
    }
  });
});
