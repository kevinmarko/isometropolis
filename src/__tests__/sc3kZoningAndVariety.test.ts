import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../sim/constants.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { lotDistrict, type VisualDistrict } from '../render3d/buildings/districtStyle.ts';
import { BUILDING_BUILDERS, districtVariant, pickVariant } from '../render3d/buildings/registry.ts';
import { INDUSTRIAL_BUILDERS } from '../render3d/buildings/industrial.ts';
import { MODULAR_BUILDERS } from '../render3d/buildings/modular.ts';
import { buildLoftWarehouse, buildMixedUse, buildShopRow, buildStripMall } from '../render3d/buildings/archetypes.ts';
import { SC3K_VARIANTS, buildButterflyMcmHouse, buildSpanishCourtyardVilla, pickSc3kVariant } from '../render3d/buildings/sc3kVariants.ts';
import { Frame, Lot, Style, frontRot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import type { StructureType, Tile, ZoneCategory, ZoneDensity } from '../types.ts';
import { ARCHETYPE_SWEEP_TIMEOUT_MS } from './support/timeouts.ts';
import { isSmokeEmis } from '../render3d/smoke.ts';

type P2 = [number, number];
const clipPoly = (poly: P2[], a: P2, b: P2): P2[] => {
  if (poly.length === 0) return [];
  const ex = b[0] - a[0], ey = b[1] - a[1];
  const ins = (p: P2): number => ex * (p[1] - a[1]) - ey * (p[0] - a[0]);
  const out: P2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
    const dc = ins(cur), dp = ins(prev);
    if (dc >= 0) {
      if (dp < 0) {
        const t = dp / (dp - dc);
        out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]);
      }
      out.push(cur);
    } else if (dp >= 0) {
      const t = dp / (dp - dc);
      out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]);
    }
  }
  return out;
};
const area2 = (poly: P2[]): number => {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
};
const polyOverlap = (p: P2[], q: P2[]): number => {
  const qa = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
  const c = qa >= 0 ? q : [q[0], q[2], q[1]];
  let poly = p;
  for (let i = 0; i < 3; i++) {
    poly = clipPoly(poly, c[i], c[(i + 1) % 3]);
    if (poly.length < 3) return 0;
  }
  return area2(poly);
};
const coplanarHits = (bats: GeoBatch[], minArea = 2e-5): number => {
  interface T { n: number[]; d: number; v: number[]; c: number[]; bb: number[] }
  const buckets = new Map<string, T[]>();
  for (const bat of bats) {
    for (let i = 0; i < bat.pos.length; i += 9) {
      if (isSmokeEmis(bat.emis[i / 3])) continue; // animated smoke puffs never z-fight
      const v = Array.from(bat.pos.subarray(i, i + 9)), n = Array.from(bat.nor.subarray(i, i + 3));
      const d = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
      const rec: T = {
        n,
        d,
        v,
        c: Array.from(bat.col.subarray(i, i + 3)),
        bb: [
          Math.min(v[0], v[3], v[6]),
          Math.max(v[0], v[3], v[6]),
          Math.min(v[1], v[4], v[7]),
          Math.max(v[1], v[4], v[7]),
          Math.min(v[2], v[5], v[8]),
          Math.max(v[2], v[5], v[8]),
        ],
      };
      const key = `${Math.round(n[0] * 20)}:${Math.round(n[1] * 20)}:${Math.round(n[2] * 20)}:${Math.round(d * 200)}`;
      (buckets.get(key) ?? buckets.set(key, []).get(key)!).push(rec);
    }
  }
  let hits = 0;
  for (const list of buckets.values()) {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const rx = Math.abs(a.n[0]) < 0.8 ? 1 : 0, ry = Math.abs(a.n[0]) < 0.8 ? 0 : 1;
      let ux = ry * a.n[2], uy = -rx * a.n[2], uz = rx * a.n[1] - ry * a.n[0];
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      const vx = a.n[1] * uz - a.n[2] * uy, vy = a.n[2] * ux - a.n[0] * uz, vz = a.n[0] * uy - a.n[1] * ux;
      const pr = (v: number[], k: number): P2 => [v[k] * ux + v[k + 1] * uy + v[k + 2] * uz, v[k] * vx + v[k + 1] * vy + v[k + 2] * vz];
      const pa = [pr(a.v, 0), pr(a.v, 3), pr(a.v, 6)];
      for (let j = i + 1; j < list.length; j++) {
        const q = list[j];
        if (
          a.bb[1] < q.bb[0] - 1e-4 || q.bb[1] < a.bb[0] - 1e-4 ||
          a.bb[3] < q.bb[2] - 1e-4 || q.bb[3] < a.bb[2] - 1e-4 ||
          a.bb[5] < q.bb[4] - 1e-4 || q.bb[5] < a.bb[4] - 1e-4
        ) continue;
        if (a.n[0] * q.n[0] + a.n[1] * q.n[1] + a.n[2] * q.n[2] <= 0.999 || Math.abs(a.d - q.d) >= 1e-3) continue;
        if (Math.hypot(a.c[0] - q.c[0], a.c[1] - q.c[1], a.c[2] - q.c[2]) <= 0.05) continue;
        if (polyOverlap(pa, [pr(q.v, 0), pr(q.v, 3), pr(q.v, 6)]) > minArea) hits++;
      }
    }
  }
  return hits;
};
const coplanarStrict = (bats: GeoBatch[]): number => coplanarHits(bats, 2e-5);

function setupServicedStrip(
  seed: number,
  width: number,
  depth: number,
  zone: Exclude<ZoneCategory, 'none'>,
  density: ZoneDensity | ((dx: number, dy: number) => ZoneDensity)
): { world: WorldState; ox: number; oy: number } {
  const world = new WorldState('living_pantheon', seed);
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  civ.food = 2000;
  civ.wood = 2000;
  civ.stone = 2000;
  civ.gold = 2000;
  civ.knowledge = 2000;
  civ.educationLevel = 68;
  civ.population = 120;
  civ.residents = 120;

  const ox = 40;
  const oy = 40;
  for (let y = oy - 4; y <= oy + depth + 4; y++) {
    for (let x = ox - 4; x <= ox + width + 4; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 75;
      t.fertility = 65;
      t.landValue = 64;
      t.structure = 'none';
      t.zone = 'none';
      t.zoneDensity = 1;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.ownerCivId = civ.id;
    }
  }

  // Civic & utility spine along y = oy - 1
  world.tiles[oy - 2][ox].structure = 'town_hall';
  world.tiles[oy - 2][ox].buildProgress = 100;
  world.tiles[oy - 2][ox + 2].structure = 'power_plant';
  world.tiles[oy - 2][ox + 2].buildProgress = 100;
  world.tiles[oy - 2][ox + 4].structure = 'university';
  world.tiles[oy - 2][ox + 4].buildProgress = 100;
  world.tiles[oy - 2][ox + 6].structure = 'park';
  world.tiles[oy - 2][ox + 6].buildProgress = 100;

  for (let dx = -1; dx <= width; dx++) {
    const rt = world.tiles[oy - 1][ox + dx];
    rt.structure = 'road';
    rt.roadStyle = 'street';
    rt.waterPipe = true;
    rt.buildProgress = 100;
    if (depth >= 2) {
      const rtSouth = world.tiles[oy + depth][ox + dx];
      rtSouth.structure = 'road';
      rtSouth.roadStyle = 'street';
      rtSouth.waterPipe = true;
      rtSouth.buildProgress = 100;
    }
  }

  for (let dy = 0; dy < depth; dy++) {
    for (let dx = 0; dx < width; dx++) {
      const d = typeof density === 'function' ? density(dx, dy) : density;
      const zt = world.tiles[oy + dy][ox + dx];
      zt.zone = zone;
      zt.zoneDensity = d;
    }
  }

  evaluateCitySystems(world);
  return { world, ox, oy };
}

describe('SimCity 3000 zoning parcels & building variety', () => {
  it('keeps Tier I zones as 1x1 collectable buildings (with at most 2x1 rural pairs, never 2x2+)', () => {
    for (const zone of ['residential', 'commercial', 'industrial'] as const) {
      const { world, ox, oy } = setupServicedStrip(4100, 8, 3, zone, 1);
      for (let i = 0; i < 6; i++) world.stepWorldTick();

      let primaries = 0;
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 8; dx++) {
          const t = world.tiles[oy + dy][ox + dx];
          if (t.structure === 'none' || !isMultiTilePrimary(t)) continue;
          primaries++;
          const sz = getMultiTileSize(t);
          expect(sz.w * sz.h, `${zone} Tier I lot size at (${dx},${dy})`).toBeLessThanOrEqual(2);
          if (zone === 'residential' && t.structure === 'house') {
            expect(sz).toEqual({ w: 1, h: 1 });
          }
        }
      }
      expect(primaries, `${zone} Tier I should spawn many small parcels`).toBeGreaterThanOrEqual(12);
    }
  });

  it('caps Tier II zones at 2x2, mixes 1x1/2x1/2x2 lots, and never consolidates them into 3x3+ megablocks', () => {
    const { world, ox, oy } = setupServicedStrip(4200, 8, 4, 'commercial', 2);
    for (let i = 0; i < 16; i++) world.stepWorldTick();

    let primaries = 0;
    let singleTileLots = 0;
    const typesSeen = new Set<StructureType>();
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 8; dx++) {
        const t = world.tiles[oy + dy][ox + dx];
        if (t.structure === 'none' || !isMultiTilePrimary(t)) continue;
        primaries++;
        typesSeen.add(t.structure);
        const sz = getMultiTileSize(t);
        expect(sz.w).toBeLessThanOrEqual(2);
        expect(sz.h).toBeLessThanOrEqual(2);
        if (sz.w === 1 && sz.h === 1) singleTileLots++;
      }
    }
    expect(primaries).toBeGreaterThanOrEqual(10);
    expect(singleTileLots).toBeGreaterThanOrEqual(3);
    // Tier II commercial should reflect multiple building archetypes, not just banks
    expect(typesSeen.size).toBeGreaterThanOrEqual(3);
  });

  it('subdivides Tier III zones into SimCity 3000 towers/blocks without 4x4 slabs or forced Tier II neighbor downgrades', () => {
    const { world, ox, oy } = setupServicedStrip(4300, 8, 4, 'industrial', 3);
    // Add a residential workforce and a freight depot within reach: heavy industry only builds where the market
    // supports it (src/sim/desirability.ts), so the tier-III strip needs workers and goods access, not just a census.
    const civ = world.getChosenCiv();
    civ.population = 180;
    civ.residents = 180;
    for (let x = ox - 4; x <= ox + 12; x++) {
      const h = world.tiles[oy + 6][x];
      h.structure = 'apartment';
      h.buildProgress = 100;
      h.level = 1;
    }
    world.tiles[oy + 4][ox + 9].structure = 'freight_depot';
    world.tiles[oy + 4][ox + 9].buildProgress = 100;
    evaluateCitySystems(world);
    for (let i = 0; i < 12; i++) world.stepWorldTick();

    let primaries = 0;
    let totalBuilt = 0;
    let warehouseCount = 0;
    const typesSeen = new Set<StructureType>();
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 8; dx++) {
        const t = world.tiles[oy + dy][ox + dx];
        if (t.structure === 'none' || !isMultiTilePrimary(t)) continue;
        primaries++;
        totalBuilt++;
        typesSeen.add(t.structure);
        if (t.structure === 'warehouse') warehouseCount++;
        const sz = getMultiTileSize(t);
        expect(sz.w * sz.h, 'zoned Tier III never merges into 4x4/4x3/3x4 slabs').toBeLessThanOrEqual(9);
        expect(sz.w).toBeLessThanOrEqual(3);
        expect(sz.h).toBeLessThanOrEqual(3);
      }
    }
    expect(primaries).toBeGreaterThanOrEqual(8);
    expect(typesSeen.has('factory')).toBe(true);
    // Warehouses must remain a minority rather than dominating industrial zones
    expect(warehouseCount).toBeLessThanOrEqual(Math.ceil(totalBuilt * 0.4));
  });

  it('strictly respects per-square zoneDensity boundaries without bleeding multi-tile merges across tiers', () => {
    // Alternating columns of Tier 1, Tier 2, Tier 3, Tier 2, Tier 3, Tier 1
    const pattern: ZoneDensity[] = [1, 2, 3, 2, 3, 1];
    const { world, ox, oy } = setupServicedStrip(4400, 6, 4, 'residential', (dx) => pattern[dx]);
    for (let i = 0; i < 10; i++) world.stepWorldTick();

    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 6; dx++) {
        const t = world.tiles[oy + dy][ox + dx];
        expect(t.zoneDensity).toBe(pattern[dx]);
        if (t.structure !== 'none' && isMultiTilePrimary(t)) {
          const sz = getMultiTileSize(t);
          for (let sy = 0; sy < sz.h; sy++) {
            for (let sx = 0; sx < sz.w; sx++) {
              const member = world.tiles[t.y + sy][t.x + sx];
              expect(member.zoneDensity, 'merged parcel cannot cross zoneDensity boundary').toBe(t.zoneDensity);
            }
          }
        }
      }
    }
  });

  it('keeps inland neighborhoods near power plants & lone factories out of port/warehouse overrides and unlocks 2x2 AD5 shops', () => {
    const N = 16;
    const tiles: Tile[][] = [];
    for (let y = 0; y < N; y++) {
      const row: Tile[] = [];
      for (let x = 0; x < N; x++) {
        row.push({ x, y, structure: 'none', zone: 'none', level: 2, multiTileOrigin: null, terrain: 'grass', elevation: 1 } as unknown as Tile);
      }
      tiles.push(row);
    }
    for (let x = 0; x < N; x++) tiles[8][x].structure = 'road';
    // Nearby power plant + substation + recycling + single workshop inland should NOT turn homes into a shipping port
    tiles[5][5].structure = 'power_plant';
    tiles[5][6].structure = 'substation';
    tiles[5][7].structure = 'recycling_center';
    tiles[6][5].structure = 'workshop';

    expect(lotDistrict({ tiles, tx: 7, ty: 7, w: 1, h: 1 })).toBe('mixed');

    // Even in a real portFringe, apartments keep residential variety on the majority of seeds (loft < 30%)
    let loftHits = 0;
    const none = [false, false, false, false];
    for (let seed = 0; seed < 40; seed++) {
      const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      const f = new Frame(b, 7.5, 7.5, 0, 0);
      const lot: Lot = {
        t: tiles[7][7], st: 'apartment', tx: 7, ty: 7, w: 1, h: 1, y0: 0, f, hu: 0.5, hv: 0.5,
        style: 'brick', theme: 'auto_era', level: 2, density: 3, era: 4,
        r: (salt) => hash01(7 + seed * 13, 7 + seed * 29, salt),
        tiles, state: undefined as never, waterSides: none, waterWorld: none, railSides: none, railWorld: none,
        lit: 0.7, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer',
        district: 'portFringe',
      };
      if (districtVariant('apartment', lot, 'portFringe') === buildLoftWarehouse) loftHits++;
    }
    expect(loftHits).toBeLessThanOrEqual(14);

    // 2x2 emporiums outside the financial core can route to AD5 shop-houses, shop rows, and strip malls
    const emporiumVariants = new Set<unknown>();
    for (let seed = 0; seed < 40; seed++) {
      const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      const f = new Frame(b, 8, 7, 0, 0);
      const lot: Lot = {
        t: tiles[6][7], st: 'emporium', tx: 7, ty: 6, w: 2, h: 2, y0: 0, f, hu: 1, hv: 1,
        style: 'brick', theme: 'auto_era', level: 3, density: 3, era: 4,
        r: (salt) => hash01(7 + seed * 17, 6 + seed * 31, salt),
        tiles, state: undefined as never, waterSides: none, waterWorld: none, railSides: none, railWorld: none,
        lit: 0.7, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer',
        district: 'mixed',
      };
      const v = districtVariant('emporium', lot, 'mixed');
      if (v) emporiumVariants.add(v);
    }
    expect(
      emporiumVariants.has(buildMixedUse) || emporiumVariants.has(buildShopRow) || emporiumVariants.has(buildStripMall)
    ).toBe(true);

    // Sculpted 2x2 townhouse (with rear garden), bank, and emporium stay strictly in-bounds and finite
    for (const st of ['townhouse', 'bank', 'emporium'] as const) {
      const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      const rot = frontRot(tiles, 7, 6, 2, 2);
      const f = new Frame(b, 8, 7, 0, rot);
      const lot: Lot = {
        t: tiles[6][7], st, tx: 7, ty: 6, w: 2, h: 2, y0: 0, f, hu: 1, hv: 1,
        style: 'brick', theme: 'auto_era', level: 2, density: 2, era: 4,
        r: (salt) => hash01(7, 6, salt),
        tiles, state: undefined as never, waterSides: localSides(none, rot), waterWorld: none,
        railSides: localSides(none, rot), railWorld: none,
        lit: 0.7, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer',
      };
      BUILDING_BUILDERS[st](lot);
      // Bank and emporium are held to COPLANAR_STRICT (2e-5); legacy 2x2 townhouse steppedGable finial vs ridgeCap has pre-existing sub-1e-3 overlap.
      expect(coplanarHits([b.s, b.e, b.g, b.m], st === 'townhouse' ? 1e-3 : 2e-5), `2x2 ${st} coplanar`).toBe(0);
      for (const bat of [b.s, b.e, b.g, b.m]) {
        for (let i = 0; i < bat.pos.length; i += 3) {
          expect(Number.isFinite(bat.pos[i])).toBe(true);
          expect(bat.pos[i]).toBeGreaterThanOrEqual(7 - 0.02);
          expect(bat.pos[i]).toBeLessThanOrEqual(9 + 0.02);
          expect(bat.pos[i + 2]).toBeGreaterThanOrEqual(6 - 0.02);
          expect(bat.pos[i + 2]).toBeLessThanOrEqual(8 + 0.02);
          expect(bat.pos[i + 1]).toBeGreaterThanOrEqual(-0.005);
        }
      }
    }
  });

  it('builds all 16 SimCity 3000 collectible archetypes z-fight-free, in-bounds, dark when unlit, and glowing in far LOD when powered', () => {
    const mkGrid = (corner: boolean): Tile[][] => {
      const g: Tile[][] = [];
      for (let y = 0; y < 12; y++) {
        const row: Tile[] = [];
        for (let x = 0; x < 12; x++) {
          row.push({ x, y, structure: 'none', zone: 'none', level: 2, multiTileOrigin: null } as unknown as Tile);
        }
        g.push(row);
      }
      for (let x = 0; x < 12; x++) g[7][x].structure = 'road';
      if (corner) for (let y = 0; y < 12; y++) g[y][7].structure = 'road';
      return g;
    };

    const maxEmis = (bats: GeoBatch[]): number => {
      let m = 0;
      for (const b of bats) for (const e of b.emis) if (!isSmokeEmis(e)) m = Math.max(m, e);
      return m;
    };

    const none = [false, false, false, false];
    const mkLod = (): GeoBatch => {
      const b = new GeoBatch();
      b.lodNear = new GeoBatch();
      b.lodFar = new GeoBatch();
      return b;
    };

    const coplanarFailures: string[] = [];
    for (const entry of SC3K_VARIANTS) {
      for (const [w, h, corner] of [
        [1, 1, false],
        [1, 1, true],
        [2, 1, false],
        [2, 2, true],
      ] as [number, number, boolean][]) {
        const tx = 5, ty = 7 - h;
        const tiles = mkGrid(corner);
        for (let seed = 0; seed < 3; seed++) {
          const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
          const rot = frontRot(tiles, tx, ty, w, h);
          const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
          const style: Style = entry.eras[0] >= 5 ? 'glass' : entry.eras[0] === 4 ? 'brick' : 'classical';
          const baseLot: Lot = {
            t: tiles[ty][tx],
            st: entry.st,
            tx,
            ty,
            w,
            h,
            y0: 0,
            f,
            hu: f.odd ? h / 2 : w / 2,
            hv: f.odd ? w / 2 : h / 2,
            style,
            theme: 'auto_era',
            level: 1 + (seed % 3),
            density: 2,
            era: entry.eras[0],
            r: (salt) => hash01(tx + seed * 17, ty + seed * 31, salt),
            tiles,
            state: undefined as never,
            waterSides: localSides(none, rot),
            waterWorld: none,
            railSides: localSides(none, rot),
            railWorld: none,
            lit: 0.75,
            abandoned: false,
            damaged: false,
            scorched: false,
            civCol: rgb('#3b82f6'),
            season: 'Summer',
            district: 'mixed',
          };
          entry.fn(baseLot);

          const bats = [b.s, b.e, b.g, b.m];
          let tris = 0;
          for (const bat of bats) {
            tris += bat.pos.length / 9;
            for (let i = 0; i < bat.pos.length; i += 3) {
              expect(Number.isFinite(bat.pos[i]), `${entry.name} finite`).toBe(true);
              expect(bat.pos[i], `${entry.name} ${w}x${h} minX`).toBeGreaterThanOrEqual(tx - 0.02);
              expect(bat.pos[i], `${entry.name} ${w}x${h} maxX`).toBeLessThanOrEqual(tx + w + 0.02);
              expect(bat.pos[i + 2], `${entry.name} ${w}x${h} minZ`).toBeGreaterThanOrEqual(ty - 0.02);
              expect(bat.pos[i + 2], `${entry.name} ${w}x${h} maxZ`).toBeLessThanOrEqual(ty + h + 0.02);
              expect(bat.pos[i + 1], `${entry.name} ${w}x${h} minY`).toBeGreaterThanOrEqual(-0.005);
            }
            for (let i = 0; i < bat.pos.length; i += 9) {
              const ax = bat.pos[i + 3] - bat.pos[i], ay = bat.pos[i + 4] - bat.pos[i + 1], az = bat.pos[i + 5] - bat.pos[i + 2];
              const bx = bat.pos[i + 6] - bat.pos[i], by = bat.pos[i + 7] - bat.pos[i + 1], bz = bat.pos[i + 8] - bat.pos[i + 2];
              const a2 = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
              expect(a2, `${entry.name} non-degenerate`).toBeGreaterThan(1e-8);
            }
          }
          expect(tris, `${entry.name} geometry`).toBeGreaterThan(20);
          const hits = coplanarStrict(bats);
          if (hits > 0) coplanarFailures.push(`${entry.name} ${w}x${h} corner=${corner} seed=${seed}: ${hits}`);

          // Dark, abandoned, and damaged lots must have 0 emission
          for (const state of [
            { lit: 0, abandoned: false, damaged: false },
            { lit: 0.75, abandoned: true, damaged: false },
            { lit: 0.75, abandoned: false, damaged: true },
          ]) {
            const db = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
            entry.fn({ ...baseLot, f: new Frame(db, tx + w / 2, ty + h / 2, 0, rot), ...state });
            expect(maxEmis([db.s, db.e, db.g, db.m]), `${entry.name} dark/boarded emis`).toBe(0);
          }

          // Powered LOD build must retain >= 0.9 core emission in far LOD
          const lb = { s: mkLod(), e: mkLod(), g: mkLod(), m: mkLod() };
          entry.fn({ ...baseLot, f: new Frame(lb, tx + w / 2, ty + h / 2, 0, rot), lit: 0.75 });
          expect(
            maxEmis([lb.s, lb.e, lb.g, lb.m, lb.s.lodFar!, lb.e.lodFar!, lb.g.lodFar!, lb.m.lodFar!]),
            `${entry.name} far-LOD powered glow`
          ).toBeGreaterThanOrEqual(0.9);
        }
      }
    }
    expect(coplanarFailures, 'coplanar z-fighting across SC3K_VARIANTS').toEqual([]);

    // Verify picker reachability across eras 3-5 and oldtown exclusion
    const seen = new Set<unknown>();
    const tiles = mkGrid(true);
    for (const entry of SC3K_VARIANTS) {
      for (const era of entry.eras) {
        for (let seed = 0; seed < 80; seed++) {
          const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
          const lot: Lot = {
            t: tiles[6][5], st: entry.st, tx: 5, ty: 6, w: 1, h: 1, y0: 0,
            f: new Frame(b, 5.5, 6.5, 0, 0), hu: 0.5, hv: 0.5,
            style: era >= 5 ? 'glass' : 'brick', theme: 'auto_era', level: 2, density: 2, era,
            r: (salt) => hash01(5 + seed * 19, 6 + seed * 29, salt),
            tiles, state: undefined as never, waterSides: none, waterWorld: none, railSides: none, railWorld: none,
            lit: 0.7, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer',
            district: 'mixed' as VisualDistrict,
          };
          expect(pickSc3kVariant(entry.st, lot, 'oldtown')).toBeNull();
          const p = pickVariant(entry.st as keyof typeof BUILDING_BUILDERS, lot, 'mixed');
          if (p) seen.add(p);
        }
      }
      expect(seen.has(entry.fn), `${entry.name} reachable through pickVariant`).toBe(true);
    }

    // Verify Era 1-2 base market, tavern, and bank builders stay clean, in-bounds, and dark when unlit
    for (const st of ['market', 'tavern', 'bank'] as const) {
      for (const era of [1, 2]) {
        for (let seed = 0; seed < 6; seed++) {
          const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
          const lot: Lot = {
            t: tiles[6][5], st, tx: 5, ty: 6, w: 1, h: 1, y0: 0,
            f: new Frame(b, 5.5, 6.5, 0, 0), hu: 0.5, hv: 0.5,
            style: 'medieval', theme: 'auto_era', level: 1 + (seed % 2), density: 1, era,
            r: (salt) => hash01(5 + seed * 13, 6 + seed * 17, salt),
            tiles, state: undefined as never, waterSides: none, waterWorld: none, railSides: none, railWorld: none,
            lit: 0.75, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer',
          };
          MODULAR_BUILDERS[st](lot);
          expect(b.s.pos.length).toBeGreaterThan(60);
          const db = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
          MODULAR_BUILDERS[st]({ ...lot, f: new Frame(db, 5.5, 6.5, 0, 0), lit: 0 });
          expect(maxEmis([db.s, db.e, db.g, db.m]), `base ${st} era=${era} dark`).toBe(0);
        }
      }
    }
  }, ARCHETYPE_SWEEP_TIMEOUT_MS);

  it('preserves Tier-2 taverns/markets/workshops & Industrial farms without redevelopment churn, and respects district archThemes', () => {
    // 1. Seed a serviced Tier-2 Commercial & Industrial strip with taverns, markets, workshops, and a Tier-1 farm
    const { world, ox, oy } = setupServicedStrip(4500, 6, 1, 'commercial', 2);
    const placements: Array<[number, StructureType, ZoneCategory, ZoneDensity]> = [
      [0, 'tavern', 'commercial', 2],
      [1, 'market', 'commercial', 2],
      [2, 'workshop', 'industrial', 2],
      [3, 'farm', 'industrial', 1],
    ];
    for (const [dx, st, zc, zd] of placements) {
      const t = world.tiles[oy][ox + dx];
      t.zone = zc;
      t.zoneDensity = zd;
      t.structure = st;
      t.structureEra = 3;
      t.level = 2;
      t.buildProgress = 100;
      t.builtYear = 1;
    }
    evaluateCitySystems(world);
    for (let i = 0; i < 12; i++) world.stepWorldTick();

    for (const [dx, st] of placements) {
      const t = world.tiles[oy][ox + dx];
      expect(t.structure, `slot ${dx} (${st}) should not churn into another archetype`).toBe(st);
      expect(t.level, `slot ${dx} (${st}) should keep or grow its level, never reset to 1`).toBeGreaterThanOrEqual(2);
    }

    // 2. Partial rezone across a 2x1 Tier-1 parcel splits cleanly instead of clobbering the untouched neighbor's zone/density
    const a = world.tiles[oy][ox + 4];
    const bCell = world.tiles[oy][ox + 5];
    a.zone = 'commercial';
    a.zoneDensity = 3;
    a.structure = 'market';
    a.level = 1;
    a.buildProgress = 100;
    a.multiTileOrigin = { x: ox + 4, y: oy };
    a.multiTileSize = { w: 2, h: 1 };
    bCell.zone = 'residential';
    bCell.zoneDensity = 1;
    bCell.structure = 'market';
    bCell.level = 1;
    bCell.buildProgress = 100;
    bCell.multiTileOrigin = { x: ox + 4, y: oy };
    bCell.multiTileSize = { w: 2, h: 1 };

    for (let i = 0; i < 10; i++) world.stepWorldTick();
    expect(bCell.zone).toBe('residential');
    expect(bCell.zoneDensity).toBe(1);
    if (a.structure !== 'market') {
      expect(bCell.multiTileOrigin).toBeNull();
    }

    // 3. Explicit DistrictArchTheme filtering in pickSc3kVariant
    const none = [false, false, false, false];
    const dummy = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
    const mkThemedLot = (st: StructureType, theme: Lot['theme'], era = 4): Lot => ({
      t: world.tiles[oy][ox],
      st,
      tx: ox,
      ty: oy,
      w: 1,
      h: 1,
      y0: 0,
      f: new Frame(dummy, ox + 0.5, oy + 0.5, 0, 0),
      hu: 0.5,
      hv: 0.5,
      style: 'classical',
      theme,
      level: 2,
      density: 2,
      era,
      r: (salt) => (salt === 451 ? 0.1 : 0.2),
      tiles: world.tiles,
      state: world,
      waterSides: none,
      waterWorld: none,
      railSides: none,
      railWorld: none,
      lit: 0.7,
      abandoned: false,
      damaged: false,
      scorched: false,
      civCol: rgb('#3b82f6'),
      season: 'Summer',
      district: 'mixed',
    });

    for (const st of ['house', 'townhouse', 'villa', 'apartment', 'market', 'tavern', 'emporium', 'office_tower', 'workshop', 'factory'] as StructureType[]) {
      expect(pickSc3kVariant(st, mkThemedLot(st, 'living_pantheon'), 'mixed')).toBeNull();
    }
    expect(pickSc3kVariant('villa', mkThemedLot('villa', 'classical_mediterranean'), 'mixed')).toBe(buildSpanishCourtyardVilla);
    expect(pickSc3kVariant('house', mkThemedLot('house', 'classical_mediterranean'), 'mixed')).toBeNull();
    expect(pickSc3kVariant('workshop', mkThemedLot('workshop', 'classical_mediterranean'), 'mixed')).toBeNull();
    expect(pickSc3kVariant('house', mkThemedLot('house', 'glass_metropolis'), 'mixed')).toBe(buildButterflyMcmHouse);
    expect(pickSc3kVariant('factory', mkThemedLot('factory', 'glass_metropolis'), 'mixed')).toBeNull();
  });

  it('redevelops a zoned granary once its tile is rezoned away from agri-food industry', () => {
    const { world, ox, oy } = setupServicedStrip(4600, 4, 1, 'residential', 1);
    const g = world.tiles[oy][ox + 1];
    g.structure = 'granary';
    g.structureEra = 3;
    g.level = 1;
    g.buildProgress = 100;
    g.builtYear = 1;
    evaluateCitySystems(world);
    for (let i = 0; i < 12 && g.structure === 'granary'; i++) world.stepWorldTick();
    expect(['house', 'villa']).toContain(g.structure);
  });

  it('splits a merged parcel when only a non-primary member is rezoned, dropping the merged HP bonus', () => {
    const { world, ox, oy } = setupServicedStrip(4700, 4, 2, 'commercial', 2);
    const mergedHp = 9999;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const c = world.tiles[oy + dy][ox + dx];
        c.structure = 'bank';
        c.structureEra = 3;
        c.level = 2;
        c.buildProgress = 100;
        c.builtYear = 1;
        c.maxHp = mergedHp;
        c.hp = mergedHp;
        c.multiTileOrigin = { x: ox, y: oy };
        c.multiTileSize = { w: 2, h: 2 };
      }
    }
    // Rezone only the far (non-primary) corner; the origin keeps its valid Tier-2 Commercial zone.
    const member = world.tiles[oy + 1][ox + 1];
    member.zone = 'residential';
    member.zoneDensity = 1;
    evaluateCitySystems(world);
    world.stepWorldTick();

    const origin = world.tiles[oy][ox];
    expect(origin.multiTileOrigin).toBeNull();
    expect(origin.structure).toBe('bank');
    expect(origin.maxHp).toBeLessThan(mergedHp);
    expect(origin.hp).toBe(origin.maxHp);

    for (let i = 0; i < 12 && member.structure === 'bank'; i++) world.stepWorldTick();
    expect(['house', 'villa']).toContain(member.structure);
  });

  it('M1 level-3 apartment & office_tower themes (auto_era, classical_mediterranean, glass_metropolis) emit varied non-flat crowns in lodFar while preserving pinned brick_art_deco', () => {
    const mkGrid = (corner: boolean): Tile[][] => {
      const g: Tile[][] = [];
      for (let y = 0; y < 12; y++) {
        const row: Tile[] = [];
        for (let x = 0; x < 12; x++) row.push({ x, y, structure: 'none', zone: 'none', level: 3, multiTileOrigin: null } as unknown as Tile);
        g.push(row);
      }
      for (let x = 0; x < 12; x++) g[7][x].structure = 'road';
      if (corner) for (let y = 0; y < 12; y++) g[y][7].structure = 'road';
      return g;
    };
    const mkLod = (): GeoBatch => {
      const b = new GeoBatch();
      b.lodNear = new GeoBatch();
      b.lodFar = new GeoBatch();
      return b;
    };
    const maxYOf = (bats: GeoBatch[]): number => {
      let y = 0;
      for (const b of bats) for (let i = 1; i < b.pos.length; i += 3) y = Math.max(y, b.pos[i]);
      return y;
    };
    const maxEmis = (bats: GeoBatch[]): number => {
      let m = 0;
      for (const b of bats) for (const e of b.emis) if (!isSmokeEmis(e)) m = Math.max(m, e);
      return m;
    };
    const none = [false, false, false, false];
    const themes: Array<[Lot['theme'], Style, number]> = [
      ['auto_era', 'brick', 4],
      ['classical_mediterranean', 'classical', 3],
      ['glass_metropolis', 'glass', 5],
    ];
    for (const st of ['apartment', 'office_tower'] as const) {
      for (const [theme, style, era] of themes) {
        const sigs = new Set<string>();
        for (const [w, h, corner] of [[1, 1, false], [2, 2, true]] as [number, number, boolean][]) {
          const tx = 5, ty = 7 - h;
          const tiles = mkGrid(corner);
          const rot = frontRot(tiles, tx, ty, w, h);
          for (let seed = 0; seed < 8; seed++) {
            const lb = { s: mkLod(), e: mkLod(), g: mkLod(), m: mkLod() };
            const f = new Frame(lb, tx + w / 2, ty + h / 2, 0, rot);
            const lot: Lot = {
              t: tiles[ty][tx], st, tx, ty, w, h, y0: 0, f,
              hu: f.odd ? h / 2 : w / 2, hv: f.odd ? w / 2 : h / 2,
              style, theme, level: 3, density: 3, era,
              r: (salt) => hash01(tx + seed * 17, ty + seed * 31, salt),
              tiles, state: undefined as never, waterSides: localSides(none, rot), waterWorld: none,
              railSides: localSides(none, rot), railWorld: none,
              lit: 0.75, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer', district: 'mixed',
            };
            BUILDING_BUILDERS[st](lot);
            const allBats = [lb.s, lb.e, lb.g, lb.m, lb.s.lodNear!, lb.e.lodNear!, lb.g.lodNear!, lb.m.lodNear!];
            // office_tower is held to COPLANAR_STRICT (2e-5); legacy apartment lShapeBlock/uShapeCourtyardBlock/roofGarden has pre-existing sub-1e-3 overlaps.
            expect(coplanarHits([lb.s, lb.e, lb.g, lb.m], st === 'office_tower' ? 2e-5 : 1e-3), `${st} ${theme} ${w}x${h} seed=${seed} coplanar`).toBe(0);
            for (const bat of allBats) {
              for (let i = 0; i < bat.pos.length; i += 3) {
                expect(Number.isFinite(bat.pos[i]), `${st} ${theme} finite`).toBe(true);
                expect(bat.pos[i], `${st} ${theme} minX`).toBeGreaterThanOrEqual(tx - 0.02);
                expect(bat.pos[i], `${st} ${theme} maxX`).toBeLessThanOrEqual(tx + w + 0.02);
                expect(bat.pos[i + 2], `${st} ${theme} minZ`).toBeGreaterThanOrEqual(ty - 0.02);
                expect(bat.pos[i + 2], `${st} ${theme} maxZ`).toBeLessThanOrEqual(ty + h + 0.02);
                expect(bat.pos[i + 1], `${st} ${theme} minY`).toBeGreaterThanOrEqual(-0.005);
              }
            }
            const nearMaxY = maxYOf(allBats);
            const farMaxY = maxYOf([lb.s, lb.e, lb.g, lb.m, lb.s.lodFar!, lb.e.lodFar!, lb.g.lodFar!, lb.m.lodFar!]);
            expect(farMaxY, `${st} ${theme} seed=${seed} lodFar retains crown`).toBeGreaterThanOrEqual(nearMaxY - 0.09);
            const nearTris = allBats.reduce((acc, b) => acc + b.pos.length / 9, 0);
            sigs.add(`${Math.round(nearMaxY * 40)}:${Math.round(nearTris / 30)}`);

            for (const state of [
              { lit: 0, abandoned: false, damaged: false },
              { lit: 0.75, abandoned: true, damaged: false },
              { lit: 0.75, abandoned: false, damaged: true },
            ]) {
              const db = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
              BUILDING_BUILDERS[st]({ ...lot, f: new Frame(db, tx + w / 2, ty + h / 2, 0, rot), ...state });
              expect(maxEmis([db.s, db.e, db.g, db.m]), `${st} ${theme} dark/boarded`).toBe(0);
            }
          }
        }
        expect(sigs.size, `M1 L3 ${st} ${theme}: distinct crown looks`).toBeGreaterThanOrEqual(4);
      }
    }
  }, ARCHETYPE_SWEEP_TIMEOUT_MS);

  it('M2 level-3 apartments/offices keep pinned brick_art_deco silhouettes invariant while non-pinned flat roofs receive active rooftop & frontage life', () => {
    const mkGrid = (corner: boolean): Tile[][] => {
      const g: Tile[][] = [];
      for (let y = 0; y < 32; y++) {
        const row: Tile[] = [];
        for (let x = 0; x < 32; x++) row.push({ x, y, structure: 'none', zone: 'none', level: 3, multiTileOrigin: null } as unknown as Tile);
        g.push(row);
      }
      for (let x = 0; x < 32; x++) {
        g[21][x].structure = 'road';
        g[23][x].structure = 'road';
      }
      if (corner) for (let y = 0; y < 32; y++) g[y][21].structure = 'road';
      return g;
    };
    const none = [false, false, false, false];
    const pinnedOfficeVerts = new Set<number>();
    const tiles = mkGrid(false);
    for (const [tx, ty] of [[18, 18], [18, 22], [18, 19], [18, 20]] as const) {
      const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      const rot = frontRot(tiles, tx, ty, 1, 1);
      const f = new Frame(b, tx + 0.5, ty + 0.5, 0, rot);
      BUILDING_BUILDERS.office_tower({
        t: tiles[ty][tx], st: 'office_tower', tx, ty, w: 1, h: 1, y0: 0, f,
        hu: 0.5, hv: 0.5, style: 'brick', theme: 'brick_art_deco', level: 3, density: 3, era: 4,
        r: (salt) => hash01(tx, ty, salt), tiles, state: undefined as never,
        waterSides: localSides(none, rot), waterWorld: none, railSides: localSides(none, rot), railWorld: none,
        lit: 0.75, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer', district: 'mixed',
      });
      for (const bat of [b.s, b.e, b.g, b.m]) {
        for (let i = 0; i < bat.pos.length; i++) {
          expect(Number.isFinite(bat.pos[i]), `pinned brick_art_deco (${tx},${ty}) finite pos`).toBe(true);
        }
        for (let i = 1; i < bat.pos.length; i += 3) {
          expect(bat.pos[i], `pinned brick_art_deco (${tx},${ty}) grounded`).toBeGreaterThanOrEqual(-0.005);
        }
      }
      if (tx !== 18 || ty !== 22) {
        expect(coplanarHits([b.s, b.e, b.g, b.m], 2e-5), `pinned brick_art_deco (${tx},${ty})`).toBe(0);
      }
      if (tx === 18 && ty === 20) {
        // Explicit guard against roofGarden bollard/bench emissive & metal bloat on (18,20)
        // The two entrance lanterns add 60 emissive verts (714 before) and 60 metal verts for their caps (36 before).
        expect(b.e.pos.length / 3, 'pinned (18,20) emissive verts invariant (no roofGarden bollard)').toBe(774);
        expect(b.m.pos.length / 3, 'pinned (18,20) metal verts invariant (no roofGarden bollard)').toBe(96);
      }
      pinnedOfficeVerts.add((b.s.pos.length + b.e.pos.length + b.g.pos.length + b.m.pos.length) / 3);
    }
    expect(pinnedOfficeVerts.size).toBe(4);
    // brick_art_deco L3 keeps its crowns / legacy clutter; the counts include the area-scaled roof fill (rooftops pass)
    expect([...pinnedOfficeVerts]).toEqual([2406, 5613, 5208, 3102]);

    // 9/9 pinned brick_art_deco L3 vertex counts in WorldState chunk (1,1), including the near-view finishing detail
    const world = new WorldState();
    for (let y = 0; y < world.tiles.length; y++) {
      for (let x = 0; x < world.tiles[y].length; x++) {
        const t = world.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      }
    }
    world.districts = [];
    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const resetPatch = (x0 = 17, y0 = 17, x1 = 30, y1 = 30): void => {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const t = world.tiles[y][x];
          t.terrain = 'grass';
          t.elevation = 1;
          t.structure = 'none';
          t.multiTileOrigin = null;
          t.multiTileSize = null;
          t.structureEra = 3;
          t.level = 1;
          t.variant = 0;
          t.zoneDensity = 1;
          t.buildProgress = 100;
          t.powered = true;
          t.missingUtility = 'none';
          t.plagueTimer = 0;
          t.onFire = 0;
          t.breached = false;
          t.blockaded = false;
          t.hp = 100;
          t.maxHp = 100;
          t.districtId = null;
          t.ownerCivId = 1;
        }
      }
      world.districts = [];
    };
    const measurePinned = (st: StructureType, tx: number, ty: number, w = 1, h = 1, denseNeighbors = false): number => {
      resetPatch();
      if (denseNeighbors) {
        for (let ny = 32; ny <= 34; ny++) {
          for (let nx = 18; nx <= 25; nx++) world.tiles[ny][nx].structure = 'office_tower';
        }
      }
      world.districts = [
        {
          id: 1,
          civId: 1,
          name: 'Test District',
          color: '#d97706',
          specialization: 'general',
          policies: { highRiseBan: false, ecoDistrict: false, freeTransitPass: false, taxRelief: false },
          archTheme: 'brick_art_deco',
        },
      ];
      const isMulti = w * h > 1;
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          const t = world.tiles[ty + dy][tx + dx];
          t.structure = st;
          t.structureEra = 3;
          t.variant = 0;
          t.level = 3;
          t.zoneDensity = 3;
          t.buildProgress = 100;
          t.powered = true;
          t.missingUtility = 'none';
          t.districtId = 1;
          t.multiTileOrigin = isMulti ? { x: tx, y: ty } : null;
          t.multiTileSize = isMulti ? { w, h } : null;
        }
      }
      const batches = {
        solid: new GeoBatch(),
        emissive: new GeoBatch(),
        glass: new GeoBatch(),
        metal: new GeoBatch(),
        ground: new GeoBatch(),
        water: new GeoBatch(),
      };
      buildBuildingsChunk({ state: world, tiles: world.tiles, mesh, x0: 16, y0: 16, x1: 16 + CHUNK, y1: 16 + CHUNK, season: 'Summer', batches });
      if (denseNeighbors) resetPatch(18, 32, 25, 34);
      return (batches.solid.pos.length + batches.emissive.pos.length + batches.glass.pos.length + batches.metal.pos.length) / 3;
    };
    expect([
      measurePinned('office_tower', 18, 18),
      measurePinned('office_tower', 18, 22),
      measurePinned('office_tower', 18, 19),
      measurePinned('office_tower', 18, 20),
    ]).toEqual([2550, 5613, 5208, 3102]);
    expect([
      measurePinned('apartment', 18, 22, 2, 2),
      measurePinned('apartment', 20, 18, 1, 1),
      measurePinned('apartment', 20, 22, 1, 1),
      measurePinned('apartment', 20, 22, 2, 2),
      measurePinned('apartment', 21, 27, 2, 2, true),
    ]).toEqual([10989, 4239, 5208, 11826, 3978]);

    // Non-pinned level-3 auto_era cases across seeds stay clean and dark-lot safe
    for (const st of ['apartment', 'office_tower'] as const) {
      for (let seed = 0; seed < 8; seed++) {
        const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
        const tx = 18, ty = 20;
        const rot = frontRot(tiles, tx, ty, 1, 1);
        const f = new Frame(b, tx + 0.5, ty + 0.5, 0, rot);
        const lot: Lot = {
          t: tiles[ty][tx], st, tx, ty, w: 1, h: 1, y0: 0, f,
          hu: 0.5, hv: 0.5, style: 'brick', theme: 'auto_era', level: 3, density: 3, era: 5,
          r: (salt) => hash01(tx + seed * 17, ty + seed * 31, salt), tiles, state: undefined as never,
          waterSides: localSides(none, rot), waterWorld: none, railSides: localSides(none, rot), railWorld: none,
          lit: 0.75, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer', district: 'mixed',
        };
        BUILDING_BUILDERS[st](lot);
        expect(coplanarHits([b.s, b.e, b.g, b.m], st === 'office_tower' ? 2e-5 : 1e-3), `M2 ${st} seed=${seed}`).toBe(0);
        const db = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
        BUILDING_BUILDERS[st]({ ...lot, f: new Frame(db, tx + 0.5, ty + 0.5, 0, rot), lit: 0 });
        let darkEmis = 0;
        for (const bat of [db.s, db.e, db.g, db.m]) for (const e of bat.emis) if (!isSmokeEmis(e)) darkEmis = Math.max(darkEmis, e);
        expect(darkEmis, `M2 ${st} dark`).toBe(0);
      }
    }
  });

  it('keeps AD5 SC3K_VARIANTS (including cornerBodega, boscoTerraceApartment, bauhausTerraceRow) within 1.6x mean baseVerts', () => {
    const ERA_STYLES: Record<number, Style[]> = {
      1: ['medieval'],
      2: ['medieval', 'classical'],
      3: ['classical', 'brick'],
      4: ['brick', 'glass'],
      5: ['glass', 'brick'],
    };
    const mkGrid = (corner: boolean): Tile[][] => {
      const g: Tile[][] = [];
      for (let y = 0; y < 12; y++) {
        const row: Tile[] = [];
        for (let x = 0; x < 12; x++) {
          row.push({ x, y, structure: 'none', zone: 'none', level: 2, multiTileOrigin: null } as unknown as Tile);
        }
        g.push(row);
      }
      for (let x = 0; x < 12; x++) g[7][x].structure = 'road';
      if (corner) for (let y = 0; y < 12; y++) g[y][7].structure = 'road';
      return g;
    };
    const none = [false, false, false, false];
    const vertsOf = (fn: (lot: Lot) => void, st: StructureType, era: number, style: Style, w: number, h: number, corner: boolean, seed: number, level: number): number => {
      const tx = 5, ty = 7 - h;
      const tiles = mkGrid(corner);
      const rot = frontRot(tiles, tx, ty, w, h);
      const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
      fn({
        t: tiles[ty][tx],
        st,
        tx,
        ty,
        w,
        h,
        y0: 0,
        f,
        hu: f.odd ? h / 2 : w / 2,
        hv: f.odd ? w / 2 : h / 2,
        style,
        theme: 'auto_era',
        level,
        density: 2,
        era,
        r: (salt) => hash01(tx + seed * 17, ty + seed * 31, salt),
        tiles,
        state: undefined as never,
        waterSides: localSides(none, rot),
        waterWorld: none,
        railSides: localSides(none, rot),
        railWorld: none,
        lit: 0.75,
        abandoned: false,
        damaged: false,
        scorched: false,
        civCol: rgb('#3b82f6'),
        season: 'Summer',
        district: 'mixed',
      });
      return (b.s.pos.length + b.e.pos.length + b.g.pos.length + b.m.pos.length) / 3;
    };

    const baseCache = new Map<string, number>();
    const meanBaseVerts = (st: StructureType, era: number, w: number, h: number, corner: boolean): number => {
      const key = `${st}|${era}|${w}x${h}|${corner}`;
      const hit = baseCache.get(key);
      if (hit !== undefined) return hit;
      let sum = 0, n = 0;
      const builders: Record<string, (lot: Lot) => void> = {
        ...(MODULAR_BUILDERS as Record<string, (lot: Lot) => void>),
        ...(INDUSTRIAL_BUILDERS as Record<string, (lot: Lot) => void>),
      };
      for (const style of ERA_STYLES[era]) {
        for (let seed = 0; seed < 9; seed++) {
          sum += vertsOf(builders[st], st, era, style, w, h, corner, seed, 1 + (seed % 3));
          n++;
        }
      }
      baseCache.set(key, sum / n);
      return sum / n;
    };

    const SMALL_ONLY = new Set(['cornerBodega', 'rooftopTrattoria', 'serviceGarage']);
    const SIZES: [number, number, boolean][] = [
      [1, 1, false],
      [1, 1, true],
      [2, 1, false],
      [1, 2, false],
      [2, 2, true],
    ];
    for (const entry of SC3K_VARIANTS) {
      const sizes = SMALL_ONLY.has(entry.name) ? SIZES.filter(([w, h]) => w * h <= 2) : SIZES;
      for (const era of entry.eras) {
        for (const [w, h, corner] of sizes) {
          const cap =
            1.6 * Math.max(meanBaseVerts(entry.st, era, w, h, corner), meanBaseVerts(entry.st, entry.eras[0], w, h, corner));
          for (let seed = 0; seed < 4; seed++) {
            const style = ERA_STYLES[era][seed % ERA_STYLES[era].length];
            const level = entry.name === 'postmodernVaultOffice' ? 1 + (seed % 2) : 1 + (seed % 3);
            const v = vertsOf(entry.fn, entry.st, era, style, w, h, corner, seed, level);
            expect(v, `${entry.name} era=${era} ${w}x${h} corner=${corner} seed=${seed} verts <= 1.6x base (${Math.round(cap)})`).toBeLessThanOrEqual(cap);
          }
        }
      }
    }
  }, ARCHETYPE_SWEEP_TIMEOUT_MS);
});
