import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { STRUCTURE_DEFS, ZONE_REDEVELOPABLE_STRUCTURES } from '../sim/constants.ts';
import type { StructureType, Tile, ZoneCategory, ZoneDensity } from '../types.ts';

function freeLots(world: WorldState, count: number): Tile[] {
  const civ = world.getChosenCiv();
  const cap = civ.capital!;
  const lots = world.tiles
    .flat()
    .filter(
      (t) =>
        t.ownerCivId === civ.id &&
        t.terrain !== 'lava' &&
        t.elevation >= 1 &&
        t.elevation <= 2 &&
        t.structure === 'none' &&
        Math.hypot(t.x - cap.x, t.y - cap.y) <= 8
    )
    .sort((a, b) => Math.hypot(a.x - cap.x, a.y - cap.y) - Math.hypot(b.x - cap.x, b.y - cap.y));
  expect(lots.length).toBeGreaterThanOrEqual(count);
  return lots.slice(0, count);
}

function placeBuilding(world: WorldState, t: Tile, st: StructureType, zone: ZoneCategory, density: ZoneDensity): void {
  t.structure = st;
  t.ownerCivId = world.getChosenCiv().id;
  t.zone = zone;
  t.zoneDensity = density;
  t.buildProgress = 100;
  t.level = 1;
  t.maxHp = STRUCTURE_DEFS[st].maxHp;
  t.hp = STRUCTURE_DEFS[st].maxHp;
}

describe('zone tool over zone-grown agri/forge lots', () => {
  it('shares the redevelopable set with the AI, including farm/forge/granary', () => {
    for (const st of ['farm', 'forge', 'granary'] as StructureType[]) {
      expect(ZONE_REDEVELOPABLE_STRUCTURES.has(st)).toBe(true);
    }
  });

  it('upzones and rezones Tier-I industrial forges, farms and granaries', () => {
    const world = new WorldState('living_pantheon', 2026);
    const lots = freeLots(world, 3);
    const kinds: StructureType[] = ['forge', 'farm', 'granary'];
    lots.forEach((t, i) => placeBuilding(world, t, kinds[i], 'industrial', 1));
    const coords = lots.map((t) => ({ x: t.x, y: t.y }));

    world.setZoneDensity(3);
    const preview = world.previewToolDetails('zone_ind', coords);
    expect(preview.label).toContain('3 lot(s) · Tier III');
    const up = world.applyToolToTiles('zone_ind', coords);
    expect(up.appliedCount).toBe(3);
    for (const c of coords) {
      const t = world.tiles[c.y][c.x];
      expect(t.zone).toBe('industrial');
      expect(t.zoneDensity).toBe(3);
    }

    world.setZoneDensity(2);
    const re = world.applyToolToTiles('zone_res', coords);
    expect(re.appliedCount).toBe(3);
    for (const c of coords) {
      const t = world.tiles[c.y][c.x];
      expect(t.zone).toBe('residential');
      expect(t.zoneDensity).toBe(2);
    }
  });

  it('leaves hand-placed (unzoned) farms and granaries alone', () => {
    const world = new WorldState('living_pantheon', 2026);
    const [farmLot, granaryLot] = freeLots(world, 2);
    placeBuilding(world, farmLot, 'farm', 'none', 1);
    placeBuilding(world, granaryLot, 'granary', 'none', 1);

    world.setZoneDensity(1);
    const out = world.applyToolToTiles('zone_ind', [
      { x: farmLot.x, y: farmLot.y },
      { x: granaryLot.x, y: granaryLot.y },
    ]);
    expect(out.appliedCount).toBe(0);
    expect(farmLot.zone).toBe('none');
    expect(granaryLot.zone).toBe('none');
    expect(farmLot.structure).toBe('farm');
    expect(granaryLot.structure).toBe('granary');
  });
});
