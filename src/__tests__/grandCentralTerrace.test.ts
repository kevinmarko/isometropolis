import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { resolveStationElevationMode, type BuildingRot } from '../sim/stationAlignment.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import type { GeoBatch } from '../render3d/geoKit.ts';
import { HIGHWAY_DECK_H, tileBaseY } from '../render3d/coords3d.ts';
import type { StationElevationMode } from '../sim/stationAlignment.ts';
import { OX, OY, build, countDegenerate, findCoplanarOverlaps, maxEmis, resetPatch } from './helpers/render3dProbe.ts';

/**
 * Grand Central elevated concourse terrace (landmarks.ts `emitGrandCentralTerrace`): in 'elevated' / 'dual' station mode
 * the station gets a raised paved terrace at HIGHWAY_DECK_H beside the train shed (balustrade, stair/elevator towers,
 * planters, benches, lamps); ground mode is untouched.
 */

type Batches = ReturnType<typeof build>;
const SIZES = [2, 3, 4] as const;
const ROTS: BuildingRot[] = [0, 1, 2, 3];

function allBatches(b: Batches): GeoBatch[] {
  return [b.solid, b.emissive, b.glass, b.metal];
}

function triCount(b: Batches): number {
  return allBatches(b).reduce((n, g) => n + g.pos.length / 9, 0);
}

/** Vertices outside the lot [OX, OX + w] x [OY, OY + h] by more than 0.02. */
function outsideLot(b: Batches, w: number, h: number): number {
  let n = 0;
  for (const g of allBatches(b)) {
    const pos = g.pos as ArrayLike<number>;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i];
      const z = pos[i + 2];
      if (x < OX - 0.02 || x > OX + w + 0.02 || z < OY - 0.02 || z > OY + h + 0.02) n++;
    }
  }
  return n;
}

/** Order-sensitive FNV-1a style checksum over every vertex position of every batch (rounded to 1e-6). */
function signature(b: Batches): string {
  let hash = 2166136261;
  let verts = 0;
  for (const g of allBatches(b)) {
    const pos = g.pos as ArrayLike<number>;
    for (let i = 0; i < pos.length; i++) {
      hash ^= Math.round(pos[i] * 1e6) | 0;
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    verts += pos.length / 3;
  }
  return `${verts}:${hash.toString(16)}`;
}

function setup(): WorldState {
  const world = new WorldState('living_pantheon', 2026);
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.gold = 99999;
  resetPatch(world);
  for (let y = OY - 3; y <= OY + 8; y++) {
    for (let x = OX - 3; x <= OX + 8; x++) {
      const t = world.tiles[y][x];
      t.ownerCivId = civ.id;
      t.elevatedDeck = undefined;
      t.buildingRot = undefined;
    }
  }
  return world;
}

/** Place a finished Grand Central of `size` x `size` tiles at (OX, OY) with explicit rotation and elevation mode. */
function scene(size: number, rot: BuildingRot, mode: StationElevationMode, powered = true): { world: WorldState; batches: Batches } {
  const world = setup();
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      const t = world.tiles[OY + dy][OX + dx];
      t.structure = 'grand_central';
      t.structureEra = 3;
      t.buildProgress = 100;
      t.level = 2;
      t.powered = powered;
      t.buildingRot = rot;
      t.multiTileOrigin = { x: OX, y: OY };
      t.multiTileSize = { w: size, h: size };
    }
  }
  if (mode !== 'ground') {
    // an el_rail viaduct tile on the middle of every side; only the in-line mouth sides count for the station
    const mid = Math.floor(size / 2);
    const sides: Array<[number, number]> = [
      [OX + mid, OY + size],
      [OX + mid, OY - 1],
      [OX + size, OY + mid],
      [OX - 1, OY + mid],
    ];
    for (const [x, y] of sides) world.tiles[y][x].elevatedDeck = { kind: 'el_rail' };
    if (mode === 'dual') {
      // a plain ground rail on the side the pass-through tracks do not use turns 'elevated' into 'dual'
      const t = world.tiles[OY + 0][OX - 1];
      t.elevatedDeck = undefined;
      t.structure = 'rail_track';
      world.tiles[OY - 1][OX + mid].structure = 'rail_track';
      world.tiles[OY - 1][OX + mid].elevatedDeck = undefined;
    }
  }
  const resolved = resolveStationElevationMode(world.tiles, OX, OY, size, size, rot);
  expect(resolved).toBe(mode);
  const batches = build(world, getTerrainMeshCache());
  return { world, batches };
}

describe('Grand Central elevated concourse terrace', () => {
  it('resolves the three station modes for the probe scenes', () => {
    for (const mode of ['ground', 'elevated', 'dual'] as const) {
      scene(2, 0, mode);
    }
  });

  for (const mode of ['elevated', 'dual'] as const) {
    for (const size of SIZES) {
      for (const rot of ROTS) {
        it(`${mode} ${size}x${size} rot ${rot}: in bounds, overlap-free, non-degenerate, dark when unlit`, () => {
          const { world, batches: lit } = scene(size, rot, mode);
          expect(outsideLot(lit, size, size)).toBe(0);
          expect(countDegenerate(lit.solid) + countDegenerate(lit.metal) + countDegenerate(lit.glass) + countDegenerate(lit.emissive)).toBe(0);
          expect(findCoplanarOverlaps(allBatches(lit))).toEqual([]);
          // the terrace deck sits exactly at the viaduct deck height
          const inlayY = tileBaseY(world.tiles[OY][OX]) + HIGHWAY_DECK_H + 0.004;
          let deckTop = false;
          const pos = lit.solid.pos as ArrayLike<number>;
          for (let i = 1; i < pos.length; i += 3) if (Math.abs(pos[i] - inlayY) < 1e-4) deckTop = true;
          expect(deckTop, 'paved terrace inlay at deck height').toBe(true);

          const { batches: dark } = scene(size, rot, mode, false);
          expect(maxEmis(dark)).toBe(0);
          expect(outsideLot(dark, size, size)).toBe(0);
          expect(findCoplanarOverlaps(allBatches(dark))).toEqual([]);
          // lit variant glows, unlit does not
          expect(maxEmis(lit)).toBeGreaterThan(0);
        });
      }
    }
  }

  for (const size of SIZES) {
    it(`${size}x${size}: elevated / dual add geometry over the ground station`, () => {
      const ground = triCount(scene(size, 0, 'ground').batches);
      expect(triCount(scene(size, 0, 'elevated').batches)).toBeGreaterThan(ground);
      expect(triCount(scene(size, 0, 'dual').batches)).toBeGreaterThan(ground);
    });
  }

  // Vertex-position checksums of the ground-mode station ("size:rot:verts:hash").
  // Re-recorded 2026-12-27 after kit.ts added close-view detail to bench, lampPost, clockFace and domeOnDrum
  // (+558 vertices uniformly across 2x2/3x3/4x4 and all 4 rotations; grandCentralHall.ts itself is unchanged).
  const GROUND_SIGNATURES = ["2:0:10875:df66db36","2:1:10875:859f014e","2:2:10875:11889a1e","2:3:10875:4e8e433e","3:0:11685:9ca9b800","3:1:11685:1eec2a60","3:2:11685:105e9aa0","3:3:11685:78a6b878","4:0:12495:e5770fde","4:1:12495:7792cdee","4:2:12495:ee4ba33e","4:3:12495:a5b06a66"];

  it('ground mode is byte-identical to the pre-terrace output (all sizes and rotations)', () => {
    const got: string[] = [];
    for (const size of SIZES) for (const rot of ROTS) got.push(`${size}:${rot}:${signature(scene(size, rot, 'ground').batches)}`);
    expect(got).toEqual(GROUND_SIGNATURES);
  });

  it('an abutting elevated road deck adds the shared skybridge stub on top of the terrace without breaking the guards', () => {
    for (const size of SIZES) {
      for (const rot of ROTS) {
        const world = setup();
        for (let dy = 0; dy < size; dy++) {
          for (let dx = 0; dx < size; dx++) {
            const t = world.tiles[OY + dy][OX + dx];
            t.structure = 'grand_central';
            t.structureEra = 3;
            t.buildProgress = 100;
            t.powered = true;
            t.buildingRot = rot;
            t.multiTileOrigin = { x: OX, y: OY };
            t.multiTileSize = { w: size, h: size };
          }
        }
        const mid = Math.floor(size / 2);
        world.tiles[OY + mid][OX - 1].elevatedDeck = { kind: 'el_rail' };
        world.tiles[OY + mid][OX + size].elevatedDeck = { kind: 'el_rail' };
        world.tiles[OY + size][OX + mid].elevatedDeck = { kind: 'el_rail' };
        world.tiles[OY - 1][OX + mid].elevatedDeck = { kind: 'el_rail' };
        // elevated highway deck on a corner-adjacent tile of the first side that is not already a viaduct
        world.tiles[OY][OX - 1].elevatedDeck = { kind: 'highway', roadDir: 2 };
        expect(resolveStationElevationMode(world.tiles, OX, OY, size, size, rot)).toBe('elevated');
        const b = build(world, getTerrainMeshCache());
        expect(outsideLot(b, size, size), `${size}x${size} rot ${rot}`).toBe(0);
        expect(countDegenerate(b.solid) + countDegenerate(b.metal) + countDegenerate(b.glass)).toBe(0);
        expect(findCoplanarOverlaps(allBatches(b)), `${size}x${size} rot ${rot}`).toEqual([]);
      }
    }
  });

  it('boarded (damaged) and unpowered elevated stations stay fully dark', () => {
    const { world } = scene(3, 1, 'elevated');
    const t = world.tiles[OY][OX];
    t.hp = 1;
    t.maxHp = 500;
    expect(maxEmis(build(world, getTerrainMeshCache()))).toBeLessThan(0.3);
    t.plagueTimer = 10;
    expect(maxEmis(build(world, getTerrainMeshCache()))).toBe(0);
  });
});
