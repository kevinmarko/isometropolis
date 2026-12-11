import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { BirdFlocks, BIRD_CFG } from '../render3d/dynamic/birds.ts';
import { BoatFleet, BOAT_CFG } from '../render3d/dynamic/boats.ts';
import { isNavigableWaterForVessel } from '../render3d/dynamic/transit.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import { MAP_SIZE } from '../types.ts';

const world: WorldState = createShowcaseMetropolis();

const wakes: number[] = [];
const emitter: DynamicEmitter = {
  emitVehicle: () => {},
  emitWake: (x, z) => void wakes.push(x, z),
  emitTrailFromPoints: () => {}, emitLight: () => {},
};

describe('city life: birds and boats', () => {
  it('birds fly over the coast, stay bounded, and roost at night', () => {
    const root = new THREE.Group();
    const birds = new BirdFlocks(root);
    const c = MAP_SIZE / 2;
    birds.update(world.tiles, 10, 0, c, c, 1e4);
    expect(birds.lastActive).toBeGreaterThan(8);
    expect(birds.lastActive).toBeLessThanOrEqual(BIRD_CFG.maxFlocks * BIRD_CFG.birdsPerFlock[1]);
    let drawn = 0;
    root.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh && o.visible) drawn++; });
    expect(drawn).toBeLessThanOrEqual(3);
    birds.update(world.tiles, 11, 0.95, c, c, 1e4);
    expect(birds.lastActive).toBe(0);
    birds.dispose();
  });

  it('boats spawn and stay on navigable water while sailing', () => {
    const root = new THREE.Group();
    const fleet = new BoatFleet(root);
    const c = MAP_SIZE / 2;
    fleet.update(world.tiles, 0, c, c, 1e4, emitter);
    expect(fleet.count).toBeGreaterThanOrEqual(4);
    expect(fleet.count).toBeLessThanOrEqual(BOAT_CFG.regattaSailboats + BOAT_CFG.kayaks);
    for (let t = 0.05; t < 60; t += 0.05) fleet.update(world.tiles, t, c, c, 1e4, emitter);
    const boats = (fleet as unknown as { boats: Array<{ x: number; z: number }> }).boats;
    let wet = 0;
    for (const b of boats) if (isNavigableWaterForVessel(world.tiles, b.x, b.z)) wet++;
    expect(wet).toBe(boats.length);
    expect(wakes.length).toBeGreaterThan(0);
    fleet.dispose();
  });
});

describe('city life: construction and parks', () => {
  it('lots under construction emit geometry (scaffold + crane) and differ from finished lots', () => {
    const w = createShowcaseMetropolis();
    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    let site: { x: number; y: number } | null = null;
    for (let y = 40; y < 200 && !site; y++)
      for (let x = 40; x < 200 && !site; x++) {
        const t = w.tiles[y][x];
        if (t.structure === 'apartment' && t.buildProgress >= 100) site = { x, y };
      }
    expect(site).not.toBeNull();
    const run = (): GeoBatch => {
      const cx = Math.floor(site!.x / 16), cy = Math.floor(site!.y / 16);
      const batches = { solid: new GeoBatch(), emissive: new GeoBatch(), glass: new GeoBatch(), metal: new GeoBatch(), ground: new GeoBatch(), water: new GeoBatch() };
      buildBuildingsChunk({ state: w, tiles: w.tiles, mesh, x0: cx * 16, y0: cy * 16, x1: cx * 16 + 16, y1: cy * 16 + 16, season: 'Summer', batches } as never);
      return batches.metal;
    };
    const done = run().vertexCount;
    w.tiles[site!.y][site!.x].buildProgress = 40;
    const building = run().vertexCount;
    expect(building).toBeGreaterThan(0);
    expect(building).not.toBe(done);
  });

  it('park lots build with finite geometry', () => {
    const w = createShowcaseMetropolis();
    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    let park: { x: number; y: number } | null = null;
    for (let y = 40; y < 200 && !park; y++)
      for (let x = 40; x < 200 && !park; x++) if (w.tiles[y][x].structure === 'park') park = { x, y };
    expect(park).not.toBeNull();
    const cx = Math.floor(park!.x / 16), cy = Math.floor(park!.y / 16);
    const batches = { solid: new GeoBatch(), emissive: new GeoBatch(), glass: new GeoBatch(), metal: new GeoBatch(), ground: new GeoBatch(), water: new GeoBatch() };
    buildBuildingsChunk({ state: w, tiles: w.tiles, mesh, x0: cx * 16, y0: cy * 16, x1: cx * 16 + 16, y1: cy * 16 + 16, season: 'Summer', batches } as never);
    expect(batches.solid.vertexCount).toBeGreaterThan(0);
    for (let i = 0; i < batches.solid.pos.length; i++) expect(Number.isFinite(batches.solid.pos[i])).toBe(true);
  });
});
