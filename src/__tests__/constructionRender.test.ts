import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk, STRUCTURE_COVERAGE } from '../render3d/buildings3d.ts';
import {
  computeConstructionLayout,
  targetConstructionHeight,
} from '../render3d/buildings/constructionLayout.ts';
import { CHUNK, ELEV_UNIT } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import { WorldState } from '../sim/engine.ts';
import { classifyConstructionTier, type ConstructionTier } from '../sim/construction.ts';
import type { DistrictArchTheme, StructureType, Tile } from '../types.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { countDegenerate, findCoplanarOverlaps, maxEmis, OX, OY, resetPatch } from './helpers/render3dProbe.ts';

const LOD_KEYS = ['solid', 'emissive', 'glass', 'metal'] as const;

interface SiteSpec {
  label: string;
  st: StructureType;
  w: number;
  h: number;
  level: 1 | 2 | 3;
  density: 1 | 2 | 3;
  expectedTier: ConstructionTier;
  expectMega?: boolean;
  era?: 1 | 2 | 3 | 4 | 5;
}

const TEST_SITES: SiteSpec[] = [
  // Small tier
  { label: 'small house 1x1', st: 'house', w: 1, h: 1, level: 1, density: 1, expectedTier: 'small', era: 2 },
  { label: 'small market 1x1', st: 'market', w: 1, h: 1, level: 1, density: 1, expectedTier: 'small', era: 3 },
  // Medium tier
  { label: 'medium townhouse 1x1', st: 'townhouse', w: 1, h: 1, level: 2, density: 2, expectedTier: 'medium', era: 4 },
  { label: 'medium hospital 2x2', st: 'hospital', w: 2, h: 2, level: 2, density: 2, expectedTier: 'medium', era: 4 },
  { label: 'medium factory 2x2', st: 'factory', w: 2, h: 2, level: 2, density: 2, expectedTier: 'medium', era: 4 },
  // Large & Mega tier
  { label: 'large office_tower 1x1', st: 'office_tower', w: 1, h: 1, level: 3, density: 3, expectedTier: 'large', era: 5 },
  { label: 'large apartment D3 2x2', st: 'apartment', w: 2, h: 2, level: 3, density: 3, expectedTier: 'large', era: 5 },
  { label: 'mega stadium 2x2', st: 'stadium', w: 2, h: 2, level: 2, density: 3, expectedTier: 'large', expectMega: true, era: 5 },
  { label: 'mega neon_casino 3x3', st: 'neon_casino', w: 3, h: 3, level: 3, density: 3, expectedTier: 'large', expectMega: true, era: 5 },
  { label: 'mega solar_colossus 4x4', st: 'solar_colossus', w: 4, h: 4, level: 3, density: 3, expectedTier: 'large', expectMega: true, era: 5 },
];

const STAGES_PROGRESS = [10, 35, 62, 88] as const;

function makeBatches(lod: boolean): ChunkBatches {
  const nb = (): GeoBatch => (lod ? new GeoBatch().enableLod() : new GeoBatch());
  return {
    solid: nb(),
    emissive: nb(),
    glass: nb(),
    metal: nb(),
    beam: new GeoBatch(),
    ground: new GeoBatch(),
    water: new GeoBatch(),
  };
}

function stampSite(
  world: WorldState,
  spec: SiteSpec,
  progress: number,
  powered: boolean,
  rot: 0 | 1 | 2 | 3 = 0,
  theme: DistrictArchTheme = 'auto_era'
): Tile {
  resetPatch(world);
  // Extra clear for 4x4 footprints
  for (let y = OY - 2; y <= OY + 5; y++) {
    for (let x = OX - 2; x <= OX + 5; x++) {
      const t = world.tiles[y][x];
      t.structure = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.districtId = null;
    }
  }
  if (theme !== 'auto_era') {
    world.districts = [{ id: 1, name: 'Test', color: '#3b82f6', archTheme: theme } as WorldState['districts'][number]];
  }
  const primary = world.tiles[OY][OX];
  for (let dy = 0; dy < spec.h; dy++) {
    for (let dx = 0; dx < spec.w; dx++) {
      const t = world.tiles[OY + dy][OX + dx];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = spec.st;
      t.level = spec.level;
      t.zoneDensity = spec.density;
      t.structureEra = (spec.era ?? 4) as Tile['structureEra'];
      t.buildProgress = progress;
      t.powered = powered;
      t.missingUtility = powered ? 'none' : 'power';
      t.buildingRot = rot;
      t.districtId = theme !== 'auto_era' ? 1 : null;
      if (spec.w > 1 || spec.h > 1) {
        t.multiTileOrigin = { x: OX, y: OY };
        t.multiTileSize = { w: spec.w, h: spec.h };
      }
    }
  }
  return primary;
}

function buildSiteChunk(world: WorldState, mesh: TerrainMeshCache, lod = false): ChunkBatches {
  world.markAllRenderDirty();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const cx = Math.floor(OX / CHUNK);
  const cy = Math.floor(OY / CHUNK);
  const batches = makeBatches(lod);
  buildBuildingsChunk({
    state: world,
    tiles: world.tiles,
    mesh,
    x0: cx * CHUNK,
    y0: cy * CHUNK,
    x1: (cx + 1) * CHUNK,
    y1: (cy + 1) * CHUNK,
    season: 'Summer',
    batches,
  });
  return batches;
}

function totalTris(b: ChunkBatches): number {
  return LOD_KEYS.reduce((acc, k) => acc + b[k].vertexCount / 3, 0);
}

function maxWorldY(b: ChunkBatches): number {
  let maxY = -Infinity;
  for (const k of LOD_KEYS) {
    const pos = b[k].pos;
    for (let i = 1; i < pos.length; i += 3) {
      if (pos[i] > maxY) maxY = pos[i];
    }
  }
  return maxY;
}

function assertFiniteUnitNormalsAndNonDegenerate(b: ChunkBatches, label: string): void {
  for (const k of LOD_KEYS) {
    const bat = b[k];
    // Plain loops, one assertion each: an expect() per coordinate and per normal cost hundreds of thousands of
    // assertions across the sweeps and pushed this file past its time limit on CI.
    const pos = bat.pos;
    let nonFinite = 0;
    for (let i = 0; i < pos.length; i++) {
      if (!Number.isFinite(pos[i])) nonFinite++;
    }
    expect(nonFinite, `${label} ${k} non-finite position values`).toBe(0);
    const nor = bat.nor;
    let worstNormalError = 0;
    for (let i = 0; i < nor.length; i += 3) {
      const err = Math.abs(Math.hypot(nor[i], nor[i + 1], nor[i + 2]) - 1);
      if (Number.isNaN(err)) {
        worstNormalError = NaN; // a NaN normal fails the check below
        break;
      }
      if (err > worstNormalError) worstNormalError = err;
    }
    expect(worstNormalError, `${label} ${k} unit normal`).toBeLessThan(1e-3);
    expect(countDegenerate(bat), `${label} ${k} zero degenerate tris`).toBe(0);
  }
}

describe('static 3D construction sites (constructionSite3d.ts)', () => {
  const world = new WorldState();
  const mesh = new TerrainMeshCache();

  it('all 3 tiers x 4 stages x lit/dark: finite unit geometry, zero coplanar strict hits, valid emissive bands & dark-lot invariant', () => {
    for (const spec of TEST_SITES) {
      expect(classifyConstructionTier(spec.st, spec.w, spec.h, spec.level, spec.density)).toBe(spec.expectedTier);

      for (const progress of STAGES_PROGRESS) {
        for (const powered of [false, true]) {
          const tag = `${spec.label} p=${progress} lit=${powered}`;
          stampSite(world, spec, progress, powered, 0);
          const b = buildSiteChunk(world, mesh, false);
          const allBats = [b.solid, b.emissive, b.glass, b.metal];

          expect(totalTris(b), `${tag} emits triangles`).toBeGreaterThan(20);
          assertFiniteUnitNormalsAndNonDegenerate(b, tag);

          // Zero coplanar z-fighting under strict (2e-5) and loose (1e-3) probes
          expect(coplanarHits(allBats, COPLANAR_STRICT), `${tag} COPLANAR_STRICT`).toBe(0);
          expect(findCoplanarOverlaps(allBats).length, `${tag} findCoplanarOverlaps`).toBe(0);

          if (!powered) {
            // Dark-lot zero emissive invariant across EVERY batch
            expect(maxEmis(b), `${tag} zero emissive when unpowered`).toBe(0);
            expect(b.emissive.vertexCount, `${tag} empty emissive batch when unpowered`).toBe(0);
          } else {
            // Valid materials3d.ts bands: never >= 0.90 on construction windows
            for (const bat of allBats) {
              for (let i = 0; i < bat.emis.length; i++) {
                const e = bat.emis[i];
                if (e > 0) {
                  expect(e, `${tag} window emissive < 0.90`).toBeLessThan(0.9);
                  const validOffice = e >= 0.14 && e <= 0.22;
                  const validRes = e >= 0.25 && e <= 0.55;
                  expect(validOffice || validRes, `${tag} emissive ${e} in valid window band`).toBe(true);
                }
              }
            }
          }
        }
      }
    }
  }, 30_000);

  it('LOD parity & reduction: near === plain, far < near, and detail() emits zero emissives', () => {
    const lodSpecs: SiteSpec[] = [
      TEST_SITES[0], // small house
      TEST_SITES[2], // medium townhouse
      TEST_SITES[5], // large office_tower
      TEST_SITES[8], // mega neon_casino 3x3
    ];

    for (const spec of lodSpecs) {
      for (const progress of STAGES_PROGRESS) {
        const tag = `LOD ${spec.label} p=${progress}`;
        stampSite(world, spec, progress, true, 0);
        const plain = buildSiteChunk(world, mesh, false);
        const lod = buildSiteChunk(world, mesh, true);

        let plainT = 0;
        let coreT = 0;
        let nearT = 0;
        let farT = 0;
        for (const k of LOD_KEYS) {
          plainT += plain[k].vertexCount / 3;
          coreT += lod[k].vertexCount / 3;
          nearT += (lod[k].lodNear?.vertexCount ?? 0) / 3;
          farT += (lod[k].lodFar?.vertexCount ?? 0) / 3;
        }

        // Exact near LOD parity with plain build
        expect(coreT + nearT, `${tag} core+near === plain`).toBe(plainT);
        // detail() strips fine props so far is strictly cheaper than near
        expect(nearT, `${tag} emits near-only detail`).toBeGreaterThan(0);
        expect(coreT + farT, `${tag} far < near`).toBeLessThan(plainT);

        // Zero emissives inside near-only detail() batches (buildingVariety.test.ts:914 invariant)
        for (const k of LOD_KEYS) {
          const nb = lod[k].lodNear!;
          for (let i = 0; i < nb.emis.length; i++) {
            expect(nb.emis[i], `${tag} ${k}.lodNear zero emissive`).toBe(0);
          }
        }
      }
    }
  });

  it('distinct tier silhouettes, crane alignment, and monotonic height progression across stages', () => {
    const baseY = ELEV_UNIT;

    // 1. Small tier: NO tower crane mast rising high above the frame
    {
      const spec = TEST_SITES[0]; // small house
      const layout = computeConstructionLayout(spec.st, spec.w, spec.h, spec.level, spec.density, 62, OX, OY, 0, baseY);
      expect(layout.tier).toBe('small');
      expect(layout.cranes.length).toBe(0);
      stampSite(world, spec, 62, true, 0);
      const b = buildSiteChunk(world, mesh, false);
      const topH = maxWorldY(b) - baseY;
      // House cladding + timber roof trusses stays modest (~0.25..0.38), never towering crane height
      expect(topH).toBeGreaterThan(0.18);
      expect(topH).toBeLessThan(0.5);
    }

    // 2. Medium tier: 1 compact crane mast reaching exact mastTopY
    {
      const spec = TEST_SITES[2]; // medium townhouse
      const layout = computeConstructionLayout(spec.st, spec.w, spec.h, spec.level, spec.density, 35, OX, OY, 0, baseY);
      expect(layout.tier).toBe('medium');
      expect(layout.cranes.length).toBe(1);
      stampSite(world, spec, 35, true, 0);
      const b = buildSiteChunk(world, mesh, false);
      const topH = maxWorldY(b) - baseY;
      // Top of static geometry aligns right at crane mastTopY (no static jib peak poking way above)
      expect(Math.abs(topH - layout.cranes[0].mastTopY)).toBeLessThan(0.015);
      expect(b.metal.vertexCount).toBeGreaterThan(0);
    }

    // 3. Large 3x3 mega: 2 staggered heavy crane masts + leading slip-formed core higher than topFrame
    {
      const spec = TEST_SITES[8]; // neon_casino 3x3
      const layout = computeConstructionLayout(spec.st, spec.w, spec.h, spec.level, spec.density, 35, OX, OY, 0, baseY);
      expect(layout.tier).toBe('large');
      expect(layout.isMega).toBe(true);
      expect(layout.cranes.length).toBe(2);
      expect(layout.cranes[1].mastTopY).toBeGreaterThan(layout.cranes[0].mastTopY + 0.1);
      expect(layout.coreTopY).toBeGreaterThan(layout.topFrame + 0.15);

      stampSite(world, spec, 35, true, 0);
      const b = buildSiteChunk(world, mesh, false);
      const topH = maxWorldY(b) - baseY;
      expect(Math.abs(topH - layout.cranes[1].mastTopY)).toBeLessThan(0.015);
    }

    // 4. Meaningful height & geometry growth from excavation -> framing -> cladding -> finishing
    for (const spec of [TEST_SITES[0], TEST_SITES[3], TEST_SITES[5]]) {
      const heights: number[] = [];
      const triCounts: number[] = [];
      for (const p of STAGES_PROGRESS) {
        stampSite(world, spec, p, true, 0);
        const b = buildSiteChunk(world, mesh, false);
        heights.push(maxWorldY(b) - baseY);
        triCounts.push(totalTris(b));
      }
      // Excavation is strictly lowest; framing/cladding/finishing rise substantially above excavation
      expect(heights[0], `${spec.label} excavation is lowest`).toBeLessThan(heights[1]);
      expect(heights[1], `${spec.label} framing <= finishing`).toBeLessThanOrEqual(heights[3] + 0.02);
      expect(triCounts[0], `${spec.label} excavation has fewer tris than cladding`).toBeLessThan(triCounts[2]);
    }
  });

  it('zero coplanar strict overlaps across all 4 rotations and all 5 district themes', () => {
    const themes: DistrictArchTheme[] = [
      'classical_mediterranean',
      'brick_art_deco',
      'glass_metropolis',
      'living_pantheon',
      'nordic_timber',
    ];
    for (const rot of [0, 1, 2, 3] as const) {
      for (const theme of themes) {
        for (const spec of [TEST_SITES[0], TEST_SITES[2], TEST_SITES[5]]) {
          stampSite(world, spec, 62, true, rot, theme);
          const b = buildSiteChunk(world, mesh, false);
          expect(
            coplanarHits([b.solid, b.emissive, b.glass, b.metal], COPLANAR_STRICT),
            `${spec.label} rot=${rot} theme=${theme}`
          ).toBe(0);
        }
      }
    }
  });

  it('all StructureTypes in STRUCTURE_COVERAGE classify cleanly in computeConstructionLayout & targetConstructionHeight', () => {
    const allTypes = Object.keys(STRUCTURE_COVERAGE) as StructureType[];
    expect(allTypes.length).toBeGreaterThanOrEqual(140);

    for (const st of allTypes) {
      const targetH = targetConstructionHeight(st, 2, 1, 1);
      expect(Number.isFinite(targetH) && targetH > 0, `${st} positive finite targetH`).toBe(true);

      for (const p of STAGES_PROGRESS) {
        const layout = computeConstructionLayout(st, 1, 1, 2, 1, p, OX, OY, 0, ELEV_UNIT);
        expect(['small', 'medium', 'large']).toContain(layout.tier);
        expect(['excavation', 'framing', 'cladding', 'finishing']).toContain(layout.stage);
        expect(Number.isFinite(layout.topFrame) && layout.topFrame > 0, `${st} p=${p} topFrame`).toBe(true);
        expect(Number.isFinite(layout.coreTopY) && layout.coreTopY > 0, `${st} p=${p} coreTopY`).toBe(true);
        for (const cr of layout.cranes) {
          expect(Number.isFinite(cr.mastTopY) && cr.mastTopY > cr.baseY, `${st} p=${p} crane`).toBe(true);
        }
      }
    }
  });
});
