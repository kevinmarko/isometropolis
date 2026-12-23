import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import {
  BALLOON_CFG,
  HotAirBalloons3D,
  computeBalloonFleetPlan,
  evaluateBalloonPose,
} from '../render3d/dynamic/hotAirBalloons.ts';
import { findBayFireworkPoint } from '../render3d/dynamic/eventFxLogic.ts';
import { Weather3D, seasonLook, seasonLookAt } from '../render3d/fx/weather3d.ts';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { maxEmis, makeBatches, OX, OY, resetPatch } from './helpers/render3dProbe.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

describe('Seasonal & Milestone Spectacles', () => {
  it('never draws drifting petals or falling leaves, in any season or climate', () => {
    // The seasonal look still tints the world (autumn warmth) but carries no floating-particle targets.
    for (const season of ['Spring', 'Summer', 'Autumn', 'Winter'] as const) {
      expect(Object.keys(seasonLook(season)).sort()).toEqual(['autumn', 'flurry', 'frost', 'winter']);
    }
    expect(seasonLook('Autumn').autumn).toBe(1);
    expect(Object.keys(seasonLookAt('Autumn', 0.62, true)).sort()).toEqual(['autumn', 'flurry', 'frost', 'winter']);

    const scene = new THREE.Scene();
    const wx = new Weather3D(scene);
    const cam = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
    cam.position.set(10, 10, 10);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();

    try {
      for (const season of ['Spring', 'Autumn'] as const) {
        for (const t of [1.0, 2.0, 3.0]) {
          wx.update({
            camera: cam,
            target: new THREE.Vector3(0, 0, 0),
            halfW: 10,
            halfH: 10,
            zoom: 1,
            dpr: 1,
            dayTime: 0.35,
            nightFactor: 0,
            timeSec: t,
            season,
            weather: undefined,
          });
        }
        // No petal or leaf particle systems exist, and nothing but rain and snow is a visible particle layer.
        const names = scene.children.map((c) => c.name);
        expect(names).not.toContain('wx-petals');
        expect(names).not.toContain('wx-leaves');
        for (const c of scene.children) {
          if (c instanceof THREE.Points && c.visible) expect(c.name).toBe('wx-snow');
        }
      }
      // The autumn warm grade is untouched by the removal.
      expect(wx.autumn).toBeGreaterThan(0.1);
    } finally {
      wx.dispose();
    }
  });

  it('adds Winter holiday string lights to powered parks/shops while keeping unpowered lots zero-emissive', () => {
    const w = new WorldState('living_pantheon', 1201);
    const mesh = new TerrainMeshCache();
    resetPatch(w);

    const parkTile = w.tiles[OY][OX];
    parkTile.structure = 'park';
    parkTile.parkStyle = 'classic';
    parkTile.buildProgress = 100;
    parkTile.powered = false;

    const shopTile = w.tiles[OY][OX + 2];
    shopTile.structure = 'market';
    shopTile.zone = 'commercial';
    shopTile.buildProgress = 100;
    shopTile.powered = false;

    const cx = Math.floor(OX / CHUNK);
    const cy = Math.floor(OY / CHUNK);
    const baseCtx = (season: 'Summer' | 'Winter', batches: ReturnType<typeof makeBatches>) => ({
      state: w,
      tiles: w.tiles,
      mesh,
      x0: cx * CHUNK,
      y0: cy * CHUNK,
      x1: (cx + 1) * CHUNK,
      y1: (cy + 1) * CHUNK,
      season,
      batches,
    });

    w.markAllRenderDirty();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);

    // Unpowered Winter lots MUST emit zero emissive vertices
    const unlitWinter = makeBatches();
    buildBuildingsChunk(baseCtx('Winter', unlitWinter));
    expect(maxEmis(unlitWinter)).toBe(0);

    // Powered Winter lots emit holiday string lights & festive tree bulbs
    parkTile.powered = true;
    shopTile.powered = true;
    const litWinter = makeBatches();
    buildBuildingsChunk(baseCtx('Winter', litWinter));
    expect(litWinter.emissive.pos.length).toBeGreaterThan(unlitWinter.emissive.pos.length);
  });

  it('spawns animated tourist hot air balloons on Showcase Metropolis and grounds them during storms/midnight', () => {
    const showcase = createShowcaseMetropolis();
    const plan = computeBalloonFleetPlan(showcase);
    expect(plan.length).toBeGreaterThan(0);
    expect(plan.length).toBeLessThanOrEqual(BALLOON_CFG.maxBalloons);

    const p0 = evaluateBalloonPose(plan[0], 0);
    const p1 = evaluateBalloonPose(plan[0], 4.0);
    expect(Math.hypot(p1.x - p0.x, p1.z - p0.z)).toBeGreaterThan(0.1);

    const root = new THREE.Group();
    const balloons = new HotAirBalloons3D(root);
    const meshCache = new TerrainMeshCache();
    meshCache.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);
    const lights: number[] = [];
    const emitter = {
      emitVehicle: () => {},
      emitWake: () => {},
      emitTrailFromPoints: () => {},
      emitLight: () => lights.push(1),
    };

    try {
      const cap = showcase.getChosenCiv().capital!;
      showcase.weather = [];
      balloons.update(showcase, meshCache, 1.0, 0.2, cap.x, cap.y, 250, emitter);
      expect(balloons.lastActive).toBe(plan.length);

      // Local storm grounds nearby balloon
      showcase.weather = [
        {
          id: 99,
          type: 'storm',
          x: p0.x,
          y: p0.z,
          vx: 0,
          vy: 0,
          radius: 12,
          duration: 10,
          maxDuration: 10,
        },
      ];
      balloons.update(showcase, meshCache, 1.0, 0.2, cap.x, cap.y, 250, emitter);
      expect(balloons.lastActive).toBeLessThan(plan.length);

      // Midnight hides balloons cleanly
      showcase.weather = [];
      balloons.update(showcase, meshCache, 1.0, 0.96, cap.x, cap.y, 250, emitter);
      expect(balloons.lastActive).toBe(0);
    } finally {
      balloons.dispose();
    }
  });

  it('triggers harbor fireworks over bay water on New Year rollover and city milestones', () => {
    const w = createShowcaseMetropolis();
    const civ = w.getChosenCiv();
    expect(civ.population).toBeGreaterThanOrEqual(100);
    // Step once so Showcase's initial milestones backfill cleanly
    w.stepWorldTick();
    w.events = [];

    // Advance from month 12 across the paceYear rollover with no competing fireworks
    const startYear = w.paceYear;
    w.paceMonth = 12;
    w.paceMonthTick = 0;
    let safety = 0;
    while (w.paceYear === startYear && safety < 50) {
      w.stepWorldTick();
      safety++;
    }
    expect(w.paceYear).toBe(startYear + 1);
    expect(w.events.some((e) => e.kind === 'harbor_fireworks' && e.title.includes("New Year's"))).toBe(true);

    // Clear events and verify milestone completion triggers harbor_fireworks
    w.events = [];
    civ.milestones = {};
    w.stepWorldTick();
    expect(w.events.some((e) => e.kind === 'harbor_fireworks')).toBe(true);

    // Bay launch point finds offshore open water near waterfront
    const dock = w.tiles.flat().find((t) => t.structure === 'dock');
    expect(dock).toBeTruthy();
    if (dock) {
      const pt = findBayFireworkPoint(w.tiles, dock.x, dock.y, 1, 1);
      expect(pt.overWater).toBe(true);
    }
  }, SIM_TEST_TIMEOUT_MS);
});
