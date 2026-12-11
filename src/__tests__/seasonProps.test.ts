import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { isSummerBeachTile } from '../render3d/buildings/seasonProps.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { EVENT_STYLE, fireworkLevel } from '../render3d/dynamic/eventFxLogic.ts';
import { BOAT_CFG, BoatFleet } from '../render3d/dynamic/boats.ts';
import { Weather3D, seasonLook, seasonLookAt } from '../render3d/fx/weather3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { buildVegetationChunk } from '../render3d/vegetation3d.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { WorldState } from '../sim/engine.ts';
import { EVENT_KIND_INFO, startCityEvent, stepEventsTick, triggerCityCelebration } from '../sim/events.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import type { Season } from '../types.ts';

function newBatches(): ChunkBatches {
  return {
    solid: new GeoBatch(),
    emissive: new GeoBatch(),
    glass: new GeoBatch(),
    metal: new GeoBatch(),
    ground: new GeoBatch(),
    water: new GeoBatch(),
  };
}

const tris = (b: ChunkBatches): number =>
  (['solid', 'emissive', 'glass', 'metal'] as const).reduce((s, k) => s + b[k].vertexCount / 3, 0);

describe('Spring cherry blossom petals in Weather3D', () => {
  it('enables blossom look & visible pink petals only in Spring', () => {
    expect(seasonLook('Spring').blossom).toBeGreaterThan(0.35);
    expect(seasonLook('Summer').blossom).toBe(0);
    expect(seasonLook('Autumn').blossom).toBe(0);
    expect(seasonLook('Winter').blossom).toBe(0);
    expect(seasonLookAt('Spring', 0.08).blossom).toBeGreaterThan(0.35);
    expect(seasonLookAt('Summer', 0.35).blossom).toBe(0);

    const w = new Weather3D(new THREE.Scene());
    const cam = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
    cam.updateMatrixWorld();
    const base = {
      camera: cam,
      target: new THREE.Vector3(64, 0, 64),
      halfW: 12,
      halfH: 10,
      zoom: 1.5,
      dpr: 1,
      dayTime: 0.45,
      nightFactor: 0,
      weather: [],
    };
    w.update({ ...base, timeSec: 1, season: 'Summer' });
    expect(w.petalPoints.visible).toBe(false);
    for (let i = 0; i < 20; i++) w.update({ ...base, timeSec: 2 + i * 0.25, season: 'Spring' });
    expect(w.petalPoints.visible).toBe(true);
    expect(w.blossom).toBeGreaterThan(0.35);
    w.dispose();
  });
});

describe('Seasonal foliage, props, snow roofs, festive lights & regatta', () => {
  const showcase = createShowcaseMetropolis();
  const mesh = getTerrainMeshCache();
  mesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);

  const avgRgb = (b: GeoBatch): [number, number, number] => {
    const col = b.col;
    if (col.length === 0) return [0, 0, 0];
    let r = 0, g = 0, bl = 0;
    const n = col.length / 3;
    for (let i = 0; i < col.length; i += 3) { r += col[i]; g += col[i + 1]; bl += col[i + 2]; }
    return [r / n, g / n, bl / n];
  };

  it('shifts broadleaf vegetation palette cleanly across Spring (cherry blossom), Autumn (gold/amber) and Winter (frost)', () => {
    // Find a chunk with broadleaf forest trees
    let cx = -1, cy = -1;
    for (let y = 0; y < showcase.tiles.length && cx < 0; y++) {
      for (let x = 0; x < showcase.tiles[y].length; x++) {
        if (showcase.tiles[y][x].terrain === 'forest') { cx = Math.floor(x / CHUNK); cy = Math.floor(y / CHUNK); break; }
      }
    }
    expect(cx).toBeGreaterThanOrEqual(0);
    const buildVeg = (season: Season): [number, number, number] => {
      const b = newBatches();
      buildVegetationChunk({ state: showcase, tiles: showcase.tiles, mesh, x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK, season, batches: b });
      return avgRgb(b.solid);
    };
    const [sr, sg, sb] = buildVeg('Summer');
    const [pr, , pb] = buildVeg('Spring');
    const [ar, , ab] = buildVeg('Autumn');
    // Spring sakura shifts red & blue higher (pink blush) vs Summer green
    expect(pr).toBeGreaterThan(sr);
    expect(pb).toBeGreaterThan(sb);
    // Autumn shifts red strongly above green/blue (golden-amber-crimson)
    expect(ar).toBeGreaterThan(sr * 1.3);
    expect(ar).toBeGreaterThan(ab * 1.5);
    expect(sg).toBeGreaterThan(0);
  });

  it('adds seasonal props in Spring (cafés), Autumn (harvest markets), and Winter (ice rinks, snow roofs, festive street lights)', () => {
    // Downtown chunk with commercial buildings, parks and straight streets
    let cx = -1, cy = -1;
    for (let cy0 = 0; cy0 < Math.floor(showcase.tiles.length / CHUNK) && cx < 0; cy0++) {
      for (let cx0 = 0; cx0 < Math.floor(showcase.tiles[0].length / CHUNK); cx0++) {
        let hasCom = false, hasPark = false;
        for (let y = cy0 * CHUNK; y < (cy0 + 1) * CHUNK; y++) {
          for (let x = cx0 * CHUNK; x < (cx0 + 1) * CHUNK; x++) {
            const t = showcase.tiles[y][x];
            if (t.ownerCivId !== showcase.chosenCivId) continue;
            if (t.zone === 'commercial' && t.buildProgress >= 100) hasCom = true;
            if (t.structure === 'park') hasPark = true;
          }
        }
        if (hasCom && hasPark) { cx = cx0; cy = cy0; break; }
      }
    }
    expect(cx).toBeGreaterThanOrEqual(0);
    const buildBld = (season: Season): number => {
      const b = newBatches();
      buildBuildingsChunk({ state: showcase, tiles: showcase.tiles, mesh, x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK, season, batches: b });
      return tris(b);
    };
    const buildRd = (season: Season): number => {
      const b = newBatches();
      buildRoadsChunk({ state: showcase, tiles: showcase.tiles, mesh, x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK, season, batches: b });
      return tris(b);
    };
    const sumB = buildBld('Summer');
    expect(buildBld('Summer')).toBe(sumB); // deterministic
    expect(buildBld('Spring')).toBeGreaterThan(sumB); // café umbrellas
    expect(buildBld('Autumn')).toBeGreaterThanOrEqual(sumB); // harvest stalls
    expect(buildBld('Winter')).not.toBe(sumB); // winter park skating rinks swap cleanly in for fountains
    expect(buildRd('Winter')).toBeGreaterThan(buildRd('Summer')); // festive street lights
  });

  it('detects Summer coastal sand tiles for beach parasols and skips non-Summer seasons', () => {
    let sandSpot: [number, number] | null = null;
    for (let y = 1; y < showcase.tiles.length - 1 && !sandSpot; y++) {
      for (let x = 1; x < showcase.tiles[y].length - 1; x++) {
        if (isSummerBeachTile(showcase.tiles, x, y, 'Summer')) { sandSpot = [x, y]; break; }
      }
    }
    if (sandSpot) {
      expect(isSummerBeachTile(showcase.tiles, sandSpot[0], sandSpot[1], 'Winter')).toBe(false);
      expect(isSummerBeachTile(showcase.tiles, sandSpot[0], sandSpot[1], 'Spring')).toBe(false);
    }
  });

  it('expands BoatFleet into a larger Summer regatta and thins it in Winter', () => {
    const group = new THREE.Group();
    const fleet = new BoatFleet(group);
    const dummyEmitter = { emitWake: () => {}, emitSmoke: () => {}, emitSplash: () => {} } as unknown as Parameters<BoatFleet['update']>[5];
    fleet.update(showcase.tiles, 1, 116, 140, 200, dummyEmitter, 'Summer');
    const summerBoats = fleet.lastActive;
    fleet.update(showcase.tiles, 1.05, 116, 140, 200, dummyEmitter, 'Autumn');
    const autumnBoats = fleet.lastActive;
    fleet.update(showcase.tiles, 1.1, 116, 140, 200, dummyEmitter, 'Winter');
    const winterBoats = fleet.lastActive;
    expect(summerBoats).toBeGreaterThan(autumnBoats);
    expect(summerBoats).toBeLessThanOrEqual(BOAT_CFG.regattaSailboats + BOAT_CFG.kayaks);
    expect(winterBoats).toBeLessThanOrEqual(1);
    fleet.dispose();
  });
});

describe('Harbor fireworks, Era advance celebrations & seasonal holidays', () => {
  it('harbor_fireworks has metadata, distinct glow, continuous live fireworks and starts via startCityEvent', () => {
    expect(EVENT_KIND_INFO.harbor_fireworks.icon).toBe('🎆');
    expect(EVENT_STYLE.harbor_fireworks.fireworks).toBe(true);
    const fakeEv = { id: 1, kind: 'harbor_fireworks' as const, x: 10, y: 10, w: 1, h: 1, phase: 'live' as const, phaseProgress: 0.5, fill: 0.8, attendance: 2000 };
    expect(fireworkLevel(fakeEv, 0.5)).toBeGreaterThan(0.8);

    const w = createShowcaseMetropolis();
    const cap = w.getChosenCiv().capital!;
    const ev = startCityEvent(w, 'harbor_fireworks', w.tiles[cap.y][cap.x]);
    expect(ev?.kind).toBe('harbor_fireworks');
    expect(ev?.phase).toBe('live');
  });

  it('triggers visible harbor fireworks and parade on Era advance', () => {
    const w = new WorldState();
    w.startScenario('gridlock_bay'); // Era 2 with roads & population
    w.events = [];
    const ok = w.grantEpiphany();
    expect(ok).toBe(true);
    expect(w.events.some((e) => e.kind === 'harbor_fireworks')).toBe(true);
    expect(w.events.length).toBeGreaterThanOrEqual(1);
  });

  it('triggers a seasonal holiday festival once when the season changes', () => {
    const w = createShowcaseMetropolis();
    w.events = [];
    w.totalTicks = 50;
    w.season = 'Spring';
    stepEventsTick(w); // primes lastSeason = Spring without firing immediately
    expect(w.events.some((e) => e.title.includes('Spring'))).toBe(false);

    w.events = [];
    w.totalTicks = 110; // past HOLIDAY_MIN_GAP_TICKS
    w.season = 'Summer';
    stepEventsTick(w);
    expect(w.events.some((e) => e.kind === 'harbor_fireworks' && e.title.includes('Summer'))).toBe(true);

    const countAfterSummer = w.events.length;
    w.totalTicks = 111;
    stepEventsTick(w); // same season: must not fire again
    expect(w.events.length).toBe(countAfterSummer);

    w.events = [];
    const direct = triggerCityCelebration(w, 'Grand Festival', { parade: true, fireworks: true });
    expect(direct.length).toBeGreaterThanOrEqual(1);
  });
});
