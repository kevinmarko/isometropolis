import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLOW_COOL, GLOW_DIM, GLOW_WARM, StreetGlowLayer, collectStreetGlowInto, streetGlowColor } from '../render3d/streetGlow.ts';
import { HeadlightPool, MAX_HEADLIGHT_POOLS } from '../render3d/dynamic/headlightPools.ts';
import { emitVehicleLights } from '../render3d/dynamic/traffic.ts';
import { VEHICLE_LIGHTS } from '../render3d/dynamic/vehicleLights.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import type { Tile } from '../types.ts';

function grid(w: number, h: number): Tile[][] {
  return Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => ({ x, y, structure: 'none', powered: true }) as unknown as Tile)
  );
}
const road = (t: Tile, style: Tile['roadStyle'] = 'street'): void => {
  t.structure = 'road';
  t.roadStyle = style;
};
const flat = (): number => 0.5;

describe('night street wash', () => {
  it('leaves dirt tracks dark', () => {
    const tiles = grid(1, 1);
    road(tiles[0][0], 'dirt');
    expect(streetGlowColor(tiles[0][0])).toBe(-1);
  });

  it('lays one wash per powered street tile and none on lots or unpowered streets', () => {
    const tiles = grid(6, 3);
    road(tiles[1][1]);
    road(tiles[1][2], 'highway');
    road(tiles[1][3], 'cobble');
    road(tiles[1][4]);
    tiles[1][4].powered = false;
    const soa = collectStreetGlowInto(tiles, flat, null);
    expect(soa.count).toBe(3);
    expect(Array.from(soa.x.slice(0, 3))).toEqual([1.5, 2.5, 3.5]);
    expect(streetGlowColor(tiles[0][0])).toBe(-1);
    expect(streetGlowColor(tiles[1][4])).toBe(-1);
  });

  it('opens only the sides that join another road, so the light stays on the street', () => {
    const tiles = grid(3, 3);
    road(tiles[1][0]);
    road(tiles[1][1]);
    road(tiles[0][1]);
    const soa = collectStreetGlowInto(tiles, flat, null);
    const i = Array.from({ length: soa.count }, (_, k) => k).find((k) => soa.x[k] === 1.5 && soa.z[k] === 1.5)!;
    expect(soa.open[i]).toBe(1 | 8); // north and west
  });

  it('stays much dimmer than a lamp so overlapping light cannot become a bright blanket', () => {
    for (const c of [GLOW_WARM, GLOW_COOL, GLOW_DIM]) expect(Math.max(...c)).toBeLessThan(0.08);
    expect(GLOW_WARM[0]).toBeGreaterThan(GLOW_WARM[2] * 2);
  });

  it('covers the showcase city streets with one instanced mesh', () => {
    const state = createShowcaseMetropolis();
    const layer = new StreetGlowLayer({ value: 1 });
    layer.rebuild(state.tiles, flat);
    const streets = state.tiles.flat().filter((t) => streetGlowColor(t) >= 0).length;
    expect(streets).toBeGreaterThan(100);
    expect(layer.count).toBe(streets);
    expect((layer.mesh.geometry.index?.count ?? 0) / 3).toBe(2);
    layer.dispose();
  });

  it('rebuilds only when streets, power or terrain change', () => {
    const tiles = grid(4, 3);
    road(tiles[1][1]);
    const layer = new StreetGlowLayer({ value: 1 });
    expect(layer.rebuild(tiles, flat)).toBe(true);
    tiles[0][3].structure = 'market'; // a new building away from the street
    expect(layer.rebuild(tiles, flat)).toBe(false);
    road(tiles[1][2]);
    expect(layer.rebuild(tiles, flat)).toBe(true);
    expect(layer.count).toBe(2);
    tiles[1][2].powered = false;
    expect(layer.rebuild(tiles, flat)).toBe(true);
    expect(layer.count).toBe(1);
    layer.dispose();
  });
});

describe('headlight ground pools', () => {
  it('points along the heading, ahead of the car, and only shows at night', () => {
    const root = new THREE.Group();
    const pool = new HeadlightPool(root);
    pool.add(10, 1, 20, 1, 0, 0, 0); // heading +x
    pool.commit(0);
    expect(pool.mesh.visible).toBe(false);
    pool.commit(1);
    expect(pool.mesh.visible).toBe(true);
    expect(pool.mesh.count).toBe(1);
    const m = new THREE.Matrix4();
    pool.mesh.getMatrixAt(0, m);
    const p = new THREE.Vector3().setFromMatrixPosition(m);
    expect(p.x).toBeGreaterThan(10);
    expect(p.z).toBeCloseTo(20, 6);
    expect(p.y).toBeGreaterThan(1);
    const fwd = new THREE.Vector3(0, 0, 1).transformDirection(m);
    expect(fwd.x).toBeCloseTo(1, 6);
    expect(m.determinant()).toBeGreaterThan(0); // quad still faces up
    pool.reset();
    for (let i = 0; i < MAX_HEADLIGHT_POOLS + 20; i++) pool.add(i, 0, 0, 0, 0, 1, 0);
    expect(pool.count).toBe(MAX_HEADLIGHT_POOLS);
    pool.dispose();
    expect(root.children.length).toBe(0);
  });

  it('makes car lamps bigger at night, leaves the day brake lamps alone, and lights the road once per car', () => {
    const run = (nightFactor: number): { sizes: number[]; pools: number } => {
      const sizes: number[] = [];
      let pools = 0;
      const em: DynamicEmitter = {
        emitVehicle() {},
        emitWake() {},
        emitTrailFromPoints() {},
        emitLight: (_x, _y, _z, _r, _g, _b, size) => sizes.push(size),
        emitHeadlightPool: () => pools++,
      };
      emitVehicleLights(em, { brakeHold: 0.2, signalPhase: 0 }, VEHICLE_LIGHTS.sedan!, 0, 0, 0, 0, 0, 1, 0, 1, nightFactor);
      return { sizes, pools };
    };
    const day = run(0);
    const night = run(1);
    expect(day.pools).toBe(0);
    expect(day.sizes).toEqual([0.02, 0.02]);
    expect(night.pools).toBe(1);
    expect(night.sizes.length).toBe(4);
    expect(Math.min(...night.sizes)).toBeGreaterThan(0.03);
  });
});
