import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../sim/constants.ts';
import type { StructureType, ZoneCategory, ZoneDensity } from '../types.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

/** Serviced, road-fronted zoned block (same layout as the sc3kZoningAndVariety fixtures). */
function setupServicedBlock(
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

  world.tiles[oy - 2][ox].structure = 'town_hall';
  world.tiles[oy - 2][ox].buildProgress = 100;
  world.tiles[oy - 2][ox + 2].structure = 'power_plant';
  world.tiles[oy - 2][ox + 2].buildProgress = 100;
  world.tiles[oy - 2][ox + 4].structure = 'university';
  world.tiles[oy - 2][ox + 4].buildProgress = 100;
  world.tiles[oy - 2][ox + 6].structure = 'park';
  world.tiles[oy - 2][ox + 6].buildProgress = 100;

  for (let dx = -1; dx <= Math.max(width, 7); dx++) {
    const rt = world.tiles[oy - 1][ox + dx];
    rt.structure = 'road';
    rt.roadStyle = 'street';
    rt.waterPipe = true;
    rt.buildProgress = 100;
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

/** Stamp a uniform merged parcel of `st` (as if built under the old zoning) at the block origin. */
function stampParcel(world: WorldState, ox: number, oy: number, size: number, st: StructureType): void {
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      const c = world.tiles[oy + dy][ox + dx];
      c.structure = st;
      c.structureEra = 3;
      c.level = 2;
      c.buildProgress = 100;
      c.builtYear = 1;
      c.maxHp = 5000;
      c.hp = 5000;
      c.multiTileOrigin = { x: ox, y: oy };
      c.multiTileSize = { w: size, h: size };
    }
  }
}

function primariesIn(world: WorldState, ox: number, oy: number, size: number) {
  const out: { structure: StructureType; w: number; h: number }[] = [];
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      if (t.structure === 'none' || !isMultiTilePrimary(t)) continue;
      const sz = getMultiTileSize(t);
      out.push({ structure: t.structure, w: sz.w, h: sz.h });
    }
  }
  return out;
}

describe('redevelopment respects per-tier parcel footprint caps', () => {
  it('a uniform 3x3 Tier-III apartment parcel repainted Tier-II commercial is rebuilt at most 2x2', () => {
    // Block is painted Tier-II Commercial uniformly over the old 3x3 apartment complex.
    const { world, ox, oy } = setupServicedBlock(5100, 3, 3, 'commercial', 2);
    stampParcel(world, ox, oy, 3, 'apartment');
    evaluateCitySystems(world);

    const origin = world.tiles[oy][ox];
    for (let i = 0; i < 16 && origin.structure === 'apartment'; i++) world.stepWorldTick();
    expect(origin.structure, 'origin should have been redeveloped').not.toBe('apartment');

    for (let i = 0; i < 8; i++) world.stepWorldTick();
    for (const p of primariesIn(world, ox, oy, 3)) {
      if (p.structure === 'apartment') continue; // not-yet-redeveloped former member
      expect(p.w, `${p.structure} width`).toBeLessThanOrEqual(2);
      expect(p.h, `${p.structure} height`).toBeLessThanOrEqual(2);
    }
  }, SIM_TEST_TIMEOUT_MS);

  it('a uniform 2x2 parcel repainted Tier-I industrial never keeps a 2x2 footprint', () => {
    const { world, ox, oy } = setupServicedBlock(5200, 2, 2, 'industrial', 1);
    stampParcel(world, ox, oy, 2, 'bank');
    evaluateCitySystems(world);

    const origin = world.tiles[oy][ox];
    for (let i = 0; i < 16 && origin.structure === 'bank'; i++) world.stepWorldTick();
    expect(origin.structure, 'origin should have been redeveloped').not.toBe('bank');

    for (let i = 0; i < 8; i++) world.stepWorldTick();
    for (const p of primariesIn(world, ox, oy, 2)) {
      expect(p.w * p.h, `${p.structure} Tier-I footprint`).toBeLessThanOrEqual(2);
      if (p.w * p.h === 2) {
        expect(['farm', 'lumber_camp', 'market', 'villa']).toContain(p.structure);
      }
    }
  });
});
