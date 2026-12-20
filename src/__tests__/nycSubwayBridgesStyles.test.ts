import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { DISTRICT_THEME_DEFS } from '../sim/districts.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { emitBridgeTile } from '../render3d/roads/bridges.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import {
  WORLD_STYLE_BUILDERS,
  WORLD_STYLE_THEMES,
  describeExplicitWorldStyleBuilding,
} from '../render3d/buildings/worldStyles.ts';
import { Frame, type Lot } from '../render3d/buildings/kit.ts';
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

const realWorldThemes = new Set(['nyc_brownstone', 'parisian_haussmann', 'tokyo_modern', 'nordic_timber']);
// The six catalog-700 themes: 35 buildings each, split 8 low / 11 medium / 16 high density.
const catalogThemes = new Set(['hong_kong_kowloon', 'chicago_prairie', 'gulf_arabesque', 'latin_colonial', 'dutch_canal', 'ottoman_bosphorus']);
const perTheme = (theme: string, world: number, catalog: number, classic: number): number => (realWorldThemes.has(theme) ? world : catalogThemes.has(theme) ? catalog : classic);

describe('All 8 Architectural Building Styles (NYC, Paris, Tokyo, Nordic + Classic Themes)', () => {
  it('registers all 8 DistrictArchTheme entries in DISTRICT_THEME_DEFS and index.html', async () => {
    const fsMod = (await import('node:fs' as string)) as { readFileSync(p: string, enc: string): string };
    const html = fsMod.readFileSync(new URL('../../index.html', import.meta.url).pathname, 'utf-8');
    expect(WORLD_STYLE_THEMES.size).toBe(17);
    for (const theme of WORLD_STYLE_THEMES) {
      expect(DISTRICT_THEME_DEFS[theme]).toBeDefined();
      expect(DISTRICT_THEME_DEFS[theme].label.length).toBeGreaterThan(4);
      expect(html).toContain(`value="${theme}"`);
    }
    expect(html).toContain('id="btn-ug-portal"');
  });

  it('has the expected style counts and every theme dispatches its whole catalog', () => {
    const skyscrapers = WORLD_STYLE_BUILDERS.filter((e) => e.skyscraper);
    expect(skyscrapers.length).toBe(274);
    expect(WORLD_STYLE_BUILDERS.length).toBe(578);

    for (const theme of WORLD_STYLE_THEMES) {
      const inTheme = WORLD_STYLE_BUILDERS.filter((e) => e.theme === theme);
      expect(inTheme.length, `${theme} total builder count`).toBe(perTheme(theme, 57, 35, 20));
      expect(inTheme.filter((e) => e.density === 1).length, `${theme} D1 count`).toBe(perTheme(theme, 13, 8, 4));
      expect(inTheme.filter((e) => e.density === 2).length, `${theme} D2 count`).toBe(perTheme(theme, 17, 11, 6));
      expect(inTheme.filter((e) => e.density === 3).length, `${theme} D3 count`).toBe(perTheme(theme, 27, 16, 10));
    }

    // Verify all 8 themes dispatch rich variety across Low (D1), Medium (D2), and High (D3 / Age 3) densities
    for (const theme of WORLD_STYLE_THEMES) {
      const seenD1 = new Set<string>();
      const seenD2 = new Set<string>();
      const seenD3 = new Set<string>();
      const d3Level = theme === 'brick_art_deco' ? 4 : 3;
      const familyLabels = new Set(WORLD_STYLE_BUILDERS.filter((e) => e.theme === theme && e.silhouette !== undefined).map((e) => e.label));
      const hasRound = familyLabels.size > 0;
      for (let tx = 5; tx < 320; tx++) {
        for (const st of ['house', 'market', 'tavern'] as const) {
          const info = describeExplicitWorldStyleBuilding(st, tx, 20, 1, 1, 1, theme);
          if (info) seenD1.add(info.label);
        }
        for (const st of ['townhouse', 'villa', 'bank', 'apartment', 'emporium'] as const) {
          const info = describeExplicitWorldStyleBuilding(st, tx, 25, 1, 1, 2, theme);
          if (info) seenD2.add(info.label);
        }
        const info3 = describeExplicitWorldStyleBuilding('office_tower', tx, 30, 3, 3, d3Level, theme);
        if (info3) seenD3.add(info3.label);
        // Tower families (round, stepped) only stand on single-tile lots (see towerSilhouetteSpacing.test.ts), so a 1x1 row is scanned
        // as well; without it the round designs of Hong Kong, Gulf and Ottoman would be unreachable here.
        if (hasRound) {
          for (const st of ['office_tower', 'apartment', 'bank'] as const) {
            const info1 = describeExplicitWorldStyleBuilding(st, tx, 31, 1, 1, d3Level, theme);
            if (info1 && familyLabels.has(info1.label)) seenD3.add(info1.label);
          }
        }
      }
      expect(seenD1.size, `${theme} D1 dispatched variety`).toBeGreaterThanOrEqual(perTheme(theme, 13, 8, 4));
      expect(seenD2.size, `${theme} D2 dispatched variety`).toBeGreaterThanOrEqual(perTheme(theme, 17, 11, 6));
      expect(seenD3.size, `${theme} D3 skyscraper dispatched variety`).toBe(perTheme(theme, 27, 16, 10));
    }
  });

  for (const theme of WORLD_STYLE_THEMES) {
    it(`directly builds every ${theme} style building cleanly across 1x1, 2x2, and 3x3 lots with zero z-fighting, strict bounds, LOD crown retention, and lit=0 zero-emissive`, () => {
      const w = makeFlatWorld();
      const civ = w.getChosenCiv();
      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
      const inThemeBuilders = WORLD_STYLE_BUILDERS.filter((e) => e.theme === theme);
      const triCounts = new Map<string, number>();
      const overlapFailures: string[] = [];
      const degenFailures: string[] = [];

      for (const entry of inThemeBuilders) {
        const sizes: Array<[number, number]> = entry.skyscraper ? [[1, 1], [2, 2], [3, 3]] : [[1, 1], [2, 2]];
        for (const [lotW, lotH] of sizes) {
          for (const litOn of [true, false]) {
            const tx = 40;
            const ty = 40;
            const b = {
              s: new GeoBatch(),
              e: new GeoBatch(),
              g: new GeoBatch(),
              m: new GeoBatch(),
            };
            b.s.enableLod();
            b.e.enableLod();
            b.g.enableLod();
            b.m.enableLod();

            const cx = tx + lotW * 0.5;
            const cz = ty + lotH * 0.5;
            const f = new Frame(b, cx, cz, 0, 0);
            const tile = w.tiles[ty][tx];
            tile.structure = entry.st;
            tile.level = entry.skyscraper ? 3 : 2;
            tile.buildProgress = 100;
            tile.powered = litOn;
            tile.roadConnected = litOn;

            const lot: Lot = {
              t: tile,
              st: entry.st,
              tx,
              ty,
              w: lotW,
              h: lotH,
              hu: lotW * 0.5,
              hv: lotH * 0.5,
              y0: 0,
              f,
              era: 5,
              level: entry.skyscraper ? 3 : 2,
              density: entry.density,
              style: 'glass',
              theme: entry.theme,
              lit: litOn ? 0.72 : 0,
              abandoned: false,
              damaged: false,
              scorched: false,
              waterSides: [false, false, false, false],
              railSides: [false, false, false, false],
              waterWorld: [false, false, false, false],
              railWorld: [false, false, false, false],
              season: 'Summer',
              r: (salt: number) => (((tx * 73 + ty * 31 + salt * 19) % 997) / 997),
              civCol: [0.3, 0.6, 0.9],
              tiles: w.tiles,
              mesh,
              state: w,
            };

            entry.fn(lot);

            const coreBats = [b.s, b.e, b.g, b.m];
            const nearBats = [b.s, b.e, b.g, b.m, b.s.lodNear!, b.e.lodNear!, b.g.lodNear!, b.m.lodNear!];
            const farBats = [b.s, b.e, b.g, b.m, b.s.lodFar!, b.e.lodFar!, b.g.lodFar!, b.m.lodFar!];

            let totalVerts = 0;
            let maxNearY = 0;
            let maxFarY = 0;
            let boundsFailure: string | null = null;
            const minX = tx - 0.025;
            const maxX = tx + lotW + 0.025;
            const minZ = ty - 0.025;
            const maxZ = ty + lotH + 0.025;

            for (const bat of nearBats) {
              totalVerts += bat.vertexCount;
              const pos = bat.pos;
              let degenCount = 0;
              for (let i = 0; i < pos.length; i += 9) {
                const ax = pos[i + 3] - pos[i], ay = pos[i + 4] - pos[i + 1], az = pos[i + 5] - pos[i + 2];
                const bx = pos[i + 6] - pos[i], by = pos[i + 7] - pos[i + 1], bz = pos[i + 8] - pos[i + 2];
                const a2 = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
                if (a2 <= 1e-8) degenCount++;
              }
              if (degenCount > 0 && litOn) {
                degenFailures.push(`${entry.name} ${lotW}x${lotH}: ${degenCount} degenerate tris`);
              }
              // Plain comparisons, one expect() per build below: six expect() calls with an eagerly built message per
              // vertex made this loop the dominant cost of the file (millions of calls). Same invariants, and a failure
              // still names the entry, the lot and the first bound that broke.
              for (let i = 0; i < pos.length; i += 3) {
                const x = pos[i];
                const y = pos[i + 1];
                const z = pos[i + 2];
                if (boundsFailure === null) {
                  if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) boundsFailure = `non-finite vertex (${x}, ${y}, ${z})`;
                  else if (x < minX) boundsFailure = `x ${x} < minX ${minX}`;
                  else if (x > maxX) boundsFailure = `x ${x} > maxX ${maxX}`;
                  else if (z < minZ) boundsFailure = `z ${z} < minZ ${minZ}`;
                  else if (z > maxZ) boundsFailure = `z ${z} > maxZ ${maxZ}`;
                  else if (y < -1e-5) boundsFailure = `y ${y} < 0`;
                }
                if (y > maxNearY) maxNearY = y;
              }
            }
            expect(boundsFailure, `${entry.name} ${lotW}x${lotH} vertices finite and inside the lot`).toBeNull();
            for (const bat of farBats) {
              const pos = bat.pos;
              for (let i = 1; i < pos.length; i += 3) {
                if (pos[i] > maxFarY) maxFarY = pos[i];
              }
            }

            expect(totalVerts, `${entry.name} ${lotW}x${lotH} emits vertices`).toBeGreaterThan(60);
            expect(totalVerts / 3, `${entry.name} ${lotW}x${lotH} stays within 12k triangle budget`).toBeLessThan(12000);
            expect(maxFarY, `${entry.name} ${lotW}x${lotH} lodFar retains skyline crown`).toBeGreaterThanOrEqual(maxNearY - 0.09);

            if (entry.skyscraper && lotW === 2 && litOn) {
              expect(maxNearY, `${entry.name} 2x2 skyscraper rises tall`).toBeGreaterThan(1.0);
              triCounts.set(entry.name, Math.round(totalVerts / 3));
            }

            if (!litOn) {
              let maxE = 0;
              for (const eb of [b.e, b.e.lodNear!, b.e.lodFar!, b.g, b.g.lodNear!, b.g.lodFar!]) {
                for (let i = 0; i < eb.emis.length; i++) {
                  if (eb.emis[i] > maxE) maxE = eb.emis[i];
                }
              }
              expect(maxE, `${entry.name} ${lotW}x${lotH} must emit zero emissive when lit=0`).toBe(0);
            } else {
              let maxE = 0;
              for (const eb of [b.e, b.e.lodNear!, b.g, b.g.lodNear!]) {
                for (let i = 0; i < eb.emis.length; i++) {
                  if (eb.emis[i] > maxE) maxE = eb.emis[i];
                }
              }
              expect(maxE, `${entry.name} ${lotW}x${lotH} glows at night when powered`).toBeGreaterThan(0);

              const overlaps = findCoplanarOverlaps([...coreBats, b.s.lodNear!, b.e.lodNear!, b.g.lodNear!, b.m.lodNear!]);
              if (overlaps.length > 0) {
                overlapFailures.push(`${entry.name} ${lotW}x${lotH}: ${overlaps.length} overlaps (${JSON.stringify(overlaps[0])})`);
              }
            }
          }
        }
      }
      expect(degenFailures, `zero degenerate triangles across all ${theme} style buildings`).toEqual([]);
      expect(overlapFailures, `zero coplanar z-fighting across all ${theme} style buildings`).toEqual([]);
      expect(civ.id).toBeGreaterThanOrEqual(0);
      expect(triCounts.size, `${theme} skyscrapers with distinct triangle counts`).toBe(inThemeBuilders.filter((e) => e.skyscraper).length);
    }, 420_000);
  }

  it('builds finite, zero-z-fighting geometry and obeys strict lit=0 zero-emissive invariant via chunk pipeline for every theme', () => {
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
        let nonFinite = -1;
        for (const b of [ctx.batches.solid, ctx.batches.emissive, ctx.batches.glass, ctx.batches.metal]) {
          const pos = b.pos;
          for (let i = 0; i < pos.length && nonFinite < 0; i++) {
            if (!Number.isFinite(pos[i])) nonFinite = i;
          }
        }
        expect(nonFinite, `${entry.name} (lit=${litOn}) finite pos (first bad coordinate index)`).toBe(-1);
        if (!litOn) {
          let maxE = 0;
          for (const eb of [ctx.batches.emissive, ctx.batches.glass]) {
            for (let i = 0; i < eb.emis.length; i++) {
              if (eb.emis[i] > maxE) maxE = eb.emis[i];
            }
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
  }, 420_000);
});
