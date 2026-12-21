/**
 * Grounded contact shadows (`src/render3d/dynamic/contactShadows.ts`).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  CONTACT_SHADOW_SPEC,
  ContactShadowPool,
  MAX_CONTACT_SHADOWS,
  computeAirShadow,
} from '../render3d/dynamic/contactShadows.ts';
import { ARCHETYPE_IDS, type DynamicEmitter } from '../render3d/dynamic/types.ts';
import { AerialCabins3D } from '../render3d/dynamic/aerialCabins3d.ts';
import { BoatFleet } from '../render3d/dynamic/boats.ts';
import { WorldState } from '../sim/engine.ts';

describe('ContactShadowPool & specs', () => {
  it('defines a positive shadow footprint spec for every ArchetypeId', () => {
    for (const id of ARCHETYPE_IDS) {
      const s = CONTACT_SHADOW_SPEC[id];
      expect(s, id).toBeDefined();
      expect(s.w, `${id}.w`).toBeGreaterThan(0);
      expect(s.l, `${id}.l`).toBeGreaterThan(0);
      expect(s.alpha, `${id}.alpha`).toBeGreaterThan(0);
      expect(s.alpha, `${id}.alpha`).toBeLessThanOrEqual(1);
      expect(s.lift, `${id}.lift`).toBeGreaterThan(0);
    }
  });

  it('computeAirShadow widens and softens as altitude increases', () => {
    const low = computeAirShadow(0.1, 0.36, 0.48, 0.34);
    const high = computeAirShadow(2.5, 0.36, 0.48, 0.34);
    expect(high.w).toBeGreaterThan(low.w);
    expect(high.l).toBeGreaterThan(low.l);
    expect(high.alpha).toBeLessThan(low.alpha);
    expect(high.alpha).toBeGreaterThanOrEqual(0.34 * 0.12 - 1e-6);
  });

  it('caps at MAX_CONTACT_SHADOWS, resets, attenuates by night/overcast, hides when disabled, and disposes cleanly', () => {
    const root = new THREE.Group();
    const pool = new ContactShadowPool(root);
    expect(pool.mesh.visible).toBe(false);
    expect(pool.mesh.renderOrder).toBe(0);

    for (let i = 0; i < MAX_CONTACT_SHADOWS + 25; i++) {
      pool.add(i * 0.5, 0.1, 2, 1, 0, 0, 0.18, 0.32, 0.42);
    }
    expect(pool.count).toBe(MAX_CONTACT_SHADOWS);
    pool.commit(0, 0, true);
    expect(pool.mesh.count).toBe(MAX_CONTACT_SHADOWS);
    expect(pool.mesh.visible).toBe(true);

    const mat = pool.mesh.material as THREE.ShaderMaterial;
    expect(mat.uniforms.uGlobalOpacity.value).toBeCloseTo(1, 5);
    pool.commit(1, 1, true);
    expect(mat.uniforms.uGlobalOpacity.value).toBeCloseTo(0.45 * 0.75, 5);

    // Disabled (e.g. farLod or __perfAB.contactShadows === false) hides the mesh cleanly
    pool.commit(0, 0, false);
    expect(pool.mesh.count).toBe(0);
    expect(pool.mesh.visible).toBe(false);

    pool.reset();
    expect(pool.count).toBe(0);
    pool.dispose();
    expect(root.children.length).toBe(0);
  });

  it('BoatFleet and AerialCabins3D emit grounded contact shadows onto water and terrain', () => {
    const root = new THREE.Group();
    const state = new WorldState();
    for (let y = 96; y < 186; y++) {
      for (let x = 72; x < 162; x++) {
        state.tiles[y][x].terrain = 'water';
        state.tiles[y][x].elevation = 0;
        state.tiles[y][x].structure = 'none';
      }
    }
    state.tiles[140][110] = { ...state.tiles[140][110], terrain: 'grass', elevation: 1, structure: 'gondola_station', buildProgress: 100, powered: true };
    state.tiles[140][120] = { ...state.tiles[140][120], terrain: 'grass', elevation: 1, structure: 'gondola_station', buildProgress: 100, powered: true };
    state.aerialLines = [
      { id: 'g1', ownerCivId: 1, kind: 'gondola', name: 'G1', from: { x: 110, y: 140 }, to: { x: 120, y: 140 }, pylons: [], cabins: 4 },
      { id: 'c1', ownerCivId: 1, kind: 'cable_car', name: 'C1', from: { x: 110, y: 140 }, to: { x: 120, y: 140 }, pylons: [], cabins: 2 },
      { id: 'f1', ownerCivId: 1, kind: 'funicular', name: 'F1', from: { x: 110, y: 140 }, to: { x: 120, y: 140 }, pylons: [], cabins: 2 },
    ];

    const shadows: Array<{ x: number; y: number; z: number; w: number; l: number; alpha: number }> = [];
    const emitter: DynamicEmitter = {
      emitVehicle: () => {},
      emitWake: () => {},
      emitTrailFromPoints: () => {},
      emitLight: () => {},
      emitContactShadow: (x, y, z, _dx, _dy, _dz, w, l, alpha = 0.4) => {
        shadows.push({ x, y, z, w, l, alpha });
      },
    };

    const boats = new BoatFleet(root);
    boats.update(state.tiles, 1.0, 116, 140, 80, emitter);
    expect(shadows.length).toBeGreaterThan(0);

    const beforeAerial = shadows.length;
    const cabins = new AerialCabins3D(root);
    cabins.update(state, 1.5, 115, 140, 80, emitter);
    expect(shadows.length).toBeGreaterThan(beforeAerial);

    boats.dispose();
    cabins.dispose();
  });
});
