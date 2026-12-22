import { describe, expect, it } from 'vitest';
import { getEmissiveMaterial, getGlassMaterial, getHourUniform, windowOffFraction } from '../render3d/materials3d.ts';
import { computeDayPhaseWeights, computeLightingRig } from '../render/lighting.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { groundHeightAt } from '../render3d/coords3d.ts';
import {
  LAMP_COOL,
  LAMP_OIL,
  LAMP_WARM,
  LAMP_WARM_SOFT,
  MAX_LAMP_POOLS,
  Renderer3D,
  collectLampPoolPlacements,
  computeEnvironmentLighting,
} from '../render3d/renderer3d.ts';
import { MAP_SIZE, Tile } from '../types.ts';
import { getNightModifiers } from '../sim/seasons.ts';
import type { ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { GeoBatch, windowCellKey } from '../render3d/geoKit.ts';
import { Frame, rowYs, windowRows } from '../render3d/buildings/kit.ts';
import {
  emitCanalTile,
  emitRoundaboutTile,
  emitSurfaceRoadTile,
  emitTollBoothTile,
} from '../render3d/roads/surfaceRoads.ts';
import { emitTunnelPortalTile } from '../render3d/roads/tunnelsRail.ts';
import { getDynamicVehicleMaterial, getNightTrailMaterial } from '../render3d/dynamic/materials.ts';
import { NightTrailPool } from '../render3d/dynamic/trails.ts';
import * as THREE from 'three';

describe('night window schedule', () => {
  it('residential windows stay on until late evening, dim after 23:00, recover by ~04:00', () => {
    expect(windowOffFraction(21, false)).toBe(0);
    expect(windowOffFraction(22.5, false)).toBe(0);
    expect(windowOffFraction(1.5, false)).toBeGreaterThan(0.6);
    expect(windowOffFraction(4.5, false)).toBeLessThan(0.05);
    expect(windowOffFraction(0, false)).toBeGreaterThan(windowOffFraction(23, false));
  });
  it('offices switch off in the evening but a few stay lit', () => {
    expect(windowOffFraction(14, true)).toBe(0);
    expect(windowOffFraction(22, true)).toBeGreaterThan(0.6);
    expect(windowOffFraction(2, true)).toBeLessThan(1);
    expect(windowOffFraction(2, true)).toBeGreaterThan(0.85);
    expect(windowOffFraction(7, true)).toBeLessThan(0.05);
  });
  it('patches the shader with the schedule (aEmis + per-face aWinCell only)', () => {
    for (const mat of [getEmissiveMaterial(), getGlassMaterial()]) {
      const shader = { uniforms: {} as Record<string, unknown>, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\nvec3 totalEmissiveRadiance = emissive;' };
      (mat.onBeforeCompile as unknown as (s: typeof shader, r: THREE.WebGLRenderer) => void)(shader, null as never);
      expect(shader.uniforms.uHour).toBeDefined();
      expect(shader.fragmentShader).toContain('winOffFrac');
      expect(shader.vertexShader).toContain('flat varying float vWPosCell');
      expect(shader.fragmentShader).toContain('flat varying float vWPosCell');
      expect(shader.fragmentShader).not.toMatch(/\bvWPos\b/);
      expect(shader.vertexShader.match(/attribute /g)?.length).toBe(2);
    }
  });
});

function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function maxRgbDelta(a: string, b: string): number {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return Math.max(Math.abs(ca[0] - cb[0]), Math.abs(ca[1] - cb[1]), Math.abs(ca[2] - cb[2]));
}

function makeFlatGrid(elev = 1): Tile[][] {
  const rows: Tile[][] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < MAP_SIZE; x++) {
      row.push({
        x,
        y,
        elevation: elev,
        terrain: elev === 0 ? 'water' : 'grass',
        structure: 'none',
        zone: 'none',
        level: 1,
        variant: 0,
        zoneDensity: 1,
        structureEra: 1,
        buildProgress: 100,
        powered: true,
        hp: 100,
        maxHp: 100,
        onFire: 0,
        plagueTimer: 0,
      } as unknown as Tile);
    }
    rows.push(row);
  }
  return rows;
}

describe('time-of-day environment lighting curves & quality tiers', () => {
  it('produces distinct, AD-aligned parameters for day, dawn, golden dusk, twilight, and night', () => {
    const day = computeEnvironmentLighting(0.45, 'Summer', 'high');
    const dawn = computeEnvironmentLighting(0.18, 'Summer', 'high');
    const dusk = computeEnvironmentLighting(0.72, 'Summer', 'high');
    const twilight = computeEnvironmentLighting(0.78, 'Summer', 'high');
    const night = computeEnvironmentLighting(0.95, 'Summer', 'high');
    const midnight = computeEnvironmentLighting(0.0, 'Summer', 'high');

    expect(day.phase).toBe('daylight');
    expect(day.weights.daylight).toBe(1);
    expect(day.sunIntensity).toBeCloseTo(3.0, 2);
    expect(day.nightAmbientIntensity).toBe(0);
    expect(day.grade.uLift).toBe(0);
    expect(day.bloom.enabled).toBe(false);

    expect(dawn.phase).toBe('dawn');
    expect(dawn.weights.dawn).toBeGreaterThan(0.9);
    expect(dawn.sunSweep).toBeLessThan(-0.1);
    expect(dawn.sunColor).not.toBe(dusk.sunColor);

    // AD R3 L2: golden hour at 0.72 is strong (~0.8+), long shadows (~3x -> elev ~ 0.32), not crushed by Purkinje
    expect(dusk.phase).toBe('golden_hour');
    expect(dusk.weights.golden).toBeGreaterThan(0.78);
    expect(dusk.grade.uGold).toBeGreaterThan(0.78);
    expect(dusk.grade.uNight).toBeLessThan(0.05);
    expect(dusk.sunElevation).toBeLessThanOrEqual(0.35);
    expect(dusk.sunSweep).toBeGreaterThan(0.1);
    const [sr, , sb] = hexToRgb(dusk.sunColor);
    expect(sr).toBeGreaterThan(sb + 60);
    expect(dusk.grade.uHighAmt).toBeGreaterThanOrEqual(0.1);
    expect(dusk.sunIntensity).toBeGreaterThan(2.5);

    // Pink/violet twilight at 0.78..0.80
    expect(twilight.phase).toBe('twilight');
    expect(twilight.weights.twilight).toBeGreaterThan(0.9);
    const [tr, tg, tb] = hexToRgb(twilight.skyHorizonColor);
    expect(tr).toBeGreaterThan(tg + 30);
    expect(tb).toBeGreaterThan(tg + 15);
    expect(twilight.skyHorizonColor).not.toBe(dusk.skyHorizonColor);
    expect(twilight.skyHorizonColor).not.toBe(night.skyHorizonColor);
    const rigTw = computeLightingRig(0.78, 'Summer');
    expect(rigTw.skyBot).toBe('#5E3B6E');

    // AD R3 L1: balanced deep navy night
    for (const n of [night, midnight]) {
      expect(n.phase).toBe('night');
      expect(n.nightFactor).toBe(1);
      expect(n.nightAmbientColor).toBe('#2c4a80');
      expect(n.nightAmbientIntensity).toBeCloseTo(0.28, 2);
      expect(n.sunIntensity).toBeCloseTo(0.55, 2);
      expect(n.sunColor).toBe('#8fb0ff');
      expect(n.grade.uLift).toBeCloseTo(0.025, 3);
      expect(n.grade.uShadowTint).toBe('#1a2c50');
      expect(n.exposure).toBeCloseTo(1.02, 2);
      expect(n.bloom.enabled).toBe(true);
      expect(n.bloom.strength).toBeCloseTo(0.55, 2);
    }
  });

  it('is continuous across [0, 1) and across midnight wraparound 0.999 -> 0.001 with zero pops', () => {
    const N = 500;
    const samples = Array.from({ length: N }, (_, i) => computeEnvironmentLighting(i / N, 'Summer', 'high'));
    for (let i = 0; i < N; i++) {
      const a = samples[i];
      const b = samples[(i + 1) % N];
      const dirDelta = Math.hypot(
        a.sunDirection[0] - b.sunDirection[0],
        a.sunDirection[1] - b.sunDirection[1],
        a.sunDirection[2] - b.sunDirection[2]
      );
      expect(dirDelta).toBeLessThan(0.02);
      expect(Math.abs(a.sunElevation - b.sunElevation)).toBeLessThan(0.02);
      expect(Math.abs(a.sunIntensity - b.sunIntensity)).toBeLessThan(0.15);
      expect(Math.abs(a.hemiIntensity - b.hemiIntensity)).toBeLessThan(0.02);
      expect(Math.abs(a.nightAmbientIntensity - b.nightAmbientIntensity)).toBeLessThan(0.03);
      expect(Math.abs(a.fogNear - b.fogNear)).toBeLessThan(2.5);
      expect(Math.abs(a.fogFar - b.fogFar)).toBeLessThan(12);
      expect(Math.abs(a.exposure - b.exposure)).toBeLessThan(0.02);
      expect(Math.abs(a.bloom.strength - b.bloom.strength)).toBeLessThan(0.03);
      expect(Math.abs(a.grade.uLift - b.grade.uLift)).toBeLessThan(0.01);
      expect(Math.abs(a.grade.uGold - b.grade.uGold)).toBeLessThan(0.05);
      expect(Math.abs(a.grade.uNight - b.grade.uNight)).toBeLessThan(0.05);
      expect(Math.abs(a.lampPoolVisFade - b.lampPoolVisFade)).toBeLessThan(0.26);
      expect(maxRgbDelta(a.skyHorizonColor, b.skyHorizonColor)).toBeLessThan(16);
      expect(maxRgbDelta(a.skyTopColor, b.skyTopColor)).toBeLessThan(16);
      expect(maxRgbDelta(a.fogColor, b.fogColor)).toBeLessThan(16);
      if (a.bloom.enabled !== b.bloom.enabled) {
        expect(Math.max(a.bloom.strength, b.bloom.strength)).toBeLessThan(0.01);
      }
    }

    const preMid = computeEnvironmentLighting(0.999, 'Summer', 'high');
    const postMid = computeEnvironmentLighting(0.001, 'Summer', 'high');
    expect(preMid.sunDirection).toEqual(postMid.sunDirection);
    expect(preMid.sunIntensity).toBeCloseTo(postMid.sunIntensity, 6);
    expect(preMid.skyTopColor).toBe(postMid.skyTopColor);
    const wPre = computeDayPhaseWeights(0.999);
    const wPost = computeDayPhaseWeights(0.001);
    expect(wPre.nightVis).toBe(1);
    expect(wPost.nightVis).toBe(1);
  });

  it('maintains distinct, legible lighting phases on low quality without bloom', () => {
    const times = [0.18, 0.45, 0.72, 0.78, 0.95];
    const states = times.map((t) => computeEnvironmentLighting(t, 'Summer', 'low'));
    for (const s of states) {
      expect(s.bloom.enabled).toBe(false);
      expect(s.bloom.strength).toBe(0);
    }
    const [dawn, day, dusk, twilight, night] = states;
    expect(new Set([dawn.skyHorizonColor, day.skyHorizonColor, dusk.skyHorizonColor, twilight.skyHorizonColor, night.skyHorizonColor]).size).toBe(5);
    expect(night.nightAmbientIntensity).toBeGreaterThanOrEqual(0.32);
    expect(night.hemiIntensity).toBeGreaterThanOrEqual(0.42);
  });
});

describe('instanced lamp pool coverage & truncation resilience', () => {
  it('covers road styles, odd streets, bridges, drawbridges, ramps, plazas, civic lots, and suppresses dark lots', () => {
    const tiles = makeFlatGrid(1);
    const mesh = new TerrainMeshCache();

    // Surface roads
    tiles[10][10].structure = 'road';
    tiles[10][10].roadStyle = 'cobble'; // 2 pools
    tiles[10][11].structure = 'road';
    tiles[10][11].roadStyle = 'street'; // odd (11+10=21) -> Tier 2 soft warm
    tiles[10][12].structure = 'road';
    tiles[10][12].roadStyle = 'street'; // even (12+10=22) -> Tier 1 warm
    tiles[10][13].structure = 'road';
    tiles[10][13].roadStyle = 'highway'; // odd (23) -> 0
    tiles[10][14].structure = 'road';
    tiles[10][14].roadStyle = 'highway'; // even (24) -> cool pool
    tiles[10][15].structure = 'toll_booth'; // cool pool

    // Highway ramp & elevated highway
    tiles[12][10].structure = 'highway_ramp';
    tiles[12][10].elevatedDeck = { kind: 'highway', isRamp: true, rampConnectDir: 2 };

    // Stone arch bridge over water
    tiles[14][10].terrain = 'water';
    tiles[14][10].elevation = 0;
    tiles[14][10].structure = 'bridge';
    tiles[14][10].bridgeKind = 'stone_arch';

    // Closed vs open drawbridge
    tiles[16][10].terrain = 'water';
    tiles[16][10].elevation = 0;
    tiles[16][10].structure = 'drawbridge';
    tiles[16][11].terrain = 'water';
    tiles[16][11].elevation = 0;
    tiles[16][11].structure = 'drawbridge';
    tiles[16][12].terrain = 'water';
    tiles[16][12].elevation = 0;
    tiles[16][12].structure = 'drawbridge';

    // Commercial plazas & newer civic lots (plus 2x2 primary-only museum)
    tiles[18][10].structure = 'emporium';
    tiles[18][12].structure = 'courthouse';
    tiles[18][14].structure = 'service_plaza';
    tiles[18][16].structure = 'amphitheater';
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        tiles[20 + dy][10 + dx].structure = 'museum';
        tiles[20 + dy][10 + dx].multiTileOrigin = { x: 10, y: 20 };
        tiles[20 + dy][10 + dx].multiTileSize = { w: 2, h: 2 };
      }
    }

    // Dark lots (must emit 0)
    tiles[22][10].structure = 'market';
    tiles[22][10].powered = false;
    tiles[22][12].structure = 'tavern';
    tiles[22][12].missingUtility = 'road';
    tiles[22][14].structure = 'bank';
    tiles[22][14].buildProgress = 50;
    tiles[22][16].structure = 'cathedral';
    tiles[22][16].hp = 10;
    tiles[22][16].maxHp = 100;

    mesh.rebuildIfNeeded(tiles, 1);
    const res = collectLampPoolPlacements(tiles, mesh);

    const near = (x: number, z: number, eps = 0.6) =>
      res.pools.filter((p) => Math.abs(p.x - x) < eps && Math.abs(p.z - z) < eps);

    expect(near(10.5, 10.5).length).toBe(2); // cobble
    expect(near(11.82, 10.82, 0.1)[0]?.color).toEqual(LAMP_WARM_SOFT); // odd street
    expect(near(12.18, 10.18, 0.1)[0]?.color).toEqual(LAMP_WARM); // even street
    expect(near(14.5, 10.5, 0.2)[0]?.color).toEqual(LAMP_COOL); // highway
    expect(near(15.5, 10.5, 0.2)[0]?.color).toEqual(LAMP_COOL); // toll_booth

    const rampPool = near(10.5, 12.5, 0.2)[0];
    expect(rampPool).toBeDefined();
    expect(rampPool.color).toEqual(LAMP_COOL);
    expect(rampPool.y).toBeGreaterThan(groundHeightAt(mesh, tiles, 10.5, 12.5) + 0.1);

    const bridgePool = near(10.5, 14.5, 0.2)[0];
    expect(bridgePool).toBeDefined();
    expect(bridgePool.y).toBeGreaterThan(groundHeightAt(mesh, tiles, 10.5, 14.5) + 0.3);

    expect(near(11.5, 16.5, 0.2).length).toBe(1); // closed drawbridge middle leaf

    expect(near(10.5, 18.5, 0.2)[0]?.color).toEqual(LAMP_WARM); // emporium
    expect(near(12.5, 18.5, 0.2)[0]?.color).toEqual(LAMP_WARM); // courthouse
    expect(near(14.5, 18.5, 0.2)[0]?.color).toEqual(LAMP_COOL); // service_plaza
    expect(near(16.5, 18.5, 0.2)[0]?.color).toEqual(LAMP_WARM); // amphitheater
    expect(near(11.0, 21.0, 0.1).length).toBe(1); // 2x2 museum centered once

    expect(near(10.5, 22.5, 0.4).length).toBe(0);
    expect(near(12.5, 22.5, 0.4).length).toBe(0);
    expect(near(14.5, 22.5, 0.4).length).toBe(0);
    expect(near(16.5, 22.5, 0.4).length).toBe(0);

    // Opening drawbridge suppresses mid-span leaf pool while keeping operator ends
    tiles[16][10].drawbridgeOpen = true;
    tiles[16][11].drawbridgeOpen = true;
    tiles[16][12].drawbridgeOpen = true;
    const openRes = collectLampPoolPlacements(tiles, mesh);
    expect(openRes.pools.filter((p) => Math.abs(p.x - 11.5) < 0.2 && Math.abs(p.z - 16.5) < 0.2).length).toBe(0);
    expect(openRes.pools.filter((p) => Math.abs(p.x - 10.5) < 0.2 && Math.abs(p.z - 16.5) < 0.2).length).toBe(1);
  });

  it('turns off electric street lights & pools when unpowered while keeping dim oil lanterns on historic cobble/canals', () => {
    const tiles = makeFlatGrid(1);
    const mesh = new TerrainMeshCache();

    // Unpowered electric streets, highway, ramp, toll booth, and modern bridge -> 0 pools & 0 bulb emissives
    const darkRoads: Array<[number, number, string, string?]> = [
      [10, 10, 'road', 'street'],
      [11, 10, 'road', 'street'],
      [12, 10, 'road', 'one_way'],
      [14, 10, 'road', 'tree_avenue'],
      [15, 10, 'road', 'avenue_4lane'],
      [16, 10, 'road', 'highway'],
      [18, 10, 'toll_booth', 'street'],
    ];
    for (const [x, y, st, rs] of darkRoads) {
      tiles[y][x].structure = st as Tile['structure'];
      if (rs) tiles[y][x].roadStyle = rs as Tile['roadStyle'];
      tiles[y][x].powered = false;
    }
    tiles[12][10].structure = 'highway_ramp';
    tiles[12][10].elevatedDeck = { kind: 'highway', isRamp: true, rampConnectDir: 2 };
    tiles[12][10].powered = false;

    // Unpowered historic cobble (even tile) & canal -> dim oil-lamp pool (LAMP_OIL), never bright LAMP_WARM
    tiles[14][10].structure = 'road';
    tiles[14][10].roadStyle = 'cobble';
    tiles[14][10].powered = false;
    tiles[14][12].structure = 'canal';
    tiles[14][12].powered = false;

    mesh.rebuildIfNeeded(tiles, 1);
    const res = collectLampPoolPlacements(tiles, mesh);
    const near = (x: number, z: number, eps = 0.6) =>
      res.pools.filter((p) => Math.abs(p.x - x) < eps && Math.abs(p.z - z) < eps);

    // Zero pools on every unpowered electric road/highway/ramp/toll booth
    for (const [x, y] of darkRoads) {
      expect(near(x + 0.5, y + 0.5, 0.5).length, `unpowered electric (${x},${y})`).toBe(0);
    }
    expect(near(10.5, 12.5, 0.5).length).toBe(0);

    // Historic cobble & canal emit dim oil-lamp pools (LAMP_OIL)
    const cobbleOil = near(10.5, 14.5, 0.6);
    expect(cobbleOil.length).toBe(1);
    expect(cobbleOil[0].color).toBe(LAMP_OIL);
    expect(LAMP_OIL[0]).toBeLessThan(LAMP_WARM[0] * 0.5);

    const canalOil = near(12.5, 14.5, 0.6);
    expect(canalOil.length).toBe(1);
    expect(canalOil[0].color).toBe(LAMP_OIL);

    // 3D road geometry: unpowered electric street emits 0 emissive lamp bulbs; unpowered cobble emits oil-lamp e=2.48
    const mkCtx = (x0: number, y0: number) => ({
      state: {} as never,
      tiles,
      mesh,
      x0,
      y0,
      x1: x0 + 1,
      y1: y0 + 1,
      season: 'Summer' as const,
      batches: {
        solid: new GeoBatch(),
        emissive: new GeoBatch(),
        glass: new GeoBatch(),
        metal: new GeoBatch(),
        ground: new GeoBatch(),
        water: new GeoBatch(),
      },
    });
    const ctxElec = mkCtx(10, 10);
    emitSurfaceRoadTile(ctxElec, 10, 10, tiles[10][10]);
    expect(ctxElec.batches.emissive.emis.filter((v) => v > 0.001).length).toBe(0);

    const ctxCobble = mkCtx(10, 14);
    emitSurfaceRoadTile(ctxCobble, 10, 14, tiles[14][10]);
    const cobbleEmis = ctxCobble.batches.emissive.emis.filter((v) => v > 0.001);
    expect(cobbleEmis.length).toBeGreaterThan(0);
    expect(cobbleEmis.every((v) => Math.abs(v - 2.48) < 0.01)).toBe(true);
  });

  it('caps cleanly at MAX_LAMP_POOLS >= 12288 and avoids southern district blackout on dense 256x256 maps', () => {
    expect(MAX_LAMP_POOLS).toBeGreaterThanOrEqual(12288);
    const tiles = makeFlatGrid(1);
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        tiles[y][x].structure = 'road';
        tiles[y][x].roadStyle = 'street';
      }
    }
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);

    const res = collectLampPoolPlacements(tiles, mesh, MAX_LAMP_POOLS);
    expect(res.truncated).toBe(true);
    expect(res.pools.length).toBe(MAX_LAMP_POOLS);

    const north = res.pools.filter((p) => p.z < 64).length;
    const south = res.pools.filter((p) => p.z >= 192).length;
    expect(north).toBeGreaterThan(MAX_LAMP_POOLS * 0.2);
    expect(south).toBeGreaterThan(MAX_LAMP_POOLS * 0.2);
    expect(Math.abs(north - south)).toBeLessThan(20);

    for (const badMax of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const badRes = collectLampPoolPlacements(tiles, mesh, badMax);
      expect(badRes.truncated).toBe(true);
      expect(badRes.pools.length).toBe(MAX_LAMP_POOLS);
    }
  });

  it('sanitizes non-finite dayTime across computeEnvironmentLighting and Renderer3D.updateLighting', () => {
    const mock = {
      quality: 'high',
      _sunFwd: new THREE.Vector3(),
      _sunRight: new THREE.Vector3(),
      _sunUp: new THREE.Vector3(),
      sun: {
        target: new THREE.Object3D(),
        position: new THREE.Vector3(),
        updateMatrixWorld: () => {},
        color: new THREE.Color(),
        intensity: 1,
      },
      hemi: { color: new THREE.Color(), groundColor: new THREE.Color(), intensity: 1 },
      nightAmbient: { color: new THREE.Color(), intensity: 0 },
      scene: { environmentIntensity: 0.2 },
      renderer: { toneMappingExposure: 1 },
      _cA: new THREE.Color(),
      _cB: new THREE.Color(),
      _cC: new THREE.Color(),
      updateSkyTexture: () => {},
      fog: { color: new THREE.Color(), near: 1, far: 100 },
      grade: null,
      bloom: null,
      applyPostFxEnv: (Renderer3D.prototype as unknown as { applyPostFxEnv: (env: unknown) => void }).applyPostFxEnv,
      lastLighting: null,
    };
    const updateLighting = (
      Renderer3D.prototype as unknown as {
        updateLighting: (
          dayTime: number,
          season: 'Summer',
          target: THREE.Vector3,
          rot: number,
          halfH: number
        ) => number;
      }
    ).updateLighting;

    for (const badDayTime of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const env = computeEnvironmentLighting(badDayTime, 'Summer', 'high');
      expect(Number.isFinite(env.dayTime)).toBe(true);
      expect(env.dayTime).toBeCloseTo(0.35, 10);
      expect(env.mod).toBeCloseTo(0.35, 10);
      expect(Number.isFinite(env.nightFactor)).toBe(true);
      expect(env.sunDirection.every(Number.isFinite)).toBe(true);
      expect(Number.isFinite(env.sunElevation)).toBe(true);
      expect(Number.isFinite(env.sunIntensity)).toBe(true);
      expect(Number.isFinite(env.hemiIntensity)).toBe(true);
      expect(Number.isFinite(env.nightAmbientIntensity)).toBe(true);
      expect(Number.isFinite(env.exposure)).toBe(true);
      expect(Number.isFinite(env.grade.uLift)).toBe(true);
      expect(Number.isFinite(env.grade.uNight)).toBe(true);
      expect(Number.isFinite(env.grade.uGold)).toBe(true);
      expect(Number.isFinite(env.bloom.strength)).toBe(true);
      expect(Number.isFinite(env.lampPoolVisFade)).toBe(true);

      const nf = updateLighting.call(mock, badDayTime, 'Summer', new THREE.Vector3(), 0, 26);
      expect(Number.isFinite(nf)).toBe(true);
      expect(Number.isFinite(getHourUniform().value)).toBe(true);
      expect(getHourUniform().value).toBeCloseTo(0.35 * 24, 5);
    }

    updateLighting.call(mock, 0.72, 'Summer', new THREE.Vector3(), 0, 26);
    expect(getHourUniform().value).toBeCloseTo(0.72 * 24, 5);
  });

  it('suppresses open 1-tile and 2-tile drawbridge lamp pools and handles bridgeKind=drawbridge', () => {
    const setupSpan = (
      tiles: Tile[][],
      y: number,
      x0: number,
      len: number,
      structure: 'drawbridge' | 'bridge',
      open: boolean
    ) => {
      for (let i = 0; i < len; i++) {
        const t = tiles[y][x0 + i];
        t.terrain = 'water';
        t.elevation = 0;
        t.structure = structure;
        if (structure === 'bridge') t.bridgeKind = 'drawbridge';
        t.drawbridgeOpen = open;
      }
    };

    for (const structure of ['drawbridge', 'bridge'] as const) {
      const tiles = makeFlatGrid(1);
      setupSpan(tiles, 10, 10, 1, structure, false); // 1-tile closed
      setupSpan(tiles, 12, 10, 2, structure, false); // 2-tile closed
      setupSpan(tiles, 14, 10, 3, structure, false); // 3-tile closed

      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(tiles, 1);
      const closed = collectLampPoolPlacements(tiles, mesh);
      expect(closed.pools.filter((p) => Math.abs(p.z - 10.5) < 0.2).length).toBe(1);
      expect(closed.pools.filter((p) => Math.abs(p.z - 12.5) < 0.2).length).toBe(2);
      expect(closed.pools.filter((p) => Math.abs(p.z - 14.5) < 0.2).length).toBe(3);

      setupSpan(tiles, 10, 10, 1, structure, true); // 1-tile open -> 0 pools
      setupSpan(tiles, 12, 10, 2, structure, true); // 2-tile open -> 0 pools
      setupSpan(tiles, 14, 10, 3, structure, true); // 3-tile open -> 2 operator-end pools only

      const open = collectLampPoolPlacements(tiles, mesh);
      expect(open.pools.filter((p) => Math.abs(p.z - 10.5) < 0.2).length).toBe(0);
      expect(open.pools.filter((p) => Math.abs(p.z - 12.5) < 0.2).length).toBe(0);
      const span3 = open.pools.filter((p) => Math.abs(p.z - 14.5) < 0.2);
      expect(span3.length).toBe(2);
      expect(span3.some((p) => Math.abs(p.x - 10.5) < 0.2)).toBe(true);
      expect(span3.some((p) => Math.abs(p.x - 11.5) < 0.2)).toBe(false);
      expect(span3.some((p) => Math.abs(p.x - 12.5) < 0.2)).toBe(true);
    }
  });
});

function compilePatchEmissive(mat: THREE.MeshStandardMaterial) {
  const shader = {
    uniforms: {} as Record<string, unknown>,
    vertexShader: '#include <common>\n#include <begin_vertex>',
    fragmentShader: '#include <common>\nvec3 totalEmissiveRadiance = emissive;',
  };
  (mat.onBeforeCompile as unknown as (s: typeof shader, r: THREE.WebGLRenderer) => void)(shader, null as never);
  return shader;
}

function compileDynamicMat(mat: THREE.MeshStandardMaterial) {
  const shader = {
    uniforms: {} as Record<string, unknown>,
    vertexShader: '#include <common>\n#include <color_vertex>\n#include <beginnormal_vertex>\n#include <begin_vertex>',
    fragmentShader: '#include <common>\nvec3 totalEmissiveRadiance = emissive;',
  };
  (mat.onBeforeCompile as unknown as (s: typeof shader, r: THREE.WebGLRenderer) => void)(shader, null as never);
  return shader;
}

function sstepJs(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

describe('M4 emissive shader bands, infra isolation, window schedule & dynamic vehicles', () => {
  it('keeps two vertex attributes (aEmis + per-face aWinCell), avoids raw vWPos.y before winOffFrac, and hashes the XZ cell in hq', () => {
    for (const mat of [getEmissiveMaterial(), getGlassMaterial()]) {
      const shader = compilePatchEmissive(mat);
      expect(shader.vertexShader.match(/attribute /g)?.length).toBe(2);

      const runtime = shader.fragmentShader.slice(shader.fragmentShader.indexOf('vec3 totalEmissiveRadiance = emissive;'));
      const winMatch = runtime.match(/winOffFrac\s*\([^;]+;/);
      expect(winMatch).not.toBeNull();
      const scheduleBlock = runtime.slice(0, (winMatch?.index ?? 0) + winMatch![0].length);
      expect(/\bvWPos\.(?:[xz]*y)\b|\bvWPos\s*\[\s*1\s*\]/.test(scheduleBlock)).toBe(false);

      const hqLine = runtime.match(/vec2\s+hq\s*=[^;]+;/)?.[0] ?? '';
      expect(hqLine).toContain('vWPosCell');
      expect(hqLine).not.toMatch(/\bvWPos\b/);
    }
  });

  it('isolates infra & low fallback emissives from midnight winOffFrac and emits zero road/tunnel vertices in [0.12, 0.90)', () => {
    for (const mat of [getEmissiveMaterial(), getGlassMaterial()]) {
      const shader = compilePatchEmissive(mat);
      const runtime = shader.fragmentShader.slice(shader.fragmentShader.indexOf('vec3 totalEmissiveRadiance = emissive;'));
      const winIdx = runtime.indexOf('winOffFrac');
      const preWin = runtime.slice(0, winIdx);
      expect(preWin).toContain('vEmis >= 2.0 ? vEmis - 2.0 : vEmis');
      expect(preWin).toContain('if (vEmis >= 0.12 && vEmis < 0.9 && uNight > 0.0)');
    }

    const tiles = makeFlatGrid(2);
    // street
    tiles[10][10].structure = 'road';
    tiles[10][10].roadStyle = 'street';
    // bus_stop
    tiles[10][11].structure = 'road';
    tiles[10][11].roadStyle = 'street';
    tiles[10][11].hasBusStop = true;
    tiles[10][11].manualStopKind = 'bus';
    // subway
    tiles[10][12].structure = 'road';
    tiles[10][12].roadStyle = 'street';
    tiles[10][12].hasSubwayStation = true;
    // cobble
    tiles[10][13].structure = 'road';
    tiles[10][13].roadStyle = 'cobble';
    // canal
    tiles[10][14].structure = 'canal';
    // roundabout
    tiles[10][15].structure = 'roundabout';
    tiles[10][15].roadStyle = 'cobble';
    // toll_booth
    tiles[10][16].structure = 'toll_booth';
    tiles[10][16].roadStyle = 'street';
    // tunnel_portal
    tiles[10][17].structure = 'road';
    tiles[10][17].roadStyle = 'highway';
    tiles[10][17].isTunnel = true;
    tiles[10][17].tunnelTube = {
      kind: 'road',
      groupId: 12,
      axis: 'EW',
      roadStyle: 'highway',
      roadDir: 2,
      ownerCivId: 1,
      isPortal: true,
      portalDir: 2,
    };

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);

    const batches = {
      solid: new GeoBatch(),
      emissive: new GeoBatch(),
      glass: new GeoBatch(),
      metal: new GeoBatch(),
      ground: new GeoBatch(),
      water: new GeoBatch(),
    };
    const ctx: ChunkBuildContext = {
      state: {} as never,
      tiles,
      mesh,
      x0: 10,
      y0: 10,
      x1: 18,
      y1: 11,
      season: 'Summer',
      batches,
    };

    emitSurfaceRoadTile(ctx, 10, 10, tiles[10][10]);
    emitSurfaceRoadTile(ctx, 11, 10, tiles[10][11]);
    emitSurfaceRoadTile(ctx, 12, 10, tiles[10][12]);
    emitSurfaceRoadTile(ctx, 13, 10, tiles[10][13]);
    emitCanalTile(ctx, 14, 10, tiles[10][14]);
    emitRoundaboutTile(ctx, 15, 10, tiles[10][15]);
    emitTollBoothTile(ctx, 16, 10, tiles[10][16]);
    emitTunnelPortalTile(ctx, 17, 10, tiles[10][17]);

    const emisVals = batches.emissive.emis.filter((e) => e > 0.001);
    const glassVals = batches.glass.emis.filter((e) => e > 0.001);
    expect(emisVals.length).toBeGreaterThan(0);
    expect(glassVals.length).toBeGreaterThan(0);

    for (const e of [...emisVals, ...glassVals]) {
      expect(e >= 0.12 && e < 0.9, `infra vertex e=${e} must bypass [0.12, 0.90)`).toBe(false);
    }
    // Verify 2.0-offset infra bands exist for low-intensity & tunnel/roundabout elements
    expect(emisVals.some((e) => e >= 2.02 && e <= 2.86)).toBe(true);
    expect(glassVals.some((e) => e >= 2.05 && e <= 2.5)).toBe(true);
  });

  it('encodes windowRows into disjoint office [0.12,0.23) vs residential/decorative [0.23,0.90) bands, warm=2.68, lit=0=>0', () => {
    const makeBatches = () => {
      const s = new GeoBatch().enableLod();
      const e = new GeoBatch().enableLod();
      const g = new GeoBatch().enableLod();
      const m = new GeoBatch().enableLod();
      return { s, e, g, m };
    };

    const resB = makeBatches();
    const resFrame = new Frame(resB, 10.5, 10.5, 2.0, 0);
    windowRows(resFrame, -0.4, -0.4, 0.4, 0.4, 0, rowYs(0.1, 4), 101, { lit: 1.0, office: false });
    const resEmis = [...resB.e.emis, ...(resB.e.lodNear?.emis ?? []), ...(resB.e.lodFar?.emis ?? [])].filter((v) => v > 0);
    expect(resEmis.length).toBeGreaterThan(0);
    for (const v of resEmis) {
      expect(v).toBeGreaterThanOrEqual(0.23);
      expect(v).toBeLessThan(0.9);
    }

    const offB = makeBatches();
    const offFrame = new Frame(offB, 12.5, 10.5, 0.4, 0);
    windowRows(offFrame, -0.4, -0.4, 0.4, 0.4, 0, rowYs(0.1, 6), 102, { lit: 1.0, office: true });
    const offEmis = [...offB.e.emis, ...(offB.e.lodNear?.emis ?? []), ...(offB.e.lodFar?.emis ?? [])].filter((v) => v > 0);
    expect(offEmis.length).toBeGreaterThan(0);
    for (const v of offEmis) {
      expect(v).toBeGreaterThanOrEqual(0.12);
      expect(v).toBeLessThan(0.23);
    }

    const warmB = makeBatches();
    const warmFrame = new Frame(warmB, 14.5, 10.5, 0.4, 0);
    windowRows(warmFrame, -0.4, -0.4, 0.4, 0.4, 0, rowYs(0.05, 1), 103, { lit: 1.0, warm: true, office: true });
    const warmEmis = [...warmB.e.emis, ...(warmB.e.lodNear?.emis ?? []), ...(warmB.e.lodFar?.emis ?? [])].filter((v) => v > 0);
    expect(warmEmis.length).toBeGreaterThan(0);
    expect(warmEmis.every((v) => Math.abs(v - 2.68) < 1e-4)).toBe(true);

    const darkB = makeBatches();
    const darkFrame = new Frame(darkB, 16.5, 10.5, 0.4, 0);
    windowRows(darkFrame, -0.4, -0.4, 0.4, 0.4, 0, rowYs(0.1, 3), 104, { lit: 0, office: false });
    const darkEmis = [...darkB.e.emis, ...(darkB.e.lodNear?.emis ?? []), ...(darkB.e.lodFar?.emis ?? [])];
    expect(darkEmis.every((v) => v === 0)).toBe(true);

    // Shader decodes narrowed [0.12, 0.23) office band via isOfficeBand without amplifying 0.25 / 0.30 decorative emitters
    for (const mat of [getEmissiveMaterial(), getGlassMaterial()]) {
      const shader = compilePatchEmissive(mat);
      const runtime = shader.fragmentShader.slice(shader.fragmentShader.indexOf('vec3 totalEmissiveRadiance = emissive;'));
      expect(runtime).toContain('step(0.23, vEmis)');
      expect(runtime).toContain('(vEmis - 0.12) * 10.0');
      expect(runtime).toContain('winOffFrac(hs, isOfficeBand)');

      const stepExpr = runtime.match(/float\s+isOfficeBand\s*=\s*([^;]+);/)?.[1] ?? '';
      const baseExpr = runtime.match(/float\s+baseE\s*=\s*([^;]+);/)?.[1] ?? '';
      const evalBand = (vEmis: number) => {
        const step = (edge: number, x: number) => (x < edge ? 0 : 1);
        const mix = (a: number, b: number, t: number) => a * (1 - t) + b * t;
        const isOfficeBand = Function('vEmis', 'step', `return ${stepExpr};`)(vEmis, step) as number;
        const baseE = Function('vEmis', 'isOfficeBand', 'mix', `return ${baseExpr};`)(vEmis, isOfficeBand, mix) as number;
        return { isOfficeBand, baseE };
      };

      expect(evalBand(0.18).isOfficeBand).toBe(1);
      expect(evalBand(0.18).baseE).toBeCloseTo(0.6, 5);
      expect(evalBand(0.203).isOfficeBand).toBe(1);
      expect(evalBand(0.203).baseE).toBeCloseTo(0.83, 5);

      // Decorative emitters (0.25, 0.30) and residential windows (0.60) must NOT be 2.5x amplified or flagged as office
      for (const dec of [0.25, 0.3, 0.6]) {
        const res = evalBand(dec);
        expect(res.isOfficeBand).toBe(0);
        expect(res.baseE).toBeCloseTo(dec, 6);
      }
    }
  });

  it('quantizes hq to the per-face tile cell (flat vWPosCell) so panes never split mid-quad, even across x/z lines', () => {
    for (const mat of [getEmissiveMaterial(), getGlassMaterial()]) {
      const shader = compilePatchEmissive(mat);
      const runtime = shader.fragmentShader.slice(shader.fragmentShader.indexOf('vec3 totalEmissiveRadiance = emissive;'));
      const hqLine = runtime.match(/vec2\s+hq\s*=[^;]+;/)?.[0] ?? '';
      expect(hqLine).toContain('vWPosCell');
      expect(shader.fragmentShader).toContain('flat varying float vWPosCell');

      const vecMatch = hqLine.match(/vec2\s*\((.+)\)\s*;/);
      expect(vecMatch).not.toBeNull();
      const exprBody = vecMatch![1];
      // (wx, wz): the window face's anchor; vWPosCell is constant over the face (geoKit fillWindowCells).
      const evalHq = (wx: number, wz: number): [number, number] => {
        const floor = Math.floor;
        const dot = (a: [number, number, number], b: [number, number, number]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        const vec2 = (x: number, y: number): [number, number] => [x, y];
        const vec3 = (x: number, y: number, z: number): [number, number, number] => [x, y, z];
        const vWPosCell = windowCellKey(wx, wz);
        const vColor = { rgb: [0.8, 0.7, 0.5] as [number, number, number] };
        const baseE = 0.6;
        return Function('floor', 'dot', 'vec2', 'vec3', 'vWPosCell', 'vColor', 'baseE', `return vec2(${exprBody});`)(
          floor,
          dot,
          vec2,
          vec3,
          vWPosCell,
          vColor,
          baseE
        ) as [number, number];
      };

      expect(evalHq(10.1, 10.1)).toEqual(evalHq(10.9, 10.9));
      expect(evalHq(10.5, 10.5)).not.toEqual(evalHq(11.5, 10.5));
      expect(evalHq(10.5, 10.5)).not.toEqual(evalHq(10.5, 11.5));
    }
  });

  it('activates dynamic vehicle dynNightOn smoothly at dusk/dawn while keeping iso-dyn-veh-v3 cache key', () => {
    const dynMat = getDynamicVehicleMaterial();
    expect(dynMat.customProgramCacheKey()).toBe('iso-dyn-veh-v3');
    const shader = compileDynamicMat(dynMat);
    const m = shader.fragmentShader.match(/float\s+dynNightOn\s*=\s*smoothstep\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*uNight\s*\)/);
    expect(m).not.toBeNull();
    const edge0 = Number(m![1]);
    const edge1 = Number(m![2]);

    expect(sstepJs(edge0, edge1, getNightModifiers(0.38).nightFactor)).toBe(0);
    expect(sstepJs(edge0, edge1, getNightModifiers(0.70).nightFactor)).toBeGreaterThan(0.05);
    expect(sstepJs(edge0, edge1, getNightModifiers(0.72).nightFactor)).toBeGreaterThan(0.35);
    expect(sstepJs(edge0, edge1, getNightModifiers(0.17).nightFactor)).toBeGreaterThan(0.4);
    expect(sstepJs(edge0, edge1, getNightModifiers(0.94).nightFactor)).toBe(1);
  });

  it('ramps NightTrailPool material opacity smoothly across nightFactor 0.15..0.45', () => {
    const parent = new THREE.Group();
    const pool = new NightTrailPool(parent);
    const pts = new Float32Array([0, 0.1, 0, 1, 0.1, 0]);
    const mat = getNightTrailMaterial();

    pool.reset();
    pool.addFromPoints(pts, 2, 1, 0.8, 0.4);
    pool.commit(0.1);
    expect(pool.mesh.visible).toBe(false);

    pool.reset();
    pool.addFromPoints(pts, 2, 1, 0.8, 0.4);
    pool.commit(0.22);
    expect(pool.mesh.visible).toBe(true);
    expect(mat.opacity).toBeGreaterThan(0);
    expect(mat.opacity).toBeLessThan(0.5);

    pool.reset();
    pool.addFromPoints(pts, 2, 1, 0.8, 0.4);
    pool.commit(0.94);
    expect(pool.mesh.visible).toBe(true);
    expect(mat.opacity).toBe(1);

    pool.dispose();
  });
});
