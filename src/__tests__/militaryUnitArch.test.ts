import { describe, expect, it } from 'vitest';
import type { EraId, UnitRole } from '../types.ts';
import { resolveUnitArch } from '../render3d/dynamic/pedestrians.ts';
import { createArchetypeGeometries } from '../render3d/dynamic/models.ts';
import { ARCHETYPE_IDS, ARCHETYPE_TINTABLE } from '../render3d/dynamic/types.ts';
import { WorldState } from '../sim/engine.ts';

const arch = (role: UnitRole, era: EraId, isRaider = false) => resolveUnitArch({ role, era, isRaider });

describe('AD8 military unit archetype mapping (role, era, raider)', () => {
  it('swaps soldier, archer, cavalry, siege and warship models per era', () => {
    const kits: Record<EraId, [string, string, string, string, string]> = {
      1: ['tribesman', 'hunter', 'tribal_rider', 'ram', 'canoe'],
      2: ['hoplite', 'bowman', 'chariot', 'ballista', 'trireme'],
      3: ['soldier', 'archer', 'cavalry', 'siege', 'warship'],
      4: ['vanguard', 'marksman', 'interceptor', 'pulse_artillery', 'aegis_cruiser'],
      5: ['celestial', 'starbow', 'pegasus', 'solar_cannon', 'dreadnought'],
    };
    for (const era of [1, 2, 3, 4, 5] as EraId[]) {
      const [soldier, archer, cavalry, siege, warship] = kits[era];
      expect(arch('soldier', era), `era ${era} soldier`).toBe(soldier);
      expect(arch('archer', era), `era ${era} archer`).toBe(archer);
      expect(arch('cavalry', era), `era ${era} cavalry`).toBe(cavalry);
      expect(arch('siege', era), `era ${era} siege`).toBe(siege);
      expect(arch('warship', era), `era ${era} warship`).toBe(warship);
    }
  });

  it('gives the mage a look per era (shaman, oracle, wizard, technomancer, astral sage)', () => {
    const mages: Record<EraId, string> = { 1: 'shaman', 2: 'oracle', 3: 'mage', 4: 'technomancer', 5: 'astral_sage' };
    for (const era of [1, 2, 3, 4, 5] as EraId[]) expect(arch('mage', era), `era ${era} mage`).toBe(mages[era]);
  });

  it('falls back to the base model when the era is missing (older saves)', () => {
    expect(resolveUnitArch({ role: 'soldier', era: undefined as unknown as EraId, isRaider: false })).toBe('soldier');
  });

  it('gives sapper, ranger and paladin their own models in every era', () => {
    for (const era of [1, 3, 5] as EraId[]) {
      expect(arch('sapper', era)).toBe('sapper');
      expect(arch('ranger', era)).toBe('ranger');
      expect(arch('paladin', era)).toBe('paladin');
    }
  });

  it('renders raiding infantry as raiders, leaving other raider roles on their base model', () => {
    for (const role of ['soldier', 'sapper', 'archer', 'ranger'] as UnitRole[]) {
      expect(arch(role, 2, true)).toBe('raider');
      expect(arch(role, 5, true)).toBe('raider');
    }
    expect(arch('cavalry', 3, true)).toBe('cavalry');
    expect(arch('cavalry', 1, true)).toBe('tribal_rider');
    expect(arch('cavalry', 2, true)).toBe('chariot');
    expect(arch('siege', 4, true)).toBe('pulse_artillery');
    expect(arch('cavalry', 5, true)).toBe('pegasus');
    expect(arch('villager', 3)).toBe('pedestrian');
  });

  it('every resolved archetype has a geometry with realm-tintable parts', () => {
    const geos = createArchetypeGeometries();
    const ids = [
      ...['tribesman', 'hunter', 'tribal_rider', 'hoplite', 'bowman', 'chariot', 'ram', 'ballista', 'canoe', 'trireme'],
      ...['vanguard', 'marksman', 'interceptor', 'pulse_artillery', 'aegis_cruiser'],
      ...['celestial', 'starbow', 'pegasus', 'solar_cannon', 'dreadnought'],
      ...['sapper', 'ranger', 'raider', 'paladin'],
      ...['shaman', 'oracle', 'technomancer', 'astral_sage'],
    ] as const;
    for (const id of ids) {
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

describe('AD8 monster era variants', () => {
  const MONSTER_KITS: Record<EraId, [string, string, string]> = {
    1: ['wyrm', 'earth_titan', 'leviathan'],
    2: ['wyrm', 'earth_titan', 'leviathan'],
    3: ['dragon', 'behemoth', 'kraken'],
    4: ['sky_drake', 'iron_colossus', 'abyssal_kraken'],
    5: ['star_wyrm', 'crystal_titan', 'void_kraken'],
  };

  it('gives dragon, behemoth and kraken a look per era (primal, base, machine age, astral)', () => {
    for (const era of [1, 2, 3, 4, 5] as EraId[]) {
      const [dragon, behemoth, kraken] = MONSTER_KITS[era];
      expect(arch('dragon', era), `era ${era} dragon`).toBe(dragon);
      expect(arch('behemoth', era), `era ${era} behemoth`).toBe(behemoth);
      expect(arch('kraken', era), `era ${era} kraken`).toBe(kraken);
    }
  });

  it('never realm-tints a monster variant and keeps each within the monster budget', () => {
    const geos = createArchetypeGeometries();
    const variants = [...new Set(Object.values(MONSTER_KITS).flat())];
    for (const id of variants) {
      expect(ARCHETYPE_TINTABLE[id as keyof typeof ARCHETYPE_TINTABLE], `${id} tintable flag`).toBe(false);
      const g = geos[id as keyof typeof geos];
      const t = g.getAttribute('aTint');
      for (let i = 0; i < t.count; i++) expect(t.getX(i), `${id} aTint`).toBe(0);
      expect(g.getAttribute('position').count / 3, `${id} triangle budget`).toBeLessThanOrEqual(700);
    }
    for (const id of ARCHETYPE_IDS) geos[id].dispose();
  });

  it("summons god-power monsters in the summoner's era (it was hardcoded to Age IV)", () => {
    const world = new WorldState('living_pantheon', 2026);
    const civ = world.getChosenCiv();
    world.infiniteMana = true;
    civ.era = 2;
    world.applyToolToTiles('spawn_dragon', [civ.capital!]);
    const dragon = world.units.find((u) => u.role === 'dragon');
    expect(dragon?.era).toBe(2);
    expect(resolveUnitArch(dragon!)).toBe('wyrm');
    civ.era = 5;
    world.applyToolToTiles('spawn_behemoth', [civ.capital!]);
    const behemoth = world.units.find((u) => u.role === 'behemoth');
    expect(behemoth?.era).toBe(5);
    expect(resolveUnitArch(behemoth!)).toBe('crystal_titan');
  });
});
