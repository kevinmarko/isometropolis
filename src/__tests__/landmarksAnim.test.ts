import * as THREE from 'three';
import { afterAll, describe, expect, it } from 'vitest';
import { preloadAllCatalogPacks } from '../render3d/buildings/catalogLoader.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { WorldState } from '../sim/engine.ts';
import type { StructureType, Tile } from '../types.ts';
import { hash01, tileBaseY } from '../render3d/coords3d.ts';
import { setCivicVariantOverride } from '../render3d/buildings/civicKit.ts';
import { drawAt } from './helpers/catalogDraw.ts';
import { resolveRideLotFrame } from '../render3d/buildings/ridePaths.ts';
import { describeCivicWaterfrontBuilding } from '../render3d/buildings/registry.ts';
import {
  LANDMARKS_ANIM_CFG,
  LandmarksAnim3D,
  SPACEPORT_CYCLE_SEC,
  resolveHospitalRoofAnchor,
  spaceportLaunchPhase,
} from '../render3d/dynamic/landmarksAnim.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import { OX, OY, build, countDegenerate, findCoplanarOverlaps, maxEmis, resetPatch } from './helpers/render3dProbe.ts';

function setupFlatGrassWorld(seed = 9201, era: 1 | 2 | 3 = 3): WorldState {
  const w = new WorldState('living_pantheon', seed);
  w.infiniteMana = true;
  w.districts = [];
  const civ = w.getChosenCiv();
  civ.era = era;
  for (let y = 0; y < w.tiles.length; y++) {
    for (let x = 0; x < w.tiles[y].length; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.zone = 'none';
      t.districtId = undefined;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.roadConnected = true;
      t.powered = true;
      t.watered = true;
      t.missingUtility = undefined;
      t.onFire = 0;
      t.hp = 100;
      t.maxHp = 100;
    }
  }
  return w;
}

function placeStructure(
  w: WorldState,
  x: number,
  y: number,
  wDim: number,
  hDim: number,
  st: StructureType,
  opts: { powered?: boolean; era?: 1 | 2 | 3; level?: 1 | 2 | 3 | 4; variant?: number; rot?: 0 | 1 | 2 | 3 } = {}
): Tile {
  const civ = w.getChosenCiv();
  const powered = opts.powered ?? true;
  for (let dy = 0; dy < hDim; dy++) {
    for (let dx = 0; dx < wDim; dx++) {
      const t = w.tiles[y + dy][x + dx];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = st;
      t.structureEra = opts.era ?? 3;
      t.buildProgress = 100;
      t.level = opts.level ?? 1;
      t.variant = opts.variant ?? 0;
      t.buildingRot = opts.rot;
      t.powered = powered;
      t.watered = true;
      t.roadConnected = true;
      t.missingUtility = powered ? undefined : 'power';
      t.hp = 100;
      t.maxHp = 100;
      t.onFire = 0;
      t.multiTileOrigin = wDim > 1 || hDim > 1 ? { x, y } : null;
      t.multiTileSize = wDim > 1 || hDim > 1 ? { w: wDim, h: hDim } : null;
    }
  }
  // A real placement marks the tiles dirty ('full'), which bumps both versions; the rescan gate keys on the latter
  w.renderDirtyVersion++;
  w.structureDirtyVersion++;
  return w.tiles[y][x];
}

interface LightRecord {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  size: number;
}

function createSpyEmitter(): { emitter: DynamicEmitter; lights: LightRecord[]; clear: () => void } {
  const lights: LightRecord[] = [];
  const emitter: DynamicEmitter = {
    emitVehicle: () => {},
    emitWake: () => {},
    emitTrailFromPoints: () => {},
    emitLight: (x, y, z, r, g, b, size) => {
      lights.push({ x, y, z, r, g, b, size });
    },
  };
  return {
    emitter,
    lights,
    clear: () => {
      lights.length = 0;
    },
  };
}

function worldToLotLocal(
  fr: ReturnType<typeof resolveRideLotFrame>,
  wx: number,
  wy: number,
  wz: number
): [number, number, number] {
  const dx = wx - fr.cx;
  const dz = wz - fr.cz;
  const u = dx * fr.Ux + dz * fr.Uz;
  const v = dx * fr.Vx + dz * fr.Vz;
  return [u, wy - fr.y0, v];
}

describe('LandmarksAnim3D — Spaceport, Living Zoo, Water Park FX, Radars & Windsocks', () => {
  afterAll(() => setCivicVariantOverride(null));

  it('computes the full 42-second deterministic spaceportLaunchPhase cycle accurately', () => {
    expect(SPACEPORT_CYCLE_SEC).toBe(42);

    // 1. Standby (0..20 s)
    const st0 = spaceportLaunchPhase(5.0, 0);
    expect(st0.phase).toBe('standby');
    expect(st0.rocketYOffset).toBe(0);
    expect(st0.rocketScale).toBe(1);
    expect(st0.armRetract).toBe(0);
    expect(st0.flameIntensity).toBe(0);
    expect(st0.cryoVapor).toBe(true);
    expect(st0.strobes).toBe(false);
    expect(st0.boosterSeparated).toBe(false);

    // 2. Countdown & 75° umbilical retract (20..24 s)
    const cdStart = spaceportLaunchPhase(20.5, 0);
    const cdMid = spaceportLaunchPhase(22.0, 0);
    const cdEnd = spaceportLaunchPhase(23.9, 0);
    expect(cdMid.phase).toBe('countdown');
    expect(cdMid.strobes).toBe(true);
    expect(cdMid.flameIntensity).toBe(0);
    expect(cdStart.armRetract).toBeGreaterThan(0);
    expect(cdMid.armRetract).toBeGreaterThan(cdStart.armRetract);
    expect(cdEnd.armRetract).toBeGreaterThan(0.95);

    // 3. Main Engine Ignition (24..27 s)
    const ign = spaceportLaunchPhase(25.8, 0);
    expect(ign.phase).toBe('ignition');
    expect(ign.rocketYOffset).toBe(0);
    expect(ign.armRetract).toBe(1);
    expect(ign.flameIntensity).toBeGreaterThan(0.7);
    expect(ign.trenchSmoke).toBeGreaterThan(0.5);
    expect(ign.tremble).toBeGreaterThan(0);

    // 4. Liftoff & Orbital Ascent (27..38 s)
    const ascEarly = spaceportLaunchPhase(29.0, 0); // tLift = 2.0
    expect(ascEarly.phase).toBe('ascent');
    expect(ascEarly.rocketYOffset).toBeCloseTo(0.14 * Math.pow(2.0, 2.25), 5);
    expect(ascEarly.pitchRad).toBe(0); // yOffset < 2.5
    expect(ascEarly.boosterSeparated).toBe(false);

    const ascMid = spaceportLaunchPhase(32.0, 0); // tLift = 5.0
    expect(ascMid.rocketYOffset).toBeGreaterThan(2.5);
    expect(ascMid.pitchRad).toBeGreaterThan(0);
    expect(ascMid.boosterSeparated).toBe(false);

    const ascSep = spaceportLaunchPhase(33.0, 0); // tLift = 6.0 -> past 5.5s SRB separation!
    expect(ascSep.boosterSeparated).toBe(true);
    expect(ascSep.boosterSepSec).toBeCloseTo(0.5, 5);
    expect(ascSep.boosterScale).toBe(1);

    const ascHigh = spaceportLaunchPhase(35.0, 0); // tLift = 8.0 -> well above +11 world units!
    expect(ascHigh.rocketYOffset).toBeGreaterThan(11);
    expect(ascHigh.boosterScale).toBeLessThan(1);

    const ascFade = spaceportLaunchPhase(37.95, 0); // tLift = 10.95 -> fading out cleanly
    expect(ascFade.rocketScale).toBeLessThan(0.15);

    // 5. Cooldown & Next Rocket Rollout (38..42 s)
    const coolEmpty = spaceportLaunchPhase(38.5, 0);
    expect(coolEmpty.phase).toBe('cooldown');
    expect(coolEmpty.rocketScale).toBe(0);
    expect(coolEmpty.padSteam).toBeGreaterThan(0.5);
    expect(coolEmpty.armRetract).toBe(1);

    const coolRaise = spaceportLaunchPhase(40.5, 0);
    expect(coolRaise.rocketScale).toBeGreaterThan(0.5);
    expect(coolRaise.erectRad).toBeGreaterThan(0);

    const coolLock = spaceportLaunchPhase(41.8, 0);
    expect(coolLock.rocketScale).toBe(1);
    expect(coolLock.armRetract).toBeLessThan(0.2);

    // Cycle wraps seamlessly with negative timestamps & seed offsets
    const wrapped = spaceportLaunchPhase(5.0 - SPACEPORT_CYCLE_SEC * 3, 0);
    expect(wrapped.phase).toBe('standby');
    expect(wrapped.cycleTime).toBeCloseTo(5.0, 5);
  });

  it('animates Spaceport launches, freezes & darkens unpowered spaceports, and keeps static spaceport geometry clean', () => {
    const w = setupFlatGrassWorld(9202);
    const spTile = placeStructure(w, 20, 20, 2, 2, 'spaceport', { powered: true });
    const seed = hash01(20, 20, 613);
    const toTime = (cycleT: number) => cycleT - seed * SPACEPORT_CYCLE_SEC + SPACEPORT_CYCLE_SEC;

    const root = new THREE.Group();
    const anim = new LandmarksAnim3D(root);
    const spy = createSpyEmitter();
    try {
      // Ignition phase -> rocket on deck, flames clamped above pad, dense 11/side blast plumes, balanced night glow!
      anim.update(w, 0.016, toTime(25.8), 0.7, 21, 21, 64, spy.emitter);
      const countsIgn = anim.getActiveCounts();
      expect(countsIgn.spaceports).toBe(1);
      expect(countsIgn.radarDishes).toBe(1);

      const rocketMesh = root.getObjectByName('lm-spaceport-rocket') as THREE.InstancedMesh;
      const boosterMesh = root.getObjectByName('lm-spaceport-boosters') as THREE.InstancedMesh;
      const flameMesh = root.getObjectByName('lm-spaceport-flames') as THREE.InstancedMesh;
      const dishMesh = root.getObjectByName('lm-radar-dishes') as THREE.InstancedMesh;
      const smokeMesh = root.getObjectByName('lm-smoke-mist-particles') as THREE.Mesh;

      expect(rocketMesh.count).toBe(1);
      expect(boosterMesh.count).toBe(2);
      expect(flameMesh.count).toBe(3); // core + 2 SRB flames
      // 11 puffs/side = 22 loop slots (at most 1-2 near life=0/1 where alpha <= 0.003)
      expect((smokeMesh.geometry as THREE.InstancedBufferGeometry).instanceCount).toBeGreaterThanOrEqual(20);
      // Night-dimming uniform present on smokeBatch shader material
      const smokeMat = smokeMesh.material as THREE.ShaderMaterial;
      expect(smokeMat.uniforms.uNight).toBeDefined();
      expect(smokeMat.uniforms.uDimAtNight.value).toBe(1);

      // Flame cone clamped cleanly above deckY - 0.015 during ignition (never buries underground!)
      const mFlame = new THREE.Matrix4();
      const fPos = new THREE.Vector3();
      const fQuat = new THREE.Quaternion();
      const fScale = new THREE.Vector3();
      flameMesh.getMatrixAt(0, mFlame);
      mFlame.decompose(fPos, fQuat, fScale);
      expect(fPos.y - 0.32 * fScale.y).toBeGreaterThanOrEqual(tileBaseY(spTile) + 0.08 - 0.016);

      // Mission Control dish scaled up to 1.45 for clear silhouette
      const mDish = new THREE.Matrix4();
      const dScale = new THREE.Vector3();
      dishMesh.getMatrixAt(0, mDish);
      mDish.decompose(fPos, fQuat, dScale);
      expect(dScale.x).toBeCloseTo(1.45, 3);

      // Balanced night ignition pad flash: size <= 0.145 & HDR capped <= 2.25
      const padLights = spy.lights.filter((l) => l.size > 0.09);
      expect(padLights.length).toBe(1);
      expect(padLights[0].size).toBeGreaterThanOrEqual(0.11);
      expect(padLights[0].size).toBeLessThanOrEqual(0.145);
      expect(padLights[0].r).toBeLessThanOrEqual(2.25);

      // Daytime ignition (`nightFactor < 0.15`) skips pad blast light so no cream diamond sits on pad!
      spy.clear();
      anim.update(w, 0.016, toTime(25.8), 0.05, 21, 21, 64, spy.emitter);
      expect(spy.lights.filter((l) => l.size > 0.09).length).toBe(0);

      // Standby emits up to 5 LOX cryo vent wisps (4..5 active depending on sin(life*PI) > 0.003)
      spy.clear();
      anim.update(w, 0.016, toTime(5.0), 0.7, 21, 21, 64, spy.emitter);
      const cryoCount = (smokeMesh.geometry as THREE.InstancedBufferGeometry).instanceCount;
      expect(cryoCount).toBeGreaterThanOrEqual(4);
      expect(cryoCount).toBeLessThanOrEqual(5);

      // Restore ignition check for rocket deck Y
      anim.update(w, 0.016, toTime(25.8), 0.7, 21, 21, 64, spy.emitter);
      const mIgn = new THREE.Matrix4();
      rocketMesh.getMatrixAt(0, mIgn);
      const yIgn = new THREE.Vector3().setFromMatrixPosition(mIgn).y;
      expect(yIgn).toBeCloseTo(tileBaseY(spTile) + 0.08, 3);

      // Ascent phase (tLift = 6.0 s -> cycleT = 33.0) -> rocket soared high + SRB separation!
      spy.clear();
      anim.update(w, 0.016, toTime(33.0), 0.7, 21, 21, 64, spy.emitter);
      const mAsc = new THREE.Matrix4();
      rocketMesh.getMatrixAt(0, mAsc);
      const yAsc = new THREE.Vector3().setFromMatrixPosition(mAsc).y;
      expect(yAsc - yIgn).toBeGreaterThan(7.0);
      // After SRB separation only the core engine flame burns (1 flame, not 3)
      expect(flameMesh.count).toBe(1);
      const glowMesh = root.getObjectByName('lm-glow-ember-particles') as THREE.Mesh;
      expect((glowMesh.geometry as THREE.InstancedBufferGeometry).instanceCount).toBeGreaterThan(0);

      // Unpowered spaceport -> silent on pad at deckY = 0.080, aInstLit = 0, ZERO flames/particles/lights!
      spTile.powered = false;
      spTile.missingUtility = 'power';
      spy.clear();
      anim.update(w, 0.016, toTime(26.0), 1.0, 21, 21, 64, spy.emitter);
      expect(rocketMesh.count).toBe(1);
      expect(boosterMesh.count).toBe(2);
      expect(flameMesh.count).toBe(0);
      expect(flameMesh.visible).toBe(false);
      expect(smokeMesh.visible).toBe(false);
      expect(glowMesh.visible).toBe(false);
      expect(spy.lights.length).toBe(0);

      const mDark = new THREE.Matrix4();
      rocketMesh.getMatrixAt(0, mDark);
      expect(new THREE.Vector3().setFromMatrixPosition(mDark).y).toBeCloseTo(tileBaseY(spTile) + 0.08, 4);
      const litAttr = rocketMesh.geometry.getAttribute('aInstLit') as THREE.InstancedBufferAttribute;
      expect(litAttr.getX(0)).toBe(0);
    } finally {
      anim.dispose();
    }

    // Verify static spaceport & airdock chunk builds have zero coplanar overlaps, zero degenerate triangles & dark-lot zero glow
    const mesh = new TerrainMeshCache();
    for (const st of ['spaceport', 'airdock'] as const) {
      resetPatch(w);
      placeStructure(w, OX, OY, 2, 2, st, { powered: true });
      const litB = build(w, mesh);
      expect(countDegenerate(litB.solid), `${st} lit solid`).toBe(0);
      expect(countDegenerate(litB.emissive), `${st} lit emis`).toBe(0);
      expect(findCoplanarOverlaps([litB.solid, litB.emissive, litB.glass, litB.metal]), `${st} coplanar`).toEqual([]);

      resetPatch(w);
      placeStructure(w, OX, OY, 2, 2, st, { powered: false });
      const darkB = build(w, mesh);
      expect(maxEmis(darkB), `${st} dark glow`).toBe(0);
    }
  });

  it('animates all 21 Zoo animals strictly inside their 4 biome enclosures across rotations and freezes them when unpowered', () => {
    const w = setupFlatGrassWorld(9203);
    const zooTile = placeStructure(w, 20, 20, 4, 4, 'zoo', { powered: true });

    const root = new THREE.Group();
    const anim = new LandmarksAnim3D(root);
    const spy = createSpyEmitter();
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();

    try {
      for (const rot of [0, 1, 2, 3] as const) {
        zooTile.buildingRot = rot;
        w.renderDirtyVersion++;
        w.structureDirtyVersion++;
        const fr = resolveRideLotFrame(w.tiles, zooTile, 20, 20);

        for (const t of [1.2, 7.5, 16.4]) {
          anim.update(w, 0.016, t, 0.2, 22, 22, 64, spy.emitter);
          expect(anim.getActiveCounts().zooAnimals).toBe(21);

          // NW Savanna: 3 giraffes, 2 elephants, 3 zebras — strictly inside bounds, avoiding barn & watering hole!
          for (const [name, expectedCount] of [
            ['lm-zoo-giraffes', 3],
            ['lm-zoo-elephants', 2],
            ['lm-zoo-zebras', 3],
          ] as const) {
            const mesh = root.getObjectByName(name) as THREE.InstancedMesh;
            expect(mesh.count).toBe(expectedCount);
            for (let i = 0; i < mesh.count; i++) {
              mesh.getMatrixAt(i, m);
              p.setFromMatrixPosition(m);
              const [u, y, v] = worldToLotLocal(fr, p.x, p.y, p.z);
              expect(u, `${name}[${i}] rot=${rot} t=${t}`).toBeGreaterThanOrEqual(-1.72);
              expect(u, `${name}[${i}] rot=${rot} t=${t}`).toBeLessThanOrEqual(-0.24);
              expect(v, `${name}[${i}] rot=${rot} t=${t}`).toBeGreaterThanOrEqual(-1.72);
              expect(v, `${name}[${i}] rot=${rot} t=${t}`).toBeLessThanOrEqual(-0.36);
              expect(y).toBeGreaterThanOrEqual(0.013);
              // Clear of barn [-1.74..-1.38, -1.74..-1.46]
              const inBarn = u >= -1.74 && u <= -1.38 && v >= -1.74 && v <= -1.46;
              expect(inBarn, `${name}[${i}] barn collision`).toBe(false);
              // Clear of watering hole (-0.813, -0.893) r = 0.27
              const holeDist = Math.hypot(u - -0.813, v - -0.893);
              expect(holeDist, `${name}[${i}] hole collision`).toBeGreaterThan(0.27);
            }
          }

          // NE Pride Rock Canyon: Lion 0 on visible front-west sunny terrace, Lion 1 on clear east flat (both clear of Pride Rock & moat!)
          const lions = root.getObjectByName('lm-zoo-lions') as THREE.InstancedMesh;
          expect(lions.count).toBe(2);
          for (let i = 0; i < 2; i++) {
            lions.getMatrixAt(i, m);
            p.setFromMatrixPosition(m);
            const [u, , v] = worldToLotLocal(fr, p.x, p.y, p.z);
            if (i === 0) {
              expect(u).toBeGreaterThanOrEqual(0.28);
              expect(u).toBeLessThanOrEqual(0.58);
              expect(v).toBeGreaterThanOrEqual(-1.26);
              expect(v).toBeLessThanOrEqual(-0.84);
            } else {
              expect(u).toBeGreaterThanOrEqual(1.50);
              expect(u).toBeLessThanOrEqual(1.70);
              expect(v).toBeGreaterThanOrEqual(-1.62);
              expect(v).toBeLessThanOrEqual(-0.86);
            }
            // Clear of Pride Rock kopje base (0.993, -1.153) r=0.48 and canyon moat (v >= -0.813)
            expect(Math.hypot(u - 0.993, v - -1.153)).toBeGreaterThan(0.48);
            expect(v).toBeLessThan(-0.813);
          }

          // SW Glacier Cove: 5 swimming penguins strictly in turquoise lagoon clearing icebergs!
          const penguins = root.getObjectByName('lm-zoo-penguins') as THREE.InstancedMesh;
          expect(penguins.count).toBe(5);
          for (let i = 0; i < 5; i++) {
            penguins.getMatrixAt(i, m);
            p.setFromMatrixPosition(m);
            const [u, y, v] = worldToLotLocal(fr, p.x, p.y, p.z);
            expect(u).toBeGreaterThanOrEqual(-1.58);
            expect(u).toBeLessThanOrEqual(-0.38);
            expect(v).toBeGreaterThanOrEqual(0.26);
            expect(v).toBeLessThanOrEqual(1.16);
            expect(y).toBeGreaterThanOrEqual(0.025);
          }

          // SE Victorian Aviary: 6 parrots tightly orbiting glass conservatory dome (r in [0.50..0.66], baseAlt [0.60..0.84])
          const parrots = root.getObjectByName('lm-zoo-parrots') as THREE.InstancedMesh;
          expect(parrots.count).toBe(6);
          for (let i = 0; i < 6; i++) {
            parrots.getMatrixAt(i, m);
            p.setFromMatrixPosition(m);
            const [u, y, v] = worldToLotLocal(fr, p.x, p.y, p.z);
            const r = Math.hypot(u - 0.993, v - 0.713);
            expect(r).toBeGreaterThanOrEqual(0.49);
            expect(r).toBeLessThanOrEqual(0.67);
            expect(y).toBeGreaterThanOrEqual(0.55);
            expect(y).toBeLessThanOrEqual(0.90);
          }
        }
      }

      // Verify animals actually move over time
      const giraffes = root.getObjectByName('lm-zoo-giraffes') as THREE.InstancedMesh;
      anim.update(w, 0.016, 2.0, 0.2, 22, 22, 64, spy.emitter);
      const g1 = new THREE.Matrix4();
      giraffes.getMatrixAt(0, g1);
      anim.update(w, 0.016, 9.0, 0.2, 22, 22, 64, spy.emitter);
      const g2 = new THREE.Matrix4();
      giraffes.getMatrixAt(0, g2);
      expect(new THREE.Vector3().setFromMatrixPosition(g1).distanceTo(new THREE.Vector3().setFromMatrixPosition(g2))).toBeGreaterThan(0.05);

      // Unpowered zoo freezes animals, sets aInstLit = 0, and stops waterfall/splash particles
      zooTile.powered = false;
      zooTile.missingUtility = 'power';
      anim.update(w, 0.016, 10.0, 1.0, 22, 22, 64, spy.emitter);
      const gDark1 = new THREE.Matrix4();
      giraffes.getMatrixAt(0, gDark1);
      expect((giraffes.geometry.getAttribute('aInstLit') as THREE.InstancedBufferAttribute).getX(0)).toBe(0);
      const smokeMesh = root.getObjectByName('lm-smoke-mist-particles') as THREE.Mesh;
      expect(smokeMesh.visible).toBe(false);

      anim.update(w, 0.016, 15.0, 1.0, 22, 22, 64, spy.emitter);
      const gDark2 = new THREE.Matrix4();
      giraffes.getMatrixAt(0, gDark2);
      expect(new THREE.Vector3().setFromMatrixPosition(gDark1).distanceTo(new THREE.Vector3().setFromMatrixPosition(gDark2))).toBeLessThan(1e-6);
    } finally {
      anim.dispose();
    }
  });

  it('animates Water Park rolling wave crests, emerging slide rafts, waterfall mist & summit brazier flames with dark-lot compliance', () => {
    const w = setupFlatGrassWorld(9204);
    const wpTile = placeStructure(w, 20, 20, 4, 4, 'water_park', { powered: true });

    const root = new THREE.Group();
    const anim = new LandmarksAnim3D(root);
    const spy = createSpyEmitter();
    const fr = resolveRideLotFrame(w.tiles, wpTile, 20, 20);
    try {
      let sawRaft = false;
      const waveLocalVs: number[] = [];
      for (const t of [0.5, 1.6, 2.8, 4.1]) {
        spy.clear();
        anim.update(w, 0.016, t, 0.85, 22, 22, 64, spy.emitter);
        const waves = root.getObjectByName('lm-waterpark-waves') as THREE.InstancedMesh;
        const rafts = root.getObjectByName('lm-waterpark-rafts') as THREE.InstancedMesh;
        const smoke = root.getObjectByName('lm-smoke-mist-particles') as THREE.Mesh;
        const glow = root.getObjectByName('lm-glow-ember-particles') as THREE.Mesh;

        expect(waves.count).toBe(3);
        // Verify curved, smooth-shaded, edge-feathered wave crest geometry & dialed-down emissive
        const waveMat = waves.material as THREE.MeshStandardMaterial;
        expect(waveMat.flatShading).toBe(false);
        const wPosAttr = waves.geometry.getAttribute('position') as THREE.BufferAttribute;
        const wAlphaAttr = waves.geometry.getAttribute('aWaveAlpha') as THREE.BufferAttribute;
        const wEmisAttr = waves.geometry.getAttribute('aEmis') as THREE.BufferAttribute;
        expect(wAlphaAttr).toBeDefined();
        let maxWaveZ = -Infinity;
        let maxWaveEmis = 0;
        let minWaveAlpha = Infinity;
        let maxWaveAlpha = -Infinity;
        for (let vi = 0; vi < wPosAttr.count; vi++) {
          const vz = wPosAttr.getZ(vi);
          if (vz > maxWaveZ) maxWaveZ = vz;
          const ve = wEmisAttr.getX(vi);
          if (ve > maxWaveEmis) maxWaveEmis = ve;
          const va = wAlphaAttr.getX(vi);
          if (va < minWaveAlpha) minWaveAlpha = va;
          if (va > maxWaveAlpha) maxWaveAlpha = va;
        }
        expect(maxWaveZ).toBeGreaterThan(0.16); // strong curved parabolic + scalloped bow!
        expect(maxWaveEmis).toBeLessThanOrEqual(0.27); // gentle moonlit surf, not fluorescent tube
        expect(minWaveAlpha).toBeCloseTo(0, 4); // feathered transparent edges
        expect(maxWaveAlpha).toBeGreaterThan(0.9);

        expect((smoke.geometry as THREE.InstancedBufferGeometry).instanceCount).toBeGreaterThanOrEqual(7); // 4 cascade + 4 bridge-flanking mist
        const brazierFlames = (glow.geometry as THREE.InstancedBufferGeometry).instanceCount;
        expect(brazierFlames).toBeGreaterThanOrEqual(5); // 6 layered brazier flames (at most 1 near life=1 alpha<=0.003)
        expect(brazierFlames).toBeLessThanOrEqual(6);
        expect(anim.getActiveCounts().waterParkFx).toBeGreaterThanOrEqual(17);
        expect(spy.lights.length).toBe(1); // Soft summit brazier firelight at night (size = 0.065)
        expect(spy.lights[0].size).toBeCloseTo(0.065, 4);
        if (rafts.count > 0) sawRaft = true;

        const wm = new THREE.Matrix4();
        waves.getMatrixAt(0, wm);
        const wpPos = new THREE.Vector3().setFromMatrixPosition(wm);
        const [, wy, wv] = worldToLotLocal(fr, wpPos.x, wpPos.y, wpPos.z);
        expect(wy).toBeCloseTo(0.027, 4);
        expect(wv).toBeGreaterThanOrEqual(0.34);
        expect(wv).toBeLessThanOrEqual(1.40);
        waveLocalVs.push(wv);
      }
      expect(sawRaft).toBe(true);
      expect(Math.abs(waveLocalVs[1] - waveLocalVs[0])).toBeGreaterThan(0.15);

      // Unpowered water park shuts down waves, rafts, mist, brazier flames & light dots!
      wpTile.powered = false;
      wpTile.missingUtility = 'power';
      spy.clear();
      anim.update(w, 0.016, 3.0, 1.0, 22, 22, 64, spy.emitter);
      expect(anim.getActiveCounts().waterParkFx).toBe(0);
      expect((root.getObjectByName('lm-waterpark-waves') as THREE.InstancedMesh).visible).toBe(false);
      expect((root.getObjectByName('lm-waterpark-rafts') as THREE.InstancedMesh).visible).toBe(false);
      expect((root.getObjectByName('lm-smoke-mist-particles') as THREE.Mesh).visible).toBe(false);
      expect((root.getObjectByName('lm-glow-ember-particles') as THREE.Mesh).visible).toBe(false);
      expect(spy.lights.length).toBe(0);
    } finally {
      anim.dispose();
    }
  });

  it('puts no windsock or beacon on a hospital that takes a catalog civic look (they would float in mid-air)', async () => {
    await preloadAllCatalogPacks();
    const w = setupFlatGrassWorld(9206, 3);
    const stubTile = { variant: 0, level: 1 } as Tile;
    let catalogAt: [number, number] | null = null;
    let baseAt: [number, number] | null = null;
    for (let y = 10; y < 60 && (!catalogAt || !baseAt); y++) {
      for (let x = 10; x < 60 && (!catalogAt || !baseAt); x++) {
        if (drawAt('hospital', x, y, 4)?.source === 'real') continue;
        const catalog = describeCivicWaterfrontBuilding('hospital', w.tiles, x, y, 1, 1, 4, 'auto_era') !== null;
        if (catalog && !catalogAt) catalogAt = [x, y];
        if (!catalog && !baseAt) baseAt = [x, y];
      }
    }
    expect(catalogAt).not.toBeNull();
    expect(baseAt).not.toBeNull();
    // A catalog look has its own roof: no anchor when the tile grid is given, so nothing is drawn in the air.
    expect(resolveHospitalRoofAnchor(catalogAt![0], catalogAt![1], stubTile, 1, 1, 0.5, 0.5, 4, 'auto_era', w.tiles)).toBeNull();
    // A base hospital design still gets its rooftop windsock and beacon.
    expect(resolveHospitalRoofAnchor(baseAt![0], baseAt![1], stubTile, 1, 1, 0.5, 0.5, 4, 'auto_era', w.tiles)).not.toBeNull();
  });

  it('resolves all 3 Era >= 4 hospital variants accurately, skips Era < 4 & sun_terrace_hospital, and animates airdock & hospital radars/windsocks/beacons', async () => {
    await preloadAllCatalogPacks();
    // 1. Pure resolveHospitalRoofAnchor checks
    const stubTile = { variant: 0, level: 1 } as Tile;
    // Era < 4 returns null
    expect(resolveHospitalRoofAnchor(20, 20, stubTile, 1, 1, 0.5, 0.5, 3, 'auto_era')).toBeNull();
    expect(resolveHospitalRoofAnchor(20, 20, stubTile, 1, 1, 0.5, 0.5, 2, 'auto_era')).toBeNull();

    // Find a tile where the draw gives a catalog hospital -> must return null!
    let rwCoords: [number, number] | null = null;
    let normalCoords: [number, number] | null = null;
    for (let y = 10; y < 50 && (!rwCoords || !normalCoords); y++) {
      for (let x = 10; x < 50 && (!rwCoords || !normalCoords); x++) {
        const look = drawAt('hospital', x, y, 4);
        if (look?.source === 'real' && !rwCoords) rwCoords = [x, y];
        // a 1x1 and a 2x2 lot at this tile must both keep the base design
        if (!look && !drawAt('hospital', x, y, 4, { w: 2, h: 2 }) && !normalCoords) normalCoords = [x, y];
      }
    }
    expect(rwCoords).not.toBeNull();
    expect(normalCoords).not.toBeNull();
    expect(resolveHospitalRoofAnchor(rwCoords![0], rwCoords![1], stubTile, 1, 1, 0.5, 0.5, 4, 'auto_era')).toBeNull();

    // Standard Era 4 1x1 hospital (variant 0) — guaranteed dynamic mast across all LODs!
    setCivicVariantOverride(0);
    const std = resolveHospitalRoofAnchor(normalCoords![0], normalCoords![1], stubTile, 1, 1, 0.5, 0.5, 4, 'auto_era');
    expect(std).not.toBeNull();
    expect(std!.variant).toBe('standard');
    expect(std!.hasStaticPole).toBe(false);
    expect(std!.windsock[1] - std!.windsockBaseY).toBeCloseTo(0.128, 5);
    expect(std!.helipad[1] - std!.windsockBaseY).toBeCloseTo(0.048, 5);

    // Cross-wards Era 4 2x2 compound hospital (variant 0)
    const cross = resolveHospitalRoofAnchor(normalCoords![0], normalCoords![1], stubTile, 2, 2, 1.0, 1.0, 4, 'auto_era');
    expect(cross).not.toBeNull();
    expect(cross!.variant).toBe('cross_wards');
    expect(cross!.hasStaticPole).toBe(false);
    expect(cross!.windsock[1] - cross!.windsockBaseY).toBeCloseTo(0.128, 5);
    expect(cross!.helipadR).toBeCloseTo(0.27 * 0.86, 5);

    // Twin-slab Era 4 hospital (variant 1)
    setCivicVariantOverride(1);
    const twin = resolveHospitalRoofAnchor(normalCoords![0], normalCoords![1], stubTile, 1, 1, 0.5, 0.5, 4, 'auto_era');
    expect(twin).not.toBeNull();
    expect(twin!.variant).toBe('twin_slab');
    expect(twin!.hasStaticPole).toBe(false);
    expect(twin!.windsock[1] - twin!.windsockBaseY).toBeCloseTo(0.128, 5);
    setCivicVariantOverride(null);

    // 2. Live integration with Airdock + Era 4 Hospital + Era 2 Hospital
    const w = setupFlatGrassWorld(9205, 3);
    const adTile = placeStructure(w, 16, 20, 2, 2, 'airdock', { powered: true, era: 3 });
    setCivicVariantOverride(0);
    // Use normalCoords guaranteed not to trigger real-world override
    const hx = normalCoords![0];
    const hy = normalCoords![1];
    const hospEra4 = placeStructure(w, hx, hy, 1, 1, 'hospital', { powered: true, era: 3 });
    // Era 2 hospital (styleEra <= 3) -> must NOT get rooftop helipad radar/windsock!
    placeStructure(w, 25, 20, 1, 1, 'hospital', { powered: true, era: 2 });

    const root = new THREE.Group();
    const anim = new LandmarksAnim3D(root);
    const spy = createSpyEmitter();
    try {
      anim.update(w, 0.016, 1.0, 0.9, 25, 25, 64, spy.emitter);
      const counts = anim.getActiveCounts();
      expect(counts.radarDishes).toBe(2); // 1 airdock ASR + 1 Era>=4 hospital comms dish
      expect(counts.windsocks).toBe(2); // 1 airdock apron + 1 Era>=4 hospital rooftop
      const poleMesh = root.getObjectByName('lm-windsock-poles') as THREE.InstancedMesh;
      expect(poleMesh.count).toBe(2); // Guaranteed grounded pole on BOTH airdock & hospital across all LODs!

      // 2 always-on airdock obstruction strobes + 8-point ICAO emerald helipad ring + 2 amber/red approach beacons = 12 lights!
      expect(spy.lights.length).toBe(12);
      const emeraldRing = spy.lights.filter((l) => l.g > l.r * 3 && Math.abs(l.size - 0.058) < 1e-4);
      expect(emeraldRing.length).toBe(8);

      // Confirm Hospital radar dish is scaled up to 1.05 & radars actually rotate between t = 1.0 and t = 2.0
      const atcMesh = root.getObjectByName('lm-atc-radars') as THREE.InstancedMesh;
      const dishMesh = root.getObjectByName('lm-radar-dishes') as THREE.InstancedMesh;
      const mA1 = new THREE.Matrix4();
      const mD1 = new THREE.Matrix4();
      atcMesh.getMatrixAt(0, mA1);
      dishMesh.getMatrixAt(0, mD1);
      const dPos = new THREE.Vector3();
      const dQuat = new THREE.Quaternion();
      const dScale = new THREE.Vector3();
      mD1.decompose(dPos, dQuat, dScale);
      expect(dScale.x).toBeCloseTo(1.05, 3);

      anim.update(w, 0.016, 2.0, 0.9, 25, 25, 64, spy.emitter);
      const mA2 = new THREE.Matrix4();
      const mD2 = new THREE.Matrix4();
      atcMesh.getMatrixAt(0, mA2);
      dishMesh.getMatrixAt(0, mD2);

      const fwdA1 = new THREE.Vector3().setFromMatrixColumn(mA1, 2);
      const fwdA2 = new THREE.Vector3().setFromMatrixColumn(mA2, 2);
      expect(fwdA1.distanceTo(fwdA2)).toBeGreaterThan(0.1);

      const fwdD1 = new THREE.Vector3().setFromMatrixColumn(mD1, 2);
      const fwdD2 = new THREE.Vector3().setFromMatrixColumn(mD2, 2);
      expect(fwdD1.distanceTo(fwdD2)).toBeGreaterThan(0.1);

      // Unpowering both airdock & hospital zeroes lights & aInstLit cleanly!
      adTile.powered = false;
      adTile.missingUtility = 'power';
      hospEra4.powered = false;
      hospEra4.missingUtility = 'power';
      spy.clear();
      anim.update(w, 0.016, 3.0, 1.0, 25, 25, 64, spy.emitter);
      expect(spy.lights.length).toBe(0);
      expect((atcMesh.geometry.getAttribute('aInstLit') as THREE.InstancedBufferAttribute).getX(0)).toBe(0);
      expect((dishMesh.geometry.getAttribute('aInstLit') as THREE.InstancedBufferAttribute).getX(0)).toBe(0);
    } finally {
      setCivicVariantOverride(null);
      anim.dispose();
    }
  });

  it('draws zero visible meshes when idle or cullR <= 0, and disposes cleanly with safe post-dispose updates', () => {
    const w = setupFlatGrassWorld(9206);
    const root = new THREE.Group();
    const anim = new LandmarksAnim3D(root);
    const spy = createSpyEmitter();

    const grp = root.getObjectByName('landmarks-anim-3d') as THREE.Group;
    expect(grp).toBeDefined();

    // Empty world -> 0 visible meshes, 0 counts
    anim.update(w, 0.016, 1.0, 0.5, 20, 20, 64, spy.emitter);
    expect(anim.getActiveCounts()).toEqual({ spaceports: 0, zooAnimals: 0, waterParkFx: 0, radarDishes: 0, windsocks: 0 });
    for (const child of grp.children) {
      expect(child.visible, `empty world ${child.name}`).toBe(false);
    }

    // Populate all 5 landmark types, verify visible, then cull with cullR = 0 -> 0 visible meshes!
    placeStructure(w, 14, 14, 2, 2, 'spaceport');
    placeStructure(w, 18, 14, 4, 4, 'zoo');
    placeStructure(w, 24, 14, 4, 4, 'water_park');
    placeStructure(w, 30, 14, 2, 2, 'airdock');
    // 2.6 s after the first scan: past the 2.5 s rescan throttle
    anim.update(w, 0.016, 3.6, 0.5, 22, 16, 64, spy.emitter);
    expect(anim.getActiveCounts().spaceports).toBe(1);
    expect(anim.getActiveCounts().zooAnimals).toBe(21);

    anim.update(w, 0.016, 4.6, 0.5, 22, 16, 0, spy.emitter);
    expect(anim.getActiveCounts()).toEqual({ spaceports: 0, zooAnimals: 0, waterParkFx: 0, radarDishes: 0, windsocks: 0 });
    for (const child of grp.children) {
      expect(child.visible, `cullR=0 ${child.name}`).toBe(false);
    }

    // Dispose removes group from parent and makes subsequent update() safe no-ops
    anim.dispose();
    expect(root.getObjectByName('landmarks-anim-3d')).toBeUndefined();
    expect(() => anim.update(w, 0.016, 4.0, 0.5, 22, 16, 64, spy.emitter)).not.toThrow();
    expect(() => anim.dispose()).not.toThrow();
  });
  it('throttles rescans on structure edits to LANDMARKS_ANIM_CFG.rescanSec and ignores construction-progress marks', () => {
    const w = setupFlatGrassWorld();
    const root = new THREE.Group();
    const anim = new LandmarksAnim3D(root);
    const spy = createSpyEmitter();
    let scans = 0;
    const internals = anim as unknown as { rescan: (s: WorldState) => void };
    const orig = internals.rescan.bind(anim);
    internals.rescan = (s: WorldState) => {
      scans++;
      orig(s);
    };
    anim.update(w, 0.016, 10.0, 0.5, 20, 20, 64, spy.emitter);
    expect(scans).toBe(1);
    expect(LANDMARKS_ANIM_CFG.rescanSec).toBe(2.5);
    // Progress-only marks (renderDirtyVersion without structureDirtyVersion) never rescan
    w.renderDirtyVersion = (w.renderDirtyVersion ?? 0) + 1;
    anim.update(w, 0.016, 11.0, 0.5, 20, 20, 64, spy.emitter);
    expect(scans).toBe(1);
    // Structure edits inside the throttle window wait for it
    w.structureDirtyVersion += 1;
    anim.update(w, 0.016, 11.1, 0.5, 20, 20, 64, spy.emitter);
    w.structureDirtyVersion += 1;
    anim.update(w, 0.016, 11.2, 0.5, 20, 20, 64, spy.emitter);
    expect(scans).toBe(1);
    anim.update(w, 0.016, 10.5, 0.5, 20, 20, 64, spy.emitter); // clock went back: throttle window restarts
    expect(scans).toBe(2);
    w.structureDirtyVersion += 1;
    anim.update(w, 0.016, 12.0, 0.5, 20, 20, 64, spy.emitter);
    expect(scans).toBe(2);
    anim.update(w, 0.016, 13.05, 0.5, 20, 20, 64, spy.emitter);
    expect(scans).toBe(3);
    anim.dispose();
  });
});
