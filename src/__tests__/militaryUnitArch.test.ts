import { describe, expect, it } from 'vitest';
import type { EraId, UnitRole } from '../types.ts';
import { resolveUnitArch } from '../render3d/dynamic/pedestrians.ts';
import { createArchetypeGeometries } from '../render3d/dynamic/models.ts';
import { ARCHETYPE_IDS } from '../render3d/dynamic/types.ts';

const arch = (role: UnitRole, era: EraId, isRaider = false) => resolveUnitArch({ role, era, isRaider });

describe('AD8 military unit archetype mapping (role, era, raider)', () => {
  it('keeps classic gear before Age IV and switches to gunpowder gear from Age IV', () => {
    for (const era of [1, 2, 3] as EraId[]) {
      expect(arch('soldier', era)).toBe('soldier');
      expect(arch('archer', era)).toBe('archer');
      expect(arch('siege', era)).toBe('siege');
      expect(arch('warship', era)).toBe('warship');
    }
    for (const era of [4, 5] as EraId[]) {
      expect(arch('soldier', era)).toBe('musketeer');
      expect(arch('archer', era)).toBe('rifleman');
      expect(arch('siege', era)).toBe('cannon');
      expect(arch('warship', era)).toBe('steamship');
    }
  });

  it('gives sapper, ranger and paladin their own models in every era', () => {
    for (const era of [1, 3, 5] as EraId[]) {
      expect(arch('sapper', era)).toBe('sapper');
      expect(arch('ranger', era)).toBe('ranger');
      expect(arch('paladin', era)).toBe('paladin');
      expect(arch('cavalry', era)).toBe('cavalry');
      expect(arch('mage', era)).toBe('mage');
    }
  });

  it('renders raiding infantry as raiders, leaving other raider roles on their base model', () => {
    for (const role of ['soldier', 'sapper', 'archer', 'ranger'] as UnitRole[]) {
      expect(arch(role, 2, true)).toBe('raider');
      expect(arch(role, 5, true)).toBe('raider');
    }
    expect(arch('cavalry', 3, true)).toBe('cavalry');
    expect(arch('siege', 4, true)).toBe('cannon');
    expect(arch('villager', 3)).toBe('pedestrian');
  });

  it('every resolved archetype has a geometry with realm-tintable parts', () => {
    const geos = createArchetypeGeometries();
    for (const id of ['musketeer', 'rifleman', 'sapper', 'ranger', 'raider', 'paladin', 'cannon', 'steamship'] as const) {
      const g = geos[id];
      expect(g, id).toBeDefined();
      const t = g.getAttribute('aTint');
      let tinted = 0;
      for (let i = 0; i < t.count; i++) if (t.getX(i) > 0) tinted++;
      expect(tinted, `${id} realm-tinted vertices`).toBeGreaterThan(0);
      expect(g.getAttribute('position').count / 3, `${id} triangle budget`).toBeLessThanOrEqual(700);
    }
    for (const id of ARCHETYPE_IDS) geos[id].dispose();
  });
});
