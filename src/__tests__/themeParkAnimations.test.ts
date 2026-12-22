import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  compileCustomCoasterSpec,
  computeCoasterTelemetry,
  ferrisGondolaLocalPos,
  getFerrisWheelSpec,
  getNynyCoasterSpec,
  getRollerCoasterSpec,
  getWaterParkSpec,
  isRideOperating,
  resolveRideLotFrame,
} from '../render3d/buildings/ridePaths.ts';
import { createPresetGrid, encodeMiniParkGrid } from '../sim/themeParkMinigame.ts';
import { ThemeParkRides3D } from '../render3d/dynamic/themeParkRides.ts';
import { PedestrianManager } from '../render3d/dynamic/pedestrians.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { hash01 } from '../render3d/coords3d.ts';

function setupFlatGrassWorld(seed = 8101): WorldState {
  const w = new WorldState('living_pantheon', seed);
  w.infiniteMana = true;
  const civ = w.getChosenCiv();
  civ.era = 3;
  for (let y = 12; y < 56; y++) {
    for (let x = 12; x < 56; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.roadConnected = true;
      t.powered = true;
      t.watered = true;
      t.missingUtility = undefined;
    }
  }
  return w;
}

describe('Theme Park 3D Ride Animations & Live Guests', () => {
  it('computes continuous coaster physics, inverted 360-degree vertical loop framing, and NYNY shuttle motion', () => {
    const spec = getRollerCoasterSpec(1.0);
    expect(spec.pts.length).toBeGreaterThanOrEqual(70);
    expect(spec.totalLength).toBeGreaterThan(8);

    // Sample loop points: top of 360° vertical loop must invert Bishop `up` downward (`up.y < -0.8`)!
    const loopSamples = spec.samples.filter((s) => s.isLoop);
    expect(loopSamples.length).toBe(20);
    let minUpY = Infinity;
    for (const s of loopSamples) {
      if (s.up[1] < minUpY) minUpY = s.up[1];
    }
    expect(minUpY).toBeLessThan(-0.85);

    // Station dwell holds at station, while drop & loop move rapidly with high excitement
    const dwell = spec.sampleAtTime(0.3, 1.0);
    expect(dwell.dwelling).toBe(true);
    expect(dwell.excitement).toBe(0);

    // Track advances continuously between distinct running timestamps
    const a = spec.sampleAtTime(6.0, 1.0);
    const b = spec.sampleAtTime(9.5, 1.0);
    expect(a.s).not.toBeCloseTo(b.s, 2);

    // NYNY Big Apple shuttle advances back-and-forth safely inside track endpoints
    const ny = getNynyCoasterSpec();
    const p1 = ny.sampleShuttle(2.2);
    const p2 = ny.sampleShuttle(5.5);
    expect(p1.s).toBeGreaterThanOrEqual(0);
    expect(p2.s).toBeLessThanOrEqual(ny.totalLength);
    expect(Math.hypot(p1.pos[0] - p2.pos[0], p1.pos[1] - p2.pos[1], p1.pos[2] - p2.pos[2])).toBeGreaterThan(0.2);
  });

  it('animates Ferris Wheel, Roller Coaster, Carousel & Riders dynamically, freezes unpowered rides, and keeps gondolas upright across all rotations', () => {
    const w = setupFlatGrassWorld(8102);

    // Place 4x4 coaster, 3x3 ferris wheel, 3x3 carousel plaza, and 3x3 NYNY casino with road frontage
    for (let x = 14; x < 42; x++) {
      const r = w.tiles[25][x];
      r.structure = 'road';
      r.roadStyle = 'avenue_4lane';
      r.roadConnected = true;
    }
    expect(w.applyToolToTiles('civ_roller_coaster', [{ x: 16, y: 21 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_ferris_wheel', [{ x: 22, y: 22 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_theme_plaza', [{ x: 27, y: 22 }]).appliedCount).toBe(1);
    w.setCasinoTheme('nyny');
    expect(w.applyToolToTiles('civ_neon_casino', [{ x: 32, y: 22 }]).appliedCount).toBe(1);

    // Ensure every footprint tile stays powered & finished
    for (let y = 20; y < 26; y++) {
      for (let x = 15; x < 36; x++) {
        const t = w.tiles[y][x];
        if (t.structure !== 'none') {
          t.buildProgress = 100;
          t.powered = true;
          t.roadConnected = true;
          t.missingUtility = undefined;
        }
      }
    }

    const root = new THREE.Group();
    const rides3d = new ThemeParkRides3D(root);
    try {
      rides3d.update(w, 1.0, 0.1, 24, 22, 64);
      expect(rides3d.rideCount).toBe(4);
      expect(rides3d.lastRideCount).toBe(4);
      expect(rides3d.lastGondolaCount).toBe(16);
      // 2 * 4 Cyclone cars + 2 NYNY yellow cab cars = 10 cars
      expect(rides3d.lastCoasterCarCount).toBe(10);
      expect(rides3d.lastRiderCount).toBeGreaterThan(10);

      // Compare Ferris gondola & coaster car world matrices at t=1.0 vs t=4.5 -> must move!
      const gondolaMesh = root.getObjectByName('dyn-ferris-gondolas') as THREE.InstancedMesh;
      const coasterMesh = root.getObjectByName('dyn-coaster-cars') as THREE.InstancedMesh;
      const litAttr = gondolaMesh.geometry.getAttribute('aInstLit') as THREE.InstancedBufferAttribute;
      expect(litAttr.getX(0)).toBe(1);

      const mG1 = new THREE.Matrix4();
      const mC1 = new THREE.Matrix4();
      gondolaMesh.getMatrixAt(0, mG1);
      coasterMesh.getMatrixAt(0, mC1);

      // Gondola up-axis stays nearly vertical (gravity-stabilized, dot world +Y > 0.98)
      const upVec = new THREE.Vector3();
      upVec.setFromMatrixColumn(mG1, 1).normalize();
      expect(upVec.y).toBeGreaterThan(0.98);

      rides3d.update(w, 4.5, 0.8, 24, 22, 64);
      const mG2 = new THREE.Matrix4();
      const mC2 = new THREE.Matrix4();
      gondolaMesh.getMatrixAt(0, mG2);
      coasterMesh.getMatrixAt(0, mC2);

      const posG1 = new THREE.Vector3().setFromMatrixPosition(mG1);
      const posG2 = new THREE.Vector3().setFromMatrixPosition(mG2);
      expect(posG1.distanceTo(posG2)).toBeGreaterThan(0.05);

      const posC1 = new THREE.Vector3().setFromMatrixPosition(mC1);
      const posC2 = new THREE.Vector3().setFromMatrixPosition(mC2);
      expect(posC1.distanceTo(posC2)).toBeGreaterThan(0.1);

      // Unpowering the Ferris wheel zeroes its lighting flag (`aInstLit === 0`), stops motion & empties riders
      w.tiles[22][22].powered = false;
      w.tiles[22][22].missingUtility = 'power';
      expect(isRideOperating(w.tiles[22][22])).toBe(false);
      w.renderDirtyVersion++;
      rides3d.update(w, 10.0, 1.0, 24, 22, 64);
      const mGDark1 = new THREE.Matrix4();
      gondolaMesh.getMatrixAt(0, mGDark1);
      expect(litAttr.getX(0)).toBe(0);

      rides3d.update(w, 15.0, 1.0, 24, 22, 64);
      const mGDark2 = new THREE.Matrix4();
      gondolaMesh.getMatrixAt(0, mGDark2);
      const pDark1 = new THREE.Vector3().setFromMatrixPosition(mGDark1);
      const pDark2 = new THREE.Vector3().setFromMatrixPosition(mGDark2);
      expect(pDark1.distanceTo(pDark2)).toBeLessThan(1e-6);

      // Check rot=0..3 Ferris local gondola math stays consistent inside lot footprint
      const spec = getFerrisWheelSpec(1);
      for (const rot of [0, 1, 2, 3] as const) {
        w.tiles[22][22].buildingRot = rot;
        const fr = resolveRideLotFrame(w.tiles, w.tiles[22][22], 22, 22);
        const lp = ferrisGondolaLocalPos(spec, 0.7, 3);
        const wx = fr.cx + lp[0] * fr.Ux + lp[2] * fr.Vx;
        const wz = fr.cz + lp[0] * fr.Uz + lp[2] * fr.Vz;
        expect(wx).toBeGreaterThan(22);
        expect(wx).toBeLessThan(25);
        expect(wz).toBeGreaterThan(22);
        expect(wz).toBeLessThan(25);
      }
    } finally {
      rides3d.dispose();
    }
  });

  it('populates PedestrianManager queues & strolling guests on roller coaster & ferris wheel lots without error', () => {
    const w = setupFlatGrassWorld(8103);
    expect(w.applyToolToTiles('civ_roller_coaster', [{ x: 16, y: 18 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_ferris_wheel', [{ x: 22, y: 18 }]).appliedCount).toBe(1);
    for (let y = 18; y < 23; y++) {
      for (let x = 16; x < 26; x++) {
        const t = w.tiles[y][x];
        if (t.structure !== 'none') {
          t.buildProgress = 100;
          t.powered = true;
          t.roadConnected = true;
          t.missingUtility = undefined;
        }
      }
    }

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, 1, [], false, 1, 0);
    const ped = new PedestrianManager();
    let pedCount = 0;
    const emitter = {
      emitVehicle: (id: string) => {
        if (id === 'pedestrian' || id === 'commuter') pedCount++;
      },
      emitWake: () => {},
      emitTrailFromPoints: () => {},
      emitLight: () => {},
    };
    ped.update(w, mesh, 0.016, 2.0, 0.1, 20, 20, 64, emitter as never, false, 0);
    expect(pedCount).toBeGreaterThanOrEqual(8);
    expect(hash01(1, 2, 3)).toBeGreaterThanOrEqual(0);
  });

  it('animates Water Park inner tubes, riders & tipping bucket and compiles all custom coaster archetypes safely within lot bounds', () => {
    const w = setupFlatGrassWorld(8104);
    expect(w.applyToolToTiles('civ_water_park', [{ x: 18, y: 18 }]).appliedCount).toBe(1);
    for (let y = 18; y < 22; y++) {
      for (let x = 18; x < 22; x++) {
        const t = w.tiles[y][x];
        t.buildProgress = 100;
        t.powered = true;
        t.roadConnected = true;
        t.missingUtility = undefined;
      }
    }

    const wpSpec = getWaterParkSpec(1);
    expect(wpSpec.slides.length).toBe(4);
    expect(wpSpec.sampleBucketTip(7.2).splashing).toBe(true);
    expect(wpSpec.sampleBucketTip(1.0).splashing).toBe(false);

    const root = new THREE.Group();
    const rides3d = new ThemeParkRides3D(root);
    try {
      rides3d.update(w, 1.0, 0.1, 20, 20, 64);
      expect(rides3d.rideCount).toBe(1);
      expect(rides3d.lastTubeCount).toBeGreaterThanOrEqual(11);
      expect(rides3d.lastRiderCount).toBeGreaterThanOrEqual(8);

      const tubeMesh = root.getObjectByName('dyn-water-tubes') as THREE.InstancedMesh;
      const m1 = new THREE.Matrix4();
      tubeMesh.getMatrixAt(0, m1);
      rides3d.update(w, 4.0, 0.25, 20, 20, 64);
      const m2 = new THREE.Matrix4();
      tubeMesh.getMatrixAt(0, m2);
      const p1 = new THREE.Vector3().setFromMatrixPosition(m1);
      const p2 = new THREE.Vector3().setFromMatrixPosition(m2);
      expect(p1.distanceTo(p2)).toBeGreaterThan(0.1);
      rides3d.update(w, 5.0, 0.85, 20, 20, 64);
      expect(rides3d.lastTubeCount).toBe(0);
    } finally {
      rides3d.dispose();
    }

    // Verify all custom coaster specs stay strictly inside [-1.67, 1.67] & compile telemetry cleanly
    const proCode = encodeMiniParkGrid(createPresetGrid('pro_loop'));
    const twinSpec = compileCustomCoasterSpec({ archetype: 'steel_looper', preset: 'twin_loop_hyper', heightScale: 1.2 }, 1.0);
    expect(twinSpec.inversions).toBe(2);
    expect(computeCoasterTelemetry(twinSpec).excitement).toBeGreaterThanOrEqual(7.5);

    const launchSpec = compileCustomCoasterSpec({ archetype: 'lsm_launch', preset: 'strata_tophat', heightScale: 1.15 }, 1.0);
    expect(launchSpec.isLaunchPt.some(Boolean)).toBe(true);
    expect(launchSpec.peakY).toBeGreaterThan(1.9);

    const diveSpec = compileCustomCoasterSpec({ archetype: 'dive_drop', preset: 'valravn_dive', heightScale: 1.0 }, 1.0);
    expect(diveSpec.isHoldPt.some(Boolean)).toBe(true);

    const miniSpec = compileCustomCoasterSpec({ archetype: 'steel_looper', preset: 'mini_park_custom', gridCode: proCode, heightScale: 1.0 }, 1.0);
    expect(miniSpec.inversions).toBeGreaterThanOrEqual(1);
    for (const spec of [twinSpec, launchSpec, diveSpec, miniSpec]) {
      for (const p of spec.pts) {
        expect(Math.abs(p[0])).toBeLessThanOrEqual(1.67);
        expect(Math.abs(p[2])).toBeLessThanOrEqual(1.67);
        expect(p[1]).toBeGreaterThanOrEqual(0.21);
      }
    }
  });
});
