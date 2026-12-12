/**
 * Street props per district specialty (docs/features/district-identity.md): they appear only on lots inside a district
 * of that specialty, stay sparse, deterministic and inside the lot, keep to the emissive bands, and are near-only LOD detail.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { districtPropPlan, PROP_CHANCE } from '../render3d/buildings/districtDressing.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import type { GeoBatch } from '../render3d/geoKit.ts';
import { WorldState } from '../sim/engine.ts';
import { IDENTITY_SPECS } from '../sim/districtIdentity.ts';
import type { DistrictSpecialization, StructureType } from '../types.ts';
import { OX, OY, ctxFor, countDegenerate, place, resetPatch, resetTile } from './helpers/render3dProbe.ts';

const SHOPS: StructureType[] = ['bistro', 'market', 'boutique_arcade', 'cocktail_bar'];
const X0 = OX - 4; // keep the whole patch inside chunk (1,1), which spans tiles 16..31
const X1 = OX + 5;
const D_RIGHT = OX; // district covers X0..OX; tiles OX+1..X1 stay outside it

interface V { x: number; z: number; e: number }

function verts(b: GeoBatch): V[] {
  const out: V[] = [];
  const pos = b.pos;
  const em = b.emis;
  for (let i = 0; i < pos.length; i += 3) out.push({ x: pos[i], z: pos[i + 2], e: em.length > i / 3 ? em[i / 3] : 0 });
  return out;
}
const key = (v: V): string => `${v.x.toFixed(4)}|${v.z.toFixed(4)}|${v.e.toFixed(3)}`;
function allVerts(b: ChunkBatches, lod: 'near' | 'core'): V[] {
  const out: V[] = [];
  for (const k of ['solid', 'emissive', 'glass', 'metal'] as const) {
    const bat = b[k];
    if (lod === 'near') {
      if (bat.lodNear) out.push(...verts(bat.lodNear));
    } else {
      out.push(...verts(bat));
    }
  }
  return out;
}

describe('district street props', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });

  /** A street of shops (y = OY-4..OY-2) and houses (OY+2), roads at OY-1; district over tiles X0..D_RIGHT. */
  function layout(spec: DistrictSpecialization | null, powered = true, inDistrict = true): void {
    resetPatch(world);
    for (let y = OY - 5; y <= OY + 5; y++) for (let x = X0; x <= X1; x++) resetTile(world.tiles[y][x]);
    let n = 0;
    for (let x = X0; x <= X1; x++) {
      for (let y = OY - 4; y <= OY - 2; y++) {
        const t = place(world, x, y, SHOPS[n++ % SHOPS.length], 3, powered, 2);
        t.zone = 'commercial';
      }
      world.tiles[OY - 1][x].structure = 'road';
      const h = place(world, x, OY + 2, 'house', 3, powered, 2);
      h.zone = 'residential';
    }
    if (spec) {
      const d = world.createDistrict(1);
      d.specialization = spec;
      if (inDistrict) {
        for (let y = OY - 5; y <= OY + 5; y++) for (let x = X0; x <= D_RIGHT; x++) world.tiles[y][x].districtId = d.id;
      }
    }
  }

  function buildWithLod(): ChunkBatches {
    world.markAllRenderDirty();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = ctxFor(world, mesh, 1, 1);
    for (const k of ['solid', 'emissive', 'glass', 'metal'] as const) ctx.batches[k].enableLod();
    buildBuildingsChunk(ctx);
    return ctx.batches;
  }
  const nearCount = (b: ChunkBatches): number => allVerts(b, 'near').length;
  const coreCount = (b: ChunkBatches): number => allVerts(b, 'core').length;

  it('plans nothing for non-identity specialties, and is deterministic', () => {
    for (const s of ['general', 'residential', 'commercial', 'industrial', undefined] as Array<DistrictSpecialization | undefined>) {
      expect(districtPropPlan(s, 12, 34, 'commercial')).toEqual([]);
    }
    for (const s of IDENTITY_SPECS) {
      for (let i = 0; i < 40; i++) {
        expect(districtPropPlan(s, i, 7, 'commercial')).toEqual(districtPropPlan(s, i, 7, 'commercial'));
      }
    }
  });

  // [review-fix] L1: shares were raised (props were nearly invisible), so the ceilings moved: a lot may still carry at
  // most three props and the average stays under 1.6 per lot, but a district must now read as different at a glance.
  it('keeps the prop share bounded (no lot gets more than three, and most plans are small)', () => {
    for (const s of IDENTITY_SPECS) {
      let lotsWith = 0;
      let total = 0;
      const N = 2000;
      for (let i = 0; i < N; i++) {
        const p = districtPropPlan(s, i % 50, Math.floor(i / 50), 'commercial', { st: 'bistro', waterside: true });
        total += p.length;
        if (p.length > 0) lotsWith++;
        expect(p.length).toBeLessThanOrEqual(3);
      }
      expect(total / N).toBeLessThan(1.6);
      expect(lotsWith / N).toBeGreaterThan(0.4); // noticeable: well over a third of eligible lots
    }
    expect(PROP_CHANCE.food_truck + PROP_CHANCE.neon_arch).toBeLessThan(0.75);
    expect(PROP_CHANCE.lantern_string).toBeLessThan(0.5);
  });

  it('night market trucks and arches only go on shops, never on houses (houses may get lantern strings)', () => {
    for (let i = 0; i < 300; i++) expect(districtPropPlan('night_market', i, 3, 'residential')).toEqual([]);
    for (let i = 0; i < 300; i++) {
      const p = districtPropPlan('night_market', i, 3, 'residential', { st: 'house' });
      expect(p).not.toContain('food_truck');
      expect(p).not.toContain('neon_arch');
    }
  });

  // [review-fix] L1: the Night Market has few real shops, so the other street frontage gets lantern strings.
  it('night market lantern strings go on residential / department-store frontage only, never on offices, banks or industry', () => {
    let hits = 0;
    for (let i = 0; i < 400; i++) if (districtPropPlan('night_market', i, 8, 'residential', { st: 'apartment' }).includes('lantern_string')) hits++;
    expect(hits).toBeGreaterThan(100);
    for (const st of ['office_tower', 'bank', 'stock_exchange', 'warehouse', 'factory', 'hospital', 'town_hall'] as StructureType[]) {
      for (let i = 0; i < 300; i++) expect(districtPropPlan('night_market', i, 8, 'commercial', { st })).toEqual([]);
    }
    for (const spec of ['arts_district', 'financial_district', 'historic_waterfront'] as const) {
      for (let i = 0; i < 100; i++) expect(districtPropPlan(spec, i, 8, 'residential', { st: 'apartment' })).not.toContain('lantern_string');
    }
  });

  // [review-fix] L1: zone === 'commercial' also holds office towers and banks, which are not market stalls.
  it('night market trucks and arches need a real shop, market or night venue, not an office tower on commercial land', () => {
    for (const st of ['office_tower', 'bank', 'stock_exchange', 'business_park'] as StructureType[]) {
      for (let i = 0; i < 200; i++) expect(districtPropPlan('night_market', i, 5, 'commercial', { st })).toEqual([]);
    }
    for (const st of ['house', 'apartment'] as StructureType[]) {
      for (let i = 0; i < 200; i++) {
        const p = districtPropPlan('night_market', i, 5, 'commercial', { st });
        expect(p).not.toContain('food_truck');
        expect(p).not.toContain('neon_arch');
      }
    }
    for (const st of ['bistro', 'market', 'grocer', 'tavern', 'taproom', 'cocktail_bar', 'boutique_arcade', 'emporium', 'jazz_club', 'night_market'] as StructureType[]) {
      let hits = 0;
      for (let i = 0; i < 200; i++) if (districtPropPlan('night_market', i, 5, 'commercial', { st }).length > 0) hits++;
      expect(hits, st).toBeGreaterThan(60); // about 60% of 200 get a truck or an arch
    }
  });

  it('cafe tables need a shop; office towers get none (arts and waterfront)', () => {
    for (const spec of ['arts_district', 'historic_waterfront'] as const) {
      for (let i = 0; i < 300; i++) expect(districtPropPlan(spec, i, 9, 'commercial', { st: 'office_tower' })).not.toContain('cafe_tables');
      let shopHits = 0;
      for (let i = 0; i < 300; i++) if (districtPropPlan(spec, i, 9, 'commercial', { st: 'bistro' }).includes('cafe_tables')) shopHits++;
      expect(shopHits).toBeGreaterThan(80);
    }
  });

  it('historic waterfront widens to any lot beside water, a quay or a plaza (cafe tables) and lights more lanterns there', () => {
    let tablesInland = 0;
    let tablesQuay = 0;
    let lanternInland = 0;
    let lanternQuay = 0;
    for (let i = 0; i < 400; i++) {
      const inland = districtPropPlan('historic_waterfront', i, 4, 'residential', { st: 'house', waterside: false });
      const quay = districtPropPlan('historic_waterfront', i, 4, 'residential', { st: 'house', waterside: true });
      if (inland.includes('cafe_tables')) tablesInland++;
      if (quay.includes('cafe_tables')) tablesQuay++;
      if (inland.includes('lantern')) lanternInland++;
      if (quay.includes('lantern')) lanternQuay++;
    }
    expect(tablesInland).toBe(0);
    expect(tablesQuay).toBeGreaterThan(100);
    expect(lanternQuay).toBeGreaterThan(lanternInland);
  });

  for (const spec of IDENTITY_SPECS) {
    describe(spec, () => {
      it('adds geometry only to near-detail LOD (core and far unchanged), and only inside the district', () => {
        layout('general');
        const base = buildWithLod();
        const baseCore = coreCount(base);
        const baseNearKeys = new Set(allVerts(base, 'near').map(key));
        layout(spec);
        const got = buildWithLod();
        expect(coreCount(got)).toBe(baseCore); // massing and silhouette untouched
        const added = allVerts(got, 'near').filter((v) => !baseNearKeys.has(key(v)));
        expect(added.length).toBeGreaterThan(0);
        for (const v of added) {
          expect(v.x).toBeGreaterThanOrEqual(X0 - 0.001);
          expect(v.x).toBeLessThanOrEqual(D_RIGHT + 1 + 0.001); // within the district's tiles
        }
        for (const k of ['solid', 'emissive', 'glass', 'metal'] as const) {
          expect(got[k].lodFar?.vertexCount ?? 0).toBe(base[k].lodFar?.vertexCount ?? 0);
        }
        expect(countDegenerate(got.solid)).toBe(countDegenerate(base.solid));
      });

      it('adds nothing when no tile belongs to the district', () => {
        layout('general');
        const base = nearCount(buildWithLod());
        layout(spec, true, false);
        expect(nearCount(buildWithLod())).toBe(base);
      });

      it('is deterministic', () => {
        layout(spec);
        const a = allVerts(buildWithLod(), 'near').map(key).join(',');
        layout(spec);
        const b = allVerts(buildWithLod(), 'near').map(key).join(',');
        expect(a).toBe(b);
      });

      it('keeps emissive in its band, and nothing lights up on unpowered lots', () => {
        layout('general');
        const baseKeys = new Set(allVerts(buildWithLod(), 'near').map(key));
        layout(spec);
        const added = allVerts(buildWithLod(), 'near').filter((v) => !baseKeys.has(key(v)));
        const glowing = added.filter((v) => v.e > 0);
        if (spec === 'night_market') {
          expect(glowing.length).toBeGreaterThan(0);
          for (const v of glowing) {
            expect(v.e).toBeGreaterThanOrEqual(0.9);
            expect(v.e).toBeLessThanOrEqual(2.0);
          }
        } else if (spec === 'financial_district' || spec === 'historic_waterfront') {
          expect(glowing.length).toBeGreaterThan(0);
          for (const v of glowing) expect(v.e).toBeGreaterThanOrEqual(2.5);
        } else {
          expect(glowing.length).toBe(0); // arts props are unlit
        }
        layout('general', false);
        const darkBase = new Set(allVerts(buildWithLod(), 'near').map(key));
        layout(spec, false);
        const darkAdded = allVerts(buildWithLod(), 'near').filter((v) => !darkBase.has(key(v)));
        expect(darkAdded.filter((v) => v.e > 0)).toEqual([]);
      });
    });
  }

  it('does not change anything for a general district', () => {
    layout(null);
    const none = nearCount(buildWithLod());
    layout('general');
    expect(nearCount(buildWithLod())).toBe(none);
  });
});
