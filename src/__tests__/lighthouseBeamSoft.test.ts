/**
 * Lighthouse beams must stay short, dim and soft: at night they used to be blown-white 2.6-tile wedges that washed
 * over the lot and ended in a visible edge. The shaft fades in from the lantern, peaks just past the lot and fades to
 * nothing at the far end (vertex colour only, additive blending), and a lot bigger than one tile has one beam.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { BEAM_CFG, LighthouseBeams } from '../render3d/dynamic/lighthouseBeams.ts';
import { WorldState } from '../sim/engine.ts';
import type { Tile } from '../types.ts';
import { OX, OY, resetPatch } from './helpers/render3dProbe.ts';

describe('lighthouse beam softness', () => {
  let world: WorldState;
  beforeAll(() => {
    world = new WorldState();
  });

  /** Sea to the east of a 1x1 or 2x2 lighthouse whose origin tile is (OX, OY). */
  function setup(size: 1 | 2): Tile {
    resetPatch(world);
    for (let y = OY - 2; y <= OY + size + 1; y++) {
      for (let k = 0; k < 2; k++) {
        const t = world.tiles[y][OX + size + k];
        t.terrain = 'water';
        t.elevation = 0;
        t.ownerCivId = null;
      }
    }
    for (let y = OY; y < OY + size; y++) {
      for (let x = OX; x < OX + size; x++) {
        const t = world.tiles[y][x];
        t.structure = 'lighthouse';
        t.structureEra = 3;
        t.buildProgress = 100;
        t.buildingRot = 1; // faces the sea to the east
        if (size > 1) {
          t.multiTileOrigin = { x: OX, y: OY };
          t.multiTileSize = { w: size, h: size };
        }
      }
    }
    return world.tiles[OY][OX];
  }

  function litBeams(): { beams: LighthouseBeams; mesh: THREE.InstancedMesh } {
    const root = new THREE.Group();
    const beams = new LighthouseBeams(root);
    beams.update(world, 10, 0.9, OX + 0.5, OY + 0.5, 40);
    return { beams, mesh: root.children[0] as THREE.InstancedMesh };
  }

  it('is short and dim', () => {
    expect(BEAM_CFG.length).toBeLessThanOrEqual(1.6);
    expect(BEAM_CFG.maxOpacity).toBeLessThanOrEqual(0.35);
    expect(BEAM_CFG.radius).toBeLessThanOrEqual(0.12);
  });

  it('is dark at the lantern and at the tip, and peaks past the lot', () => {
    setup(1);
    const { beams, mesh } = litBeams();
    const pos = mesh.geometry.getAttribute('position');
    const col = mesh.geometry.getAttribute('color');
    let peak = 0;
    let peakZ = 0;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      const lum = Math.max(col.getX(i), col.getY(i), col.getZ(i));
      if (z < 1e-6) expect(lum).toBe(0);
      if (z > BEAM_CFG.length - 1e-6) expect(lum).toBe(0);
      if (lum > peak) {
        peak = lum;
        peakZ = z;
      }
    }
    // never a blown-white colour, and brightest at least half a tile from the lantern (past the lot's own edge)
    expect(peak).toBeGreaterThan(0.3);
    expect(peak).toBeLessThanOrEqual(0.7);
    expect(peakZ).toBeGreaterThanOrEqual(0.45);
    expect(peakZ).toBeLessThan(BEAM_CFG.length * 0.5);
    beams.dispose();
  });

  it('a 2x2 lighthouse lot has one lantern, so two cones and not eight', () => {
    setup(2);
    const { beams } = litBeams();
    expect(beams.beaconCount).toBe(1);
    expect(beams.lastCones).toBe(2);
    beams.dispose();
  });
});
