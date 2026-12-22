/**
 * Comprehensive unit tests for **2. 3D World, Living City & Audio Immersion**:
 *  1. Procedural World-Driven Soundscape & Weather/Event Audio (`audio.ts`)
 *  2. Telegraphed Disaster Atmosphere & Unified Wind (`weather3d.ts`, `smoke.ts`, `water3d.ts`)
 *  3. True 3D Tornadoes, Meteors & Miracles (`battleFxLogic.ts`, `worldFx3d.ts`)
 *  4. 3D Transport Visual Parity (`cyclists3d.ts`, `bulletTrains3d.ts`, `freightVehicles3d.ts`, `waterTaxis3d.ts`, `paths.ts`)
 *  5. Frozen Landmarks, Aviation Beacons, Summer Night Fireflies, Weather Cadence, Night Sky & Wet Signal Reflections
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { SoundEngine, computeWorldAmbienceTargets } from '../audio.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { MAP_SIZE, type TelegraphedDisaster, type TelegraphedDisasterKind, type TelegraphedDisasterStage, type Tile, type VisualEffect, type WeatherCell } from '../types.ts';
import { WorldState } from '../sim/engine.ts';
import { AVIATION_BEACON_EMIS, aviationBeaconPulse, getWeatherUniforms, setMaterialsWeather } from '../render3d/materials3d.ts';
import { fillWindowCells, windowCellKey } from '../render3d/geoKit.ts';
import { SMOKE_DRIFT, SMOKE_RISE, smokeOffset } from '../render3d/smoke.ts';
import { getWaterMaterial, getWaterWeather, setWaterSeaRise, setWaterWeather } from '../render3d/water3d.ts';
import { WATER_Y } from '../render3d/coords3d.ts';
import { sampleWorldHeight } from '../render3d/dynamic/paths.ts';
import { Weather3D, computeDisasterAtmosphere, type WeatherFrame } from '../render3d/fx/weather3d.ts';
import { drawnBy3D, drawnTornadoBy3D, drawnWorldFxBy3D, isWorldFx3D } from '../render3d/fx/battleFxLogic.ts';
import { WorldFx3D } from '../render3d/fx/worldFx3d.ts';
import { NightSky3D, computeSkyVisibility } from '../render3d/fx/nightSky3d.ts';
import { collectSeasonalEmitters } from '../render3d/fx/seasonalParticles3d.ts';
import { buildBikeLaneRoutes } from '../render3d/dynamic/cyclists3d.ts';
import { BulletTrains3D, bulletTrainSchedule } from '../render3d/dynamic/bulletTrains3d.ts';
import { FreightVehicles3D } from '../render3d/dynamic/freightVehicles3d.ts';
import { WaterTaxis3D } from '../render3d/dynamic/waterTaxis3d.ts';
import { pedestrianCadenceFactor } from '../render3d/dynamic/pedestrians.ts';
import { trafficWeatherCadence } from '../render3d/dynamic/traffic.ts';
import { HeadlightPool } from '../render3d/dynamic/headlightPools.ts';
import { KineticInfra3D } from '../render3d/dynamic/kineticInfra.ts';
import { LandmarksAnim3D } from '../render3d/dynamic/landmarksAnim.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';

function mkDisaster(kind: TelegraphedDisasterKind, stage: TelegraphedDisasterStage): TelegraphedDisaster {
  return {
    id: `${kind}-1`,
    kind,
    stage,
    targetCivId: 1,
    center: { x: 20, y: 20 },
    ticksRemainingInStage: 10,
    warningTicksTotal: 10,
    impactTicksTotal: 10,
    recoveryTicksTotal: 10,
    chosenResponse: 'none',
    responseCostGold: 0,
    startedTick: 0,
  };
}

function createCleanWorld(): WorldState {
  const w = new WorldState();
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = null;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.powered = true;
      t.missingUtility = 'none';
      t.buildProgress = 100;
      t.onFire = 0;
      t.vacantSince = undefined;
      t.hasBikeLane = false;
      t.roadStyle = undefined;
      t.parkStyle = undefined;
    }
  }
  w.weather = [];
  w.effects = [];
  w.units = [];
  w.transitLines = [];
  w.activeDisaster = null;
  w.season = 'Summer';
  w.markAllRenderDirty();
  return w;
}

function makeMockAudioContext(nowStart = 10) {
  let currentTime = nowStart;
  const createdOscs = 0;
  const makeParam = (initial = 0) => ({
    value: initial,
    setValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });
  const makeNode = () => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
  });
  const ctx = {
    state: 'running' as AudioContextState,
    sampleRate: 44100,
    get currentTime() {
      return currentTime;
    },
    set currentTime(v: number) {
      currentTime = v;
    },
    destination: {},
    createGain: vi.fn(() => ({ ...makeNode(), gain: makeParam(1) })),
    createBiquadFilter: vi.fn(() => ({ ...makeNode(), type: 'lowpass', frequency: makeParam(350), Q: makeParam(1) })),
    createOscillator: vi.fn(() => ({
      ...makeNode(),
      type: 'sine',
      frequency: makeParam(440),
      start: vi.fn(),
      stop: vi.fn(),
    })),
    createBuffer: vi.fn((_c: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    })),
    createBufferSource: vi.fn(() => ({
      ...makeNode(),
      buffer: null,
      loop: false,
      start: vi.fn(),
      stop: vi.fn(),
    })),
    resume: vi.fn(() => Promise.resolve()),
    _createdOscs: createdOscs,
  };
  return ctx;
}

function makeWeatherFrame(over: Partial<WeatherFrame> = {}): WeatherFrame {
  const camera = new THREE.OrthographicCamera(-10, 10, 6, -6, 1, 1000);
  camera.position.set(60 + 200, 200, 60 + 200);
  camera.lookAt(60, 0, 60);
  camera.updateMatrixWorld();
  return {
    camera,
    target: new THREE.Vector3(60, 0, 60),
    halfW: 14,
    halfH: 9,
    zoom: 1.2,
    dpr: 1,
    dayTime: 0.4,
    nightFactor: 0,
    timeSec: 1,
    season: 'Summer',
    weather: [],
    ...over,
  };
}

function createSpyEmitter() {
  const lights: Array<{ x: number; y: number; z: number; r: number; g: number; b: number; size: number }> = [];
  const trails: Array<{ count: number; r: number; g: number; b: number }> = [];
  const wakes: Array<{ x: number; z: number; y?: number }> = [];
  const signalRefs: Array<{ x: number; y: number; z: number; r: number; g: number; b: number }> = [];
  const emitter: DynamicEmitter = {
    emitVehicle: vi.fn(),
    emitWake: (x, z, _dx, _dz, _len, _w, _int, y) => {
      wakes.push({ x, z, y });
    },
    emitTrailFromPoints: (_pts, count, r, g, b) => {
      trails.push({ count, r, g, b });
    },
    emitLight: (x, y, z, r, g, b, size) => {
      lights.push({ x, y, z, r, g, b, size });
    },
    emitHeadlightPool: vi.fn(),
    emitEmergencyStrobePool: vi.fn(),
    emitSignalReflection: (x, y, z, _dx, _dz, r, g, b) => {
      signalRefs.push({ x, y, z, r, g, b });
    },
    emitContactShadow: vi.fn(),
  };
  return { emitter, lights, trails, wakes, signalRefs };
}

describe('1. Procedural World-Driven Soundscape & Weather/Event Audio', () => {
  it('computes rain, wind, earthquake, dawn birdsong, summer crickets, and zoom-gated cues deterministically', () => {
    const clearDay = computeWorldAmbienceTargets(1.2, 0.2, 0.3, {
      rain: 0,
      snow: 0,
      wind: 0.05,
      lightning: 0,
      dayTime: 0.5,
      nightFactor: 0,
      season: 'Summer',
      earthquake: 0,
      activeFireworks: false,
      activeEmergency: false,
      hasHarbor: false,
    });
    expect(clearDay.rainGain).toBe(0);
    expect(clearDay.windGain).toBe(0);
    expect(clearDay.quakeGain).toBe(0);
    expect(clearDay.birdsActive).toBe(false);
    expect(clearDay.cricketsActive).toBe(false);
    expect(clearDay.cuesZoomOk).toBe(true);

    const dawn = computeWorldAmbienceTargets(1.1, 0, 0.1, {
      rain: 0,
      snow: 0,
      wind: 0.1,
      lightning: 0,
      dayTime: 0.2,
      nightFactor: 0.2,
      season: 'Spring',
      earthquake: 0,
      activeFireworks: false,
      activeEmergency: false,
      hasHarbor: false,
    });
    expect(dawn.birdsActive).toBe(true);
    expect(dawn.cricketsActive).toBe(false);

    const summerNight = computeWorldAmbienceTargets(1.1, 0, 0.1, {
      rain: 0,
      snow: 0,
      wind: 0.1,
      lightning: 0,
      dayTime: 0.9,
      nightFactor: 0.85,
      season: 'Summer',
      earthquake: 0,
      activeFireworks: true,
      activeEmergency: false,
      hasHarbor: true,
    });
    expect(summerNight.cricketsActive).toBe(true);

    const stormQuake = computeWorldAmbienceTargets(0.5, 0.3, 0.4, {
      rain: 0.9,
      snow: 0,
      wind: 0.95,
      lightning: 0.8,
      dayTime: 0.5,
      nightFactor: 0.3,
      season: 'Autumn',
      earthquake: 0.85,
      activeFireworks: false,
      activeEmergency: true,
      hasHarbor: true,
    });
    expect(stormQuake.rainGain).toBeGreaterThan(0.015);
    expect(stormQuake.windGain).toBeGreaterThan(0.02);
    expect(stormQuake.windFreq).toBeGreaterThan(550);
    expect(stormQuake.quakeGain).toBeGreaterThan(0.05);
    expect(stormQuake.birdsActive).toBe(false);
    expect(stormQuake.cuesZoomOk).toBe(false); // zoom < 0.85 gates off subtle cues

    // Pause ducks/suppresses world transients & gates urban/winter dawn birdsong + crickets
    const pausedTargets = computeWorldAmbienceTargets(1.1, 0, 0.1, {
      rain: 0.9,
      snow: 0,
      wind: 0.9,
      lightning: 0.9,
      dayTime: 0.2,
      nightFactor: 0.2,
      season: 'Spring',
      earthquake: 0.8,
      activeFireworks: true,
      activeEmergency: true,
      hasHarbor: true,
      paused: true,
    });
    expect(pausedTargets.birdsActive).toBe(false);
    expect(pausedTargets.cricketsActive).toBe(false);
    expect(pausedTargets.cuesZoomOk).toBe(false);

    const urbanDawn = computeWorldAmbienceTargets(1.1, 0, 0.85, {
      rain: 0,
      snow: 0,
      wind: 0.05,
      lightning: 0,
      dayTime: 0.2,
      nightFactor: 0.2,
      season: 'Spring',
      earthquake: 0,
      activeFireworks: false,
      activeEmergency: false,
      hasHarbor: false,
    });
    expect(urbanDawn.birdsActive).toBe(false);
  });

  it('triggers lightning-synced rolling thunder with >= 2.8s cooldown under a mock AudioContext', () => {
    const mockCtx = makeMockAudioContext(10);
    const engine = new SoundEngine();
    (engine as unknown as { ctx: unknown }).ctx = mockCtx;

    engine.updateAmbience(1.2, 0.2, 0.3, {
      rain: 0.8,
      snow: 0,
      wind: 0.7,
      lightning: 0.65,
      dayTime: 0.5,
      nightFactor: 0.2,
      season: 'Summer',
      earthquake: 0,
      activeFireworks: false,
      activeEmergency: false,
      hasHarbor: false,
    });
    const afterFirstFlash = mockCtx.createBufferSource.mock.calls.length;
    expect(afterFirstFlash).toBeGreaterThanOrEqual(3); // ambience noise + rain + thunder burst

    // Another lightning strike 1.0s later (< 2.8s cooldown) should not spawn another thunder burst
    mockCtx.currentTime = 11.0;
    engine.updateAmbience(1.2, 0.2, 0.3, {
      rain: 0.8,
      snow: 0,
      wind: 0.7,
      lightning: 0.1,
      dayTime: 0.5,
      nightFactor: 0.2,
      season: 'Summer',
      earthquake: 0,
      activeFireworks: false,
      activeEmergency: false,
      hasHarbor: false,
    });
    engine.updateAmbience(1.2, 0.2, 0.3, {
      rain: 0.8,
      snow: 0,
      wind: 0.7,
      lightning: 0.8,
      dayTime: 0.5,
      nightFactor: 0.2,
      season: 'Summer',
      earthquake: 0,
      activeFireworks: false,
      activeEmergency: false,
      hasHarbor: false,
    });
    expect(mockCtx.createBufferSource.mock.calls.length).toBe(afterFirstFlash);

    // Strike after cooldown (> 2.8s later) triggers thunder again
    mockCtx.currentTime = 14.5;
    engine.updateAmbience(1.2, 0.2, 0.3, {
      rain: 0.8,
      snow: 0,
      wind: 0.7,
      lightning: 0.05,
      dayTime: 0.5,
      nightFactor: 0.2,
      season: 'Summer',
      earthquake: 0,
      activeFireworks: false,
      activeEmergency: false,
      hasHarbor: false,
    });
    engine.updateAmbience(1.2, 0.2, 0.3, {
      rain: 0.8,
      snow: 0,
      wind: 0.7,
      lightning: 0.85,
      dayTime: 0.5,
      nightFactor: 0.2,
      season: 'Summer',
      earthquake: 0,
      activeFireworks: false,
      activeEmergency: false,
      hasHarbor: false,
    });
    expect(mockCtx.createBufferSource.mock.calls.length).toBeGreaterThan(afterFirstFlash);

    // Close strike (> 0.45) creates both crack + rumble buffer sources; distant strike creates only rumble
    const beforeClose = mockCtx.createBufferSource.mock.calls.length;
    engine.playRollingThunder(0, 0.85);
    expect(mockCtx.createBufferSource.mock.calls.length - beforeClose).toBe(2);

    const beforeDistant = mockCtx.createBufferSource.mock.calls.length;
    engine.playRollingThunder(0, 0.3);
    expect(mockCtx.createBufferSource.mock.calls.length - beforeDistant).toBe(1);

    // Dawn birdsong motifs, cricket harmonics, siren & harbor horn all schedule cleanly
    expect(() => {
      engine.playDawnBirdChirp();
      engine.playDawnBirdChirp();
      engine.playDawnBirdChirp();
      engine.playCricketChirp();
      engine.playDistantSiren();
      engine.playHarborHorn();
    }).not.toThrow();
  });
});

describe('2. Telegraphed Disaster Atmosphere & Unified Wind', () => {
  it('computes distinct atmospheric drivers for blizzard, heatwave, hurricane, and earthquake', () => {
    const bliz = computeDisasterAtmosphere(mkDisaster('blizzard', 'impact'), 0.5, 0);
    expect(bliz.whiteout).toBe(1);
    expect(bliz.snowBoost).toBe(1);
    expect(bliz.windBoost).toBe(1);

    const heatNoon = computeDisasterAtmosphere(mkDisaster('heatwave', 'impact'), 0.5, 0);
    const heatNight = computeDisasterAtmosphere(mkDisaster('heatwave', 'impact'), 0.95, 1);
    expect(heatNoon.heatwave).toBeGreaterThan(0.8);
    expect(heatNight.heatwave).toBe(0);

    const caneEarly = computeDisasterAtmosphere(mkDisaster('hurricane', 'warning'), 0.5, 0);
    const caneLate = computeDisasterAtmosphere({ ...mkDisaster('hurricane', 'warning'), ticksRemainingInStage: 2 }, 0.5, 0);
    expect(caneEarly.rainBoost).toBeGreaterThan(0.15);
    expect(caneLate.rainBoost).toBeGreaterThan(0.4);
    expect(caneLate.swell).toBeGreaterThan(0.4);
    expect(caneLate.windBoost).toBeGreaterThan(0.5);
    expect(caneLate.windBoost).toBeGreaterThan(caneEarly.windBoost);

    const quake = computeDisasterAtmosphere(mkDisaster('earthquake', 'impact'), 0.5, 0);
    const quakeRecStart = computeDisasterAtmosphere({ ...mkDisaster('earthquake', 'recovery'), ticksRemainingInStage: 9, recoveryTicksTotal: 10 }, 0.5, 0);
    const quakeRecEnd = computeDisasterAtmosphere({ ...mkDisaster('earthquake', 'recovery'), ticksRemainingInStage: 1, recoveryTicksTotal: 10 }, 0.5, 0);
    expect(quake.quakeShake).toBe(1);
    expect(quakeRecStart.quakeShake).toBeGreaterThan(quakeRecEnd.quakeShake);
    expect(quakeRecEnd.quakeShake).toBeLessThan(0.1);
  });

  it('drives Weather3D snowMat.uWind, grade heatwave/time, ocean swell, and wind-scaled smoke drift', () => {
    delete (globalThis as { __wx?: unknown }).__wx;
    setMaterialsWeather(0, 0, 0);
    const wx = new Weather3D(new THREE.Scene());
    const gradeUniforms = {
      uNight: { value: 0 },
      uWinter: { value: 0 },
      uAutumn: { value: 0 },
      uFogCol: { value: new THREE.Color() },
      uHeatwave: { value: 0 },
      uGradeTime: { value: 0 },
    };

    wx.update(
      makeWeatherFrame({
        timeSec: 12,
        season: 'Winter',
        activeDisaster: mkDisaster('blizzard', 'impact'),
      }),
      gradeUniforms
    );
    expect(wx.snowPoints.visible).toBe(true);
    expect(wx.wind).toBeGreaterThan(0.6);
    expect(((wx.snowPoints.material as THREE.ShaderMaterial).uniforms.uWind.value as THREE.Vector2).x).toBeGreaterThan(2.5);

    wx.update(
      makeWeatherFrame({
        timeSec: 20,
        dayTime: 0.5,
        nightFactor: 0,
        activeDisaster: mkDisaster('heatwave', 'impact'),
      }),
      gradeUniforms
    );
    expect(gradeUniforms.uHeatwave.value).toBeGreaterThan(0.2);
    expect(gradeUniforms.uGradeTime.value).toBe(20);

    // Unified smoke drift scales cleanly with wind while preserving default wind = 0.24
    const calm = smokeOffset(0.5, 0.3, 0.05);
    const def = smokeOffset(0.5, 0.3);
    const gale = smokeOffset(0.5, 0.3, 1.0);
    expect(Math.abs(def[0] - SMOKE_DRIFT[0] * 0.5)).toBeLessThan(0.02);
    expect(def[1]).toBeCloseTo(SMOKE_RISE * 0.5, 5);
    expect(gale[0]).toBeGreaterThan(def[0] * 2);
    expect(calm[0]).toBeLessThan(def[0]);

    setWaterWeather(0.4, 0.5, 0.85);
    expect(getWaterWeather().swell).toBeCloseTo(0.85, 5);
    setWaterWeather(0, 0, 0);
  });
});

describe('3. True 3D Tornadoes, Meteors & Miracles', () => {
  const mkFx = (over: Partial<VisualEffect>): VisualEffect => ({
    id: 1,
    type: 'faith_mote',
    x: 20,
    y: 20,
    color: '#fde047',
    timer: 1.5,
    maxTimer: 2,
    ...over,
  });

  it('classifies world FX for WorldFx3D without altering legacy battleFx drawnBy3D contract', () => {
    const mote = mkFx({ type: 'faith_mote' });
    const meteor = mkFx({ type: 'meteor', x2: 25, y2: 25, timer: 1.0, maxTimer: 2.0 });
    const lightning = mkFx({ type: 'lightning', x2: 22, y2: 24 });
    const shock = mkFx({ type: 'shockwave', x2: 2 });
    const battleShock = mkFx({ type: 'shockwave', battle: true });

    expect(drawnBy3D(mote, 1.0)).toBe(false);
    expect(drawnWorldFxBy3D(mote, 1.0)).toBe(true);
    expect(isWorldFx3D(meteor)).toBe(true);
    expect(isWorldFx3D(lightning)).toBe(true);
    expect(isWorldFx3D(shock)).toBe(true);
    expect(isWorldFx3D(battleShock)).toBe(false);
    expect(drawnTornadoBy3D(1.0)).toBe(true);
    expect(drawnTornadoBy3D(0.4)).toBe(false);
    expect(drawnWorldFxBy3D(mote, 1.0, false)).toBe(false);
    expect(drawnTornadoBy3D(1.0, false)).toBe(false);
  });

  it('stays zero-cost when idle and instances 3D funnels/debris/fireballs/bolts/motes/rings when active', () => {
    const state = createCleanWorld();
    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
    const root = new THREE.Group();
    const layer = new WorldFx3D(root, new THREE.Scene());

    layer.update({ state, mesh, timeSec: 1, nightFactor: 0.2, camX: 20, camZ: 20, cullR: 32, farLod: false });
    expect(root.children.every((c) => !(c as THREE.InstancedMesh).visible)).toBe(true);
    const dustMesh = root.getObjectByName('world-fx-tornado-dust') as THREE.InstancedMesh | undefined;
    const smokeMesh = root.getObjectByName('world-fx-smoke') as THREE.InstancedMesh | undefined;
    expect(dustMesh?.visible).toBe(false);
    expect(smokeMesh?.visible).toBe(false);

    const tornado: WeatherCell = { id: 1, type: 'tornado', x: 20, y: 20, vx: 0, vy: 0, radius: 3, duration: 10, maxDuration: 20 };
    state.weather.push(tornado);
    state.effects.push(
      mkFx({ id: 10, type: 'meteor', x2: 22, y2: 22, timer: 1.2, maxTimer: 2 }),
      mkFx({ id: 11, type: 'lightning', x2: 21, y2: 23, timer: 0.8, maxTimer: 1 }),
      mkFx({ id: 12, type: 'faith_mote', timer: 1.2, maxTimer: 2 }),
      mkFx({ id: 13, type: 'shockwave', x2: 2.5, timer: 1.1, maxTimer: 1.5 })
    );

    layer.update({ state, mesh, timeSec: 2.5, nightFactor: 0.6, camX: 20, camZ: 20, cullR: 32, farLod: false });
    const visCount = root.children.filter((c) => (c as THREE.InstancedMesh).visible).length;
    expect(visCount).toBeGreaterThanOrEqual(6);
    expect(dustMesh?.visible).toBe(true);
    expect(smokeMesh?.visible).toBe(true);

    layer.dispose();
  });
});

describe('4. 3D Transport Visual Parity', () => {
  it('connects connected bike lanes into continuous multi-tile splines', () => {
    const state = createCleanWorld();
    // L-shaped 6-tile bike corridor: (4,4)->(7,4)->(7,6)
    const coords: Array<[number, number]> = [[4, 4], [5, 4], [6, 4], [7, 4], [7, 5], [7, 6]];
    for (const [x, y] of coords) {
      const t = state.tiles[y][x];
      t.structure = 'road';
      t.roadStyle = 'bike_green';
      t.hasBikeLane = true;
    }
    const routes = buildBikeLaneRoutes(state.tiles);
    expect(routes.length).toBe(1);
    expect(routes[0].spline.totalLen).toBeGreaterThan(4.5);
    expect(routes[0].spline.closed).toBe(false);

    // Closed 2x2 bike-lane ring detects closed loop
    const ringWorld = createCleanWorld();
    const ringCoords: Array<[number, number]> = [[10, 10], [11, 10], [11, 11], [10, 11]];
    for (const [x, y] of ringCoords) {
      const t = ringWorld.tiles[y][x];
      t.structure = 'road';
      t.roadStyle = 'bike_green';
      t.hasBikeLane = true;
    }
    const ringRoutes = buildBikeLaneRoutes(ringWorld.tiles);
    expect(ringRoutes.length).toBe(1);
    expect(ringRoutes[0].spline.closed).toBe(true);
  });

  it('gives Bullet Trains distinct nose/tail pools and terminus station dwell', () => {
    const sMove = bulletTrainSchedule(1.0, 0, 10, 3.0, 2.0);
    const sDwell = bulletTrainSchedule(10 / 3.0 + 0.5, 0, 10, 3.0, 2.0);
    expect(sMove.speedFrac).toBeGreaterThan(0.1);
    expect(sDwell.speedFrac).toBe(0);
    expect(sDwell.frac).toBe(1);

    const root = new THREE.Group();
    const bt = new BulletTrains3D(root);
    expect(bt.nosePool.mesh.name).toBe('dynamic-hsr-nose');
    expect(bt.tailPool.mesh.name).toBe('dynamic-hsr-tail');
    expect(bt.nosePool.mesh).not.toBe(bt.tailPool.mesh);
    bt.dispose();
  });

  it('enables shadows on Freight Semi-Trucks and creates animated gondoliers & seaRiseY parity', () => {
    const root = new THREE.Group();
    const freight = new FreightVehicles3D(root);
    const truckMeshes: THREE.InstancedMesh[] = [];
    root.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) truckMeshes.push(o);
    });
    expect(truckMeshes.length).toBeGreaterThan(0);
    expect(truckMeshes.every((m) => m.castShadow && m.receiveShadow)).toBe(true);
    freight.dispose();

    const taxiRoot = new THREE.Group();
    const wt = new WaterTaxis3D(taxiRoot);
    expect(wt.gondolierPool.mesh.name).toBe('water-taxi-gondoliers');
    wt.dispose();

    // Sea rise lifts sampleWorldHeight & boat wakes identically
    const state = createCleanWorld();
    state.tiles[10][10].terrain = 'water';
    state.tiles[10][10].elevation = 0;
    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
    const rise = setWaterSeaRise(100);
    const h = sampleWorldHeight(mesh, state.tiles, 10.5, 10.5, 'water').y;
    expect(h).toBeCloseTo(WATER_Y + rise, 5);
    setWaterSeaRise(0);
  });
});

describe('5. Animated Landmarks, Beacons, Fireflies, Cadence, Night Sky & Wet Signal Reflections', () => {
  it('moves rooftop aviation beacons out of the 7 Hz neon band onto a slow red pulse', () => {
    expect(AVIATION_BEACON_EMIS).toBeGreaterThanOrEqual(12);
    expect(AVIATION_BEACON_EMIS).toBeLessThan(13);
    const v0 = aviationBeaconPulse(0, 1.5);
    const v1 = aviationBeaconPulse(1.4, 1.5);
    expect(v0).not.toBe(v1);
    expect(v0).toBeGreaterThanOrEqual(0.14);
    expect(v1).toBeLessThanOrEqual(1.30);

    // 2x2 centered aviation beacon faces straddling a tile border share one snapped cellKey
    const pos = new Float32Array([
      9.98, 2.0, 11.99, 9.99, 2.0, 11.99, 9.98, 2.02, 11.99,
      10.02, 2.0, 12.01, 10.03, 2.0, 12.01, 10.02, 2.02, 12.01,
    ]);
    const col = new Float32Array(18).fill(1);
    const emis = new Float32Array(6).fill(AVIATION_BEACON_EMIS);
    const out = new Float32Array(6);
    fillWindowCells(pos, col, emis, out, 0, 6);
    expect(out[0]).toBe(windowCellKey(10, 12));
    expect(out[3]).toBe(out[0]);
  });

  it('emits Summer night fireflies over parks/canals at night while keeping Summer daytime at 0', () => {
    const state = createCleanWorld();
    state.tiles[10][10].structure = 'park';
    state.tiles[11][10].structure = 'canal';
    expect(collectSeasonalEmitters(state.tiles, 'Summer')).toEqual([]);
    const nightEmitters = collectSeasonalEmitters(state.tiles, 'Summer', undefined, undefined, 0.85);
    expect(nightEmitters.length).toBe(2);
    expect(nightEmitters.every((e) => e.mode === 2)).toBe(true);
  });

  it('suppresses midnight/winter/snowstorm beachgoers & swimmers and slows traffic in storms', () => {
    const sumDay = pedestrianCadenceFactor('Summer', 0, 0, 0, null);
    const winDay = pedestrianCadenceFactor('Winter', 0, 0, 0.4, null);
    const sumNight = pedestrianCadenceFactor('Summer', 0.9, 0, 0, null);
    const bliz = pedestrianCadenceFactor('Winter', 0.2, 0, 0.8, mkDisaster('blizzard', 'impact'));
    const heat = pedestrianCadenceFactor('Summer', 0, 0, 0, mkDisaster('heatwave', 'impact'));
    const pedQuake = pedestrianCadenceFactor('Summer', 0, 0, 0, mkDisaster('earthquake', 'impact'));
    expect(sumDay.beachAllowed).toBe(true);
    expect(sumDay.waterParkAllowed).toBe(true);
    expect(winDay.beachAllowed).toBe(false);
    expect(winDay.waterParkAllowed).toBe(false);
    expect(sumNight.beachAllowed).toBe(false);
    expect(sumNight.waterParkAllowed).toBe(false);
    expect(bliz.streetKeep).toBeLessThan(0.3);
    expect(heat.beachKeep).toBeGreaterThan(heat.streetKeep);
    expect(pedQuake.streetKeep).toBeLessThan(0.5);
    expect(pedQuake.speedMult).toBeGreaterThan(1.0);
    expect(pedQuake.beachAllowed).toBe(false);

    const tClear = trafficWeatherCadence(0, 0, 0, null, 0.5);
    const tRush = trafficWeatherCadence(0, 0, 0, null, 0.31);
    const tBliz = trafficWeatherCadence(0.2, 0, 0.8, mkDisaster('blizzard', 'impact'));
    const tQuake = trafficWeatherCadence(0, 0, 0, mkDisaster('earthquake', 'impact'));
    expect(tClear.speedMult).toBe(1);
    expect(tRush.densityMult).toBeGreaterThan(tClear.densityMult);
    expect(tBliz.speedMult).toBeLessThan(0.6);
    expect(tQuake.speedMult).toBeLessThan(0.6);
    expect(tQuake.densityMult).toBeLessThan(0.6);
  });

  it('renders NightSky3D stars, Winter aurora, and lightning storm sky flashes only when visible', () => {
    const scene = new THREE.Scene();
    const sky = new NightSky3D(scene);

    expect(computeSkyVisibility(0, 0, 0, 0).visible).toBe(false);
    sky.update(1, 0, 0, 0, 0);
    expect(sky.mesh.visible).toBe(false);

    const winNight = computeSkyVisibility(0.9, 0.05, 0.95, 0);
    expect(winNight.visible).toBe(true);
    expect(winNight.stars).toBeGreaterThan(0.7);
    expect(winNight.aurora).toBeGreaterThan(0.7);

    sky.update(5, 0.9, 0.05, 0.95, 0.6);
    expect(sky.mesh.visible).toBe(true);
    expect(getWaterMaterial()).toBeDefined();
    sky.dispose();
  });

  it('activates HeadlightPool for wet daytime asphalt traffic-signal reflections and centers beneath signal', () => {
    const hp = new HeadlightPool(new THREE.Group());
    hp.reset();
    hp.addSignalReflection(10.5, 0.1, 10.5, 1, 0, 1, 0.14, 0.08);
    hp.commit(0, 0);
    expect(hp.mesh.visible).toBe(false);
    hp.commit(0, 0.8);
    expect(hp.mesh.visible).toBe(true);
    expect(hp.mesh.count).toBe(1);
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    hp.mesh.getMatrixAt(0, mat);
    pos.setFromMatrixPosition(mat);
    expect(pos.x).toBeCloseTo(10.5, 4);
    expect(pos.z).toBeCloseTo(10.5, 4);
    hp.dispose();
  });

  it('animates oil pumpjacks, refinery flares, coal sheaves, winter skaters, airfield windsocks & tower radars', () => {
    const state = createCleanWorld();
    const civ = state.getChosenCiv();
    const place = (tx: number, ty: number, st: Tile['structure'], w = 1, h = 1) => {
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          const t = state.tiles[ty + dy][tx + dx];
          t.structure = st;
          t.ownerCivId = civ.id;
          t.structureEra = 3;
          t.powered = true;
          t.buildProgress = 100;
          t.multiTileOrigin = w * h > 1 ? { x: tx, y: ty } : null;
          t.multiTileSize = w * h > 1 ? { w, h } : null;
        }
      }
    };
    place(8, 8, 'oil_derrick');
    place(10, 8, 'refinery');
    place(12, 8, 'coal_mine');
    place(14, 8, 'control_tower');
    place(8, 12, 'airfield', 4, 2);

    const kinRoot = new THREE.Group();
    const kin = new KineticInfra3D(kinRoot);
    const lmRoot = new THREE.Group();
    const lm = new LandmarksAnim3D(lmRoot);
    const { emitter, lights } = createSpyEmitter();

    kin.update(state, 0.016, 4.0, 0.8, 12, 10, 48, emitter, false);
    lm.update(state, 0.016, 4.0, 0.8, 12, 10, 48, emitter, false);

    const byName = (root: THREE.Group, name: string) =>
      root.getObjectByName(name) as THREE.InstancedMesh | undefined;

    expect(byName(kinRoot, 'kin-oil-pumpjacks')?.count).toBe(1);
    expect(byName(kinRoot, 'kin-oil-pumpjack-rods')?.count).toBe(1);
    expect(byName(kinRoot, 'kin-oil-pumpjack-cranks')?.count).toBe(1);
    expect(byName(kinRoot, 'kin-oil-pumpjack-pitmans')?.count).toBe(1);
    expect(byName(kinRoot, 'kin-refinery-flares')?.count).toBe(1);
    expect(byName(kinRoot, 'kin-coal-sheaves')?.count).toBe(2); // Era 3 twin sheaves
    expect(byName(lmRoot, 'lm-windsocks')?.count).toBe(1);
    expect(byName(lmRoot, 'lm-atc-radars')?.count).toBe(1);
    expect(lights.length).toBeGreaterThan(0);

    // Pumpjack crank & beam animate cleanly over time
    const m0 = new THREE.Matrix4();
    const m1 = new THREE.Matrix4();
    byName(kinRoot, 'kin-oil-pumpjack-cranks')!.getMatrixAt(0, m0);
    kin.update(state, 0.016, 5.0, 0.8, 12, 10, 48, emitter, false);
    byName(kinRoot, 'kin-oil-pumpjack-cranks')!.getMatrixAt(0, m1);
    expect(m0.elements.some((v, idx) => Math.abs(v - m1.elements[idx]) > 1e-4)).toBe(true);

    // Unpowered refinery suppresses flare plume
    state.tiles[8][10].powered = false;
    state.markAllRenderDirty();
    kin.update(state, 0.016, 4.5, 0.8, 12, 10, 48, emitter, false);
    expect(byName(kinRoot, 'kin-refinery-flares')?.count).toBe(0);

    kin.dispose();
    lm.dispose();
    setMaterialsWeather(0, 0, 0);
    expect(getWeatherUniforms().uWet.value).toBe(0);
  });
});
