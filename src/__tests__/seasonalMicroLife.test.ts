import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WorldState } from '../sim/engine.ts';
import { HarborTugboats3D } from '../render3d/dynamic/tugboats.ts';
import { isBlizzardActive } from '../render3d/dynamic/streetLife.ts';
import { ARCHETYPE_IDS } from '../render3d/dynamic/types.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import { getStdMaterial } from '../render3d/materials3d.ts';
import { getWaterMaterial } from '../render3d/water3d.ts';
import { KineticInfra3D, KINETIC_INFRA_CFG } from '../render3d/dynamic/kineticInfra.ts';

function noopEmitter(): DynamicEmitter & { wakes: number } {
  const e = {
    wakes: 0,
    emitVehicle: () => {},
    emitWake: () => { e.wakes++; },
    emitTrailFromPoints: () => {},
    emitLight: () => {},
    emitContactShadow: () => {},
    emitHeadlight: () => {},
    emitSignalReflection: () => {},
  };
  return e as unknown as DynamicEmitter & { wakes: number };
}

function compileFrag(mat: THREE.MeshStandardMaterial): string {
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: '#include <common>\n#include <begin_vertex>\n',
    fragmentShader: [
      '#include <color_fragment>',
      '#include <common>',
      'vec4 diffuseColor = vec4( diffuse, opacity );',
      '#include <roughnessmap_fragment>',
      '#include <emissivemap_fragment>',
      '#include <normal_fragment_maps>',
      '#include <fog_fragment>',
    ].join('\n'),
  };
  mat.onBeforeCompile(shader as never, null as never);
  return shader.fragmentShader;
}

describe('Seasonal & Weather Civic Micro-Life', () => {
  it('keeps ARCHETYPE_IDS length strictly at 91', () => {
    expect(ARCHETYPE_IDS.length).toBe(91);
  });

  it('activates blizzard snowplows when a blizzard disaster is active', () => {
    const w = new WorldState();
    expect(isBlizzardActive(w)).toBe(false);
    w.activeDisaster = {
      id: 99,
      kind: 'blizzard',
      stage: 'impact',
      stageTicksRemaining: 10,
      targetX: 60,
      targetY: 60,
      radius: 12,
      severity: 'major',
      headline: 'Blizzard hits!',
      advisory: 'Stay indoors.',
      mitigated: false,
      startedTick: 1,
    } as never;
    expect(isBlizzardActive(w)).toBe(true);
    w.activeDisaster = null;
  });

  it('keeps HarborTugboats3D idle when no cargo ship approaches a quay, and escorts berthed/approaching cargo ships', () => {
    const w = new WorldState();
    const grp = new THREE.Group();
    const tugs = new HarborTugboats3D(grp);
    const em = noopEmitter();

    w.units = [];
    tugs.update(w, 1.0, 0.2, 50, 50, 60, em, 0);
    expect(tugs.activeCount).toBe(0);
    expect(tugs.mesh.visible).toBe(false);

    for (let y = 46; y <= 54; y++) {
      for (let x = 46; x <= 54; x++) {
        const t = w.tiles[y][x];
        t.terrain = 'water';
        t.elevation = 0;
        t.structure = 'none';
      }
    }
    w.tiles[50][50].structure = 'cargo_seaport';
    w.tiles[50][50].elevation = 1;
    w.tiles[50][50].terrain = 'grass';
    w.spawnUnit({
      role: 'cargo_ship',
      civId: w.chosenCivId,
      x: 52.5,
      y: 50.5,
      tx: 53.5,
      ty: 50.5,
      state: 'move',
      homeX: 50,
      homeY: 50,
      carryType: 'none',
      carryAmount: 0,
      hp: 100,
      maxHp: 100,
      attack: 0,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
      berthTimer: 2.0,
    });
    tugs.update(w, 1.5, 0.4, 52, 50, 40, em, 0);
    expect(tugs.activeCount).toBeGreaterThan(0);
    expect(tugs.mesh.visible).toBe(true);
    tugs.dispose();
  });

  it('enables animated rain puddle ripples on paved stdMat and 3-layer rain rings on water', () => {
    const stdMat = getStdMaterial();
    expect(stdMat.customProgramCacheKey?.()).toContain('std-wx1-side');
    const stdFrag = compileFrag(stdMat);
    expect(stdFrag).toContain('dtRing');

    const waterMat = getWaterMaterial();
    expect(waterMat.customProgramCacheKey?.()).toBe('iso-water-v11');
    const waterFrag = compileFrag(waterMat);
    expect(waterFrag).toContain('ri < 3');
  });

  it('mounts a zero-idle-cost Spring/Summer café patron pool in KineticInfra3D', () => {
    expect(KINETIC_INFRA_CFG.cafePatronCap).toBe(192);
    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    const cafeMesh = root.getObjectByName('kin-cafe-patrons') as THREE.InstancedMesh | undefined;
    expect(cafeMesh).toBeDefined();
    expect(cafeMesh?.count).toBe(0);
    kin.dispose();
  });
});
