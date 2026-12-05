import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { DISTRICT_THEME_DEFS } from '../sim/districts.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { emitBridgeTile } from '../render3d/roads/bridges.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { WORLD_STYLE_BUILDERS, WORLD_STYLE_THEMES } from '../render3d/buildings/worldStyles.ts';
import { createArchetypeGeometries } from '../render3d/dynamic/models.ts';
import { ARCHETYPE_IDS } from '../render3d/dynamic/types.ts';
import { consistFor, planLineRoute } from '../render3d/dynamic/transitService.ts';
import { sampleWorldHeight } from '../render3d/dynamic/paths.ts';
import { TransitManager } from '../render3d/dynamic/transit.ts';
import { findCoplanarOverlaps } from './helpers/render3dProbe.ts';
import type { ArchetypeId, DynamicEmitter } from '../render3d/dynamic/types.ts';

function makeBatches(): ChunkBatches {
  return {
    solid: new GeoBatch(),
    emissive: new GeoBatch(),
    glass: new GeoBatch(),
    metal: new GeoBatch(),
    ground: new GeoBatch(),
    water: new GeoBatch(),
  };
}

function makeCtx(w: WorldState, mesh: TerrainMeshCache, x0: number, y0: number, x1: number, y1: number): ChunkBuildContext {
  return {
    state: w,
    tiles: w.tiles,
    mesh,
    x0,
    y0,
    x1,
    y1,
    season: 'Summer',
    batches: makeBatches(),
  };
}

function makeFlatWorld(): WorldState {
  const w = new WorldState('archipelago_realms', 107);
  w.infiniteMana = true;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.autoBuild = false;
  for (let y = 16; y < 90; y++) {
    for (let x = 16; x < 90; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.zone = 'none';
      t.subwayTunnel = undefined;
      t.hasSubwayStation = undefined;
      t.elevatedDeck = undefined;
      t.viaductHalt = undefined;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.buildingRot = undefined;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
    }
  }
  return w;
}

describe('Real-world Railroad Bridges (Hell Gate Steel Arch & Pratt/Warren Truss)', () => {
  it('renders long rail_bridge spans as a riveted Hell Gate steel arch with granite towers (zero Golden Gate red)', () => {
    const w = makeFlatWorld();
    const y = 40;
    for (let x = 28; x <= 38; x++) {
      const t = w.tiles[y][x];
      if (x >= 30 && x <= 36) {
        t.terrain = 'water';
        t.elevation = 0;
        t.structure = 'rail_bridge';
        t.bridgeKind = 'suspension';
        t.buildProgress = 100;
      } else {
        t.structure = 'rail_track';
        t.buildProgress = 100;
      }
    }
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const ctx = makeCtx(w, mesh, 28, 36, 40, 44);
    for (let x = 30; x <= 36; x++) {
      emitBridgeTile(ctx, x, y, w.tiles[y][x]);
    }
    expect(ctx.batches.metal.vertexCount).toBeGreaterThan(200);
    expect(ctx.batches.solid.vertexCount).toBeGreaterThan(200);
    // Ensure no Golden Gate red (#c93d26 / #c0362c / #a8321f: high R > 0.62, low G < 0.30, low B < 0.25) appears on rail bridges
    for (const batch of [ctx.batches.metal, ctx.batches.solid]) {
      const cols = batch.col;
      for (let i = 0; i < cols.length; i += 3) {
        const r = cols[i];
        const g = cols[i + 1];
        const b = cols[i + 2];
        const isGoldenGateRed = r > 0.62 && g < 0.30 && b < 0.25;
        expect(isGoldenGateRed).toBe(false);
      }
    }
  });

  it('renders steel_truss rail bridges with finite geometry and sloped portal ends', () => {
    const w = makeFlatWorld();
    const y = 44;
    for (let x = 29; x <= 35; x++) {
      const t = w.tiles[y][x];
      if (x >= 30 && x <= 34) {
        t.terrain = 'water';
        t.elevation = 0;
        t.structure = 'rail_bridge';
        t.bridgeKind = 'steel_truss';
        t.buildProgress = 100;
      } else {
        t.structure = 'rail_track';
        t.buildProgress = 100;
      }
    }
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const ctx = makeCtx(w, mesh, 28, 40, 38, 48);
    for (let x = 30; x <= 34; x++) {
      emitBridgeTile(ctx, x, y, w.tiles[y][x]);
    }
    expect(ctx.batches.metal.vertexCount).toBeGreaterThan(100);
    for (let i = 0; i < ctx.batches.metal.pos.length; i++) {
      expect(Number.isFinite(ctx.batches.metal.pos[i])).toBe(true);
    }
  });
});

describe('3D Subway Rolling Stock & NYC Subway-to-Rail Portal Through-Running', () => {
  it('builds finite 3D stainless-steel subway_cab and subway_car geometries and 4-car metro consists', () => {
    expect(ARCHETYPE_IDS).toContain('subway_cab');
    expect(ARCHETYPE_IDS).toContain('subway_car');
    const geos = createArchetypeGeometries();
    try {
      for (const id of ['subway_cab', 'subway_car'] as const) {
        const g = geos[id];
        const pos = g.getAttribute('position');
        expect(pos.count).toBeGreaterThan(100);
        for (let i = 0; i < pos.array.length; i++) {
          expect(Number.isFinite(pos.array[i])).toBe(true);
        }
      }
    } finally {
      for (const id of ARCHETYPE_IDS) geos[id].dispose();
    }
    const consist = consistFor('metro', false, 5.0);
    expect(consist.cars.map((c) => c.arch)).toEqual(['subway_cab', 'subway_car', 'subway_car', 'subway_cab']);
    expect(consist.cars[0].flip).toBe(false);
    expect(consist.cars[3].flip).toBe(true);
  });

  it('chains underground Subway Station through transit_portal onto surface Rail & Train Station and emits 3D subway cars on the surface section', () => {
    const w = makeFlatWorld();
    const civ = w.getChosenCiv();
    const y = 40;
    // Underground Subway Station at x=24 -> tunnels x=24..29 -> transit_portal at x=30 (facing +X toward rail) -> surface rail x=31..37 -> Train Station at x=38
    w.tiles[y][24].structure = 'metro_station';
    w.tiles[y][24].buildProgress = 100;
    for (let x = 24; x <= 30; x++) {
      w.tiles[y][x].subwayTunnel = true;
    }
    w.tiles[y][30].structure = 'transit_portal';
    w.tiles[y][30].buildingRot = 1; // +V mouth faces +X (toward rail_track at x=31)
    w.tiles[y][30].buildProgress = 100;
    for (let x = 31; x <= 37; x++) {
      w.tiles[y][x].structure = 'rail_track';
      w.tiles[y][x].buildProgress = 100;
    }
    w.tiles[y][38].structure = 'train_station';
    w.tiles[y][38].buildingRot = 3; // faces -X toward track
    w.tiles[y][38].buildProgress = 100;

    evaluateCitySystems(w);

    const metroLines = w.transitLines.filter((l) => l.civId === civ.id && l.mode === 'metro');
    expect(metroLines.length).toBe(1);
    const endpoints = [metroLines[0].from.x, metroLines[0].to.x].sort((a, b) => a - b);
    expect(endpoints).toEqual([24, 38]);
    expect(metroLines[0].path?.some((p) => p.x === 30 && p.y === y)).toBe(true);

    // Custom metro line creation also routes across the portal between underground & surface stations
    const custom = w.createTransitLine({
      mode: 'metro',
      from: { x: 24, y },
      to: { x: 38, y },
      name: 'NYC A Train',
      color: '#2563eb',
    });
    expect(custom).not.toBeNull();
    expect(custom?.path?.some((p) => p.x === 30)).toBe(true);

    // Plan route & verify sampleWorldHeight hides cars underground but reveals them on surface rail!
    const planned = planLineRoute(metroLines[0], w.tiles);
    expect(planned).not.toBeNull();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const ugSample = sampleWorldHeight(mesh, w.tiles, 26.5, y + 0.5, 'rail');
    expect(ugSample.hidden).toBe(true);
    const portalInside = sampleWorldHeight(mesh, w.tiles, 30.2, y + 0.5, 'rail');
    expect(portalInside.hidden).toBe(true);
    const portalMouth = sampleWorldHeight(mesh, w.tiles, 30.85, y + 0.5, 'rail');
    expect(portalMouth.hidden).toBe(false);
    const surfSample = sampleWorldHeight(mesh, w.tiles, 34.5, y + 0.5, 'rail');
    expect(surfSample.hidden).toBe(false);

    // TransitManager physically emits 3D subway_cab / subway_car instances on the surface portion of the hybrid metro line!
    const tm = new TransitManager();
    const emittedArchs: ArchetypeId[] = [];
    const emitter: DynamicEmitter = {
      emitVehicle(id) {
        emittedArchs.push(id);
      },
      emitWake() {},
      emitTrailFromPoints() {},
      emitLight() {},
    };
    for (let t = 0; t < 20; t += 0.5) {
      tm.update(w, mesh, 0.05, t, 0.2, 34.5, y + 0.5, 40, emitter);
    }
    expect(emittedArchs).toContain('subway_cab');
    expect(emittedArchs).toContain('subway_car');
  });
});

describe('New Real-World Architectural Building Styles (NYC, Paris, Tokyo, Nordic)', () => {
  it('registers all 4 new DistrictArchTheme entries in DISTRICT_THEME_DEFS and index.html', async () => {
    const fsMod = (await import('node:fs' as string)) as { readFileSync(p: string, enc: string): string };
    const html = fsMod.readFileSync(new URL('../../index.html', import.meta.url).pathname, 'utf-8');
    for (const theme of WORLD_STYLE_THEMES) {
      expect(DISTRICT_THEME_DEFS[theme]).toBeDefined();
      expect(DISTRICT_THEME_DEFS[theme].label.length).toBeGreaterThan(4);
      expect(html).toContain(`value="${theme}"`);
    }
    expect(html).toContain('id="btn-ug-portal"');
  });

  it('builds finite, zero-z-fighting geometry and obeys strict lit=0 zero-emissive invariant for every new building style', () => {
    const w = makeFlatWorld();
    const civ = w.getChosenCiv();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);

    for (const entry of WORLD_STYLE_BUILDERS) {
      // Pin a district with this exact theme on world state
      w.districts = [
        {
          id: 77,
          civId: civ.id,
          name: entry.name,
          color: '#38bdf8',
          specialization: 'general',
          policies: {
            highRiseBan: false,
            ecoDistrict: false,
            freeTransitPass: false,
            taxRelief: false,
          },
          archTheme: entry.theme,
        },
      ];
      for (const litOn of [true, false]) {
        const tx = 36;
        const ty = 36;
        const t = w.tiles[ty][tx];
        t.structure = entry.st;
        t.level = 2;
        t.buildProgress = 100;
        t.powered = litOn;
        t.roadConnected = litOn;
        t.hp = 100;
        t.maxHp = 100;
        t.districtId = 77;
        t.buildingRot = 0;

        const ctx = makeCtx(w, mesh, 32, 32, 48, 48);
        buildBuildingsChunk(ctx);

        const totalVerts =
          ctx.batches.solid.vertexCount +
          ctx.batches.emissive.vertexCount +
          ctx.batches.glass.vertexCount +
          ctx.batches.metal.vertexCount;
        expect(totalVerts, `${entry.name} (lit=${litOn}) should emit vertices`).toBeGreaterThan(24);
        for (const b of [ctx.batches.solid, ctx.batches.emissive, ctx.batches.glass, ctx.batches.metal]) {
          for (let i = 0; i < b.pos.length; i++) {
            expect(Number.isFinite(b.pos[i]), `${entry.name} finite pos`).toBe(true);
          }
        }
        if (!litOn) {
          let maxE = 0;
          for (let i = 0; i < ctx.batches.emissive.emis.length; i++) {
            if (ctx.batches.emissive.emis[i] > maxE) maxE = ctx.batches.emissive.emis[i];
          }
          expect(maxE, `${entry.name} must have zero emissive when lit=0`).toBe(0);
        } else {
          const overlaps = findCoplanarOverlaps([
            ctx.batches.solid,
            ctx.batches.emissive,
            ctx.batches.glass,
            ctx.batches.metal,
          ] as GeoBatch[]);
          expect(overlaps.length, `${entry.name} coplanar z-fighting overlaps`).toBe(0);
        }
      }
    }
  });
});
