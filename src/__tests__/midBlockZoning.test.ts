import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { hasDirectRoadFrontage } from '../sim/civAi.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../sim/constants.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, frontRot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { buildEmptyLot } from '../render3d/buildings/archetypes.ts';
import { coplanarHits, COPLANAR_STRICT } from './helpers/coplanarProbe.ts';
import type { StructureType, Tile, ZoneCategory, ZoneDensity } from '../types.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

function setupBoundedBlock(
  seed: number,
  width: number,
  depth: number,
  zone: Exclude<ZoneCategory, 'none'>,
  density: ZoneDensity
): { world: WorldState; ox: number; oy: number } {
  const world = new WorldState('living_pantheon', seed);
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  civ.food = civ.wood = civ.stone = civ.gold = civ.knowledge = 5000;
  civ.educationLevel = 72;
  civ.population = 320;
  civ.residents = 320;

  const ox = 40;
  const oy = 40;
  for (let y = oy - 5; y <= oy + depth + 5; y++) {
    for (let x = ox - 5; x <= ox + width + 5; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 75;
      t.fertility = 65;
      t.landValue = 70;
      t.structure = 'none';
      t.zone = 'none';
      t.zoneDensity = 1;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.ownerCivId = civ.id;
    }
  }

  // Services along the outer rim so Tier 1..3 demand is healthy
  const civicSites: Array<[number, number, StructureType]> = [
    [ox, oy - 2, 'town_hall'],
    [ox + 2, oy - 2, 'power_plant'],
    [ox + 4, oy - 2, 'university'],
    [ox + 6, oy - 2, 'hospital'],
    [ox + 8, oy - 2, 'police_station'],
    [ox + 10, oy - 2, 'fire_station'],
    [ox + 12, oy - 2, 'freight_depot'],
  ];
  for (const [sx, sy, st] of civicSites) {
    const t = world.tiles[sy][sx];
    t.structure = st;
    t.buildProgress = 100;
  }

  // Parallel streets framing north (oy - 1) and south (oy + depth) — matching a real 3-tile-deep block
  for (let dx = -1; dx <= width; dx++) {
    for (const ry of [oy - 1, oy + depth]) {
      const rt = world.tiles[ry][ox + dx];
      rt.structure = 'road';
      rt.roadStyle = 'street';
      rt.waterPipe = true;
      rt.buildProgress = 100;
    }
  }
  // Connect north & south streets at the ends so traffic/utilities flow cleanly
  for (let dy = 0; dy < depth; dy++) {
    for (const rx of [ox - 1, ox + width]) {
      const rt = world.tiles[oy + dy][rx];
      rt.structure = 'road';
      rt.roadStyle = 'street';
      rt.waterPipe = true;
      rt.buildProgress = 100;
    }
  }

  for (let dy = 0; dy < depth; dy++) {
    for (let dx = 0; dx < width; dx++) {
      const zt = world.tiles[oy + dy][ox + dx];
      zt.zone = zone;
      zt.zoneDensity = density;
    }
  }

  evaluateCitySystems(world);
  return { world, ox, oy };
}

function footprintHasRoadFrontage(world: WorldState, ox: number, oy: number, w: number, h: number): boolean {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      if (hasDirectRoadFrontage(world, ox + dx, oy + dy)) return true;
    }
  }
  return false;
}

describe('Mid-block road frontage, through-block merges & 3D yards/parking lots', () => {
  it('never spawns standalone houses, shops, or workshops on roadless middle tiles of Tier-I 3-deep blocks', () => {
    for (const zone of ['residential', 'commercial', 'industrial'] as const) {
      const { world, ox, oy } = setupBoundedBlock(8100, 10, 3, zone, 1);
      for (let i = 0; i < 12; i++) world.stepWorldTick();

      let edgeBuilt = 0;
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 10; dx++) {
          const t = world.tiles[oy + dy][ox + dx];
          if (t.structure === 'none') continue;
          const origX = t.multiTileOrigin?.x ?? t.x;
          const origY = t.multiTileOrigin?.y ?? t.y;
          const sz = getMultiTileSize(t);
          expect(
            footprintHasRoadFrontage(world, origX, origY, sz.w, sz.h),
            `${zone} Tier I building ${t.structure} at (${dx},${dy}) must touch a road`
          ).toBe(true);
          if (dy === 0 || dy === 2) edgeBuilt++;
        }
      }
      expect(edgeBuilt, `${zone} street-front tiles develop`).toBeGreaterThanOrEqual(12);

      // Pure interior tiles (dx = 1..8, dy = 1 — no orthogonal road!) must NEVER hold a standalone 1x1 building
      for (let dx = 1; dx <= 8; dx++) {
        const mid = world.tiles[oy + 1][ox + dx];
        if (mid.structure !== 'none') {
          const sz = getMultiTileSize(mid);
          expect(sz.w * sz.h, `${zone} interior (${dx},1) cannot be a roadless 1x1`).toBeGreaterThan(1);
        }
      }
    }
  }, SIM_TEST_TIMEOUT_MS);

  it('allows Tier-II and Tier-III blocks to span deeper / through-block while still preventing roadless 1x1 buildings', () => {
    for (const density of [2, 3] as const) {
      const { world, ox, oy } = setupBoundedBlock(8200 + density, 12, 3, 'residential', density);
      for (let i = 0; i < 16; i++) world.stepWorldTick();

      let multiTileCount = 0;
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 12; dx++) {
          const t = world.tiles[oy + dy][ox + dx];
          if (t.structure === 'none' || !isMultiTilePrimary(t)) continue;
          const sz = getMultiTileSize(t);
          expect(
            footprintHasRoadFrontage(world, t.x, t.y, sz.w, sz.h),
            `Tier ${density} ${t.structure} ${sz.w}x${sz.h} at (${dx},${dy}) must touch a road`
          ).toBe(true);
          if (sz.w * sz.h > 1) multiTileCount++;
        }
      }
      expect(multiTileCount, `Tier ${density} should form multi-tile road-attached parcels`).toBeGreaterThan(0);

      // No roadless standalone 1x1 apartment/townhouse/house on the interior middle row
      for (let dx = 1; dx <= 10; dx++) {
        const mid = world.tiles[oy + 1][ox + dx];
        if (mid.structure !== 'none') {
          const sz = getMultiTileSize(mid);
          expect(sz.w * sz.h, `Tier ${density} interior (${dx},1) cannot be roadless 1x1`).toBeGreaterThan(1);
        }
      }
    }
  }, SIM_TEST_TIMEOUT_MS);

  it('renders mid-block Residential yards/ranches, Commercial parking lots, and Industrial freight yards z-fight-free & dark-lot-safe', () => {
    const N = 12;
    const mkGrid = (zone: Exclude<ZoneCategory, 'none'>, neighborStruct: StructureType): Tile[][] => {
      const tiles: Tile[][] = [];
      for (let y = 0; y < N; y++) {
        const row: Tile[] = [];
        for (let x = 0; x < N; x++) {
          row.push({ x, y, structure: 'none', zone: 'none', level: 1, multiTileOrigin: null } as unknown as Tile);
        }
        tiles.push(row);
      }
      // Streets at y=3 and y=7; developed street-front buildings at y=4 and y=6; 3x1 interior strip at y=5, x=4..6
      for (let x = 2; x <= 8; x++) {
        tiles[3][x].structure = 'road';
        tiles[7][x].structure = 'road';
      }
      for (let x = 3; x <= 7; x++) {
        tiles[4][x].structure = neighborStruct;
        tiles[4][x].zone = zone;
        tiles[6][x].structure = neighborStruct;
        tiles[6][x].zone = zone;
      }
      for (let x = 4; x <= 6; x++) {
        tiles[5][x].structure = 'none';
        tiles[5][x].zone = zone;
      }
      return tiles;
    };

    const cases: Array<[Exclude<ZoneCategory, 'none'>, StructureType]> = [
      ['residential', 'house'],
      ['commercial', 'market'],
      ['industrial', 'workshop'],
    ];

    for (const [zone, neighborStruct] of cases) {
      const tiles = mkGrid(zone, neighborStruct);
      const shared = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      const none = [false, false, false, false];

      for (const tx of [4, 5, 6]) {
        const ty = 5;
        for (let seed = 0; seed < 4; seed++) {
          const b = { s: new GeoBatch().enableLod(), e: new GeoBatch().enableLod(), g: new GeoBatch().enableLod(), m: new GeoBatch().enableLod() };
          const rot = frontRot(tiles, tx, ty, 1, 1);
          const f = new Frame(b, tx + 0.5, ty + 0.5, 0, rot);
          const lot: Lot = {
            t: tiles[ty][tx],
            st: 'none',
            tx,
            ty,
            w: 1,
            h: 1,
            y0: 0,
            f,
            hu: 0.5,
            hv: 0.5,
            style: 'brick',
            theme: 'auto_era',
            level: 1,
            density: 1,
            era: 3,
            r: (salt: number) => hash01(tx + seed * 17, ty + seed * 31, salt),
            tiles,
            state: undefined as never,
            waterSides: localSides(none, rot),
            waterWorld: none,
            railSides: localSides(none, rot),
            railWorld: none,
            lit: 0.85,
            abandoned: false,
            damaged: false,
            scorched: false,
            civCol: rgb('#3b82f6'),
            season: 'Summer',
          };
          buildEmptyLot(lot);

          const nearBats = [b.s, b.s.lodNear!, b.e, b.e.lodNear!, b.g, b.g.lodNear!, b.m, b.m.lodNear!];
          const farBats = [b.s, b.s.lodFar!, b.e, b.e.lodFar!, b.g, b.g.lodFar!, b.m, b.m.lodFar!];
          expect(coplanarHits(nearBats, COPLANAR_STRICT), `${zone} (${tx},${ty}) seed=${seed} near coplanar`).toBe(0);
          expect(coplanarHits(farBats, COPLANAR_STRICT), `${zone} (${tx},${ty}) seed=${seed} far coplanar`).toBe(0);
          let maxE = 0;
          for (const bat of [...nearBats, ...farBats]) {
            for (let i = 0; i < bat.emis.length; i++) if (bat.emis[i] > maxE) maxE = bat.emis[i];
          }
          expect(maxE, `${zone} (${tx},${ty}) seed=${seed} dark-lot emissive`).toBe(0);

          const nearTris = nearBats.reduce((acc, bat) => acc + bat.pos.length / 9, 0);
          expect(nearTris, `${zone} (${tx},${ty}) seed=${seed} emits detailed yard/lot`).toBeGreaterThan(30);

          // Also verify merged 3x1 interior strip has zero cross-tile z-fighting
          if (seed === 1) {
            const mf = new Frame(shared, tx + 0.5, ty + 0.5, 0, rot);
            buildEmptyLot({ ...lot, f: mf });
          }
        }
      }
      expect(coplanarHits([shared.s, shared.e, shared.g, shared.m], COPLANAR_STRICT), `${zone} merged 3x1 strip`).toBe(0);
    }
  });
});
