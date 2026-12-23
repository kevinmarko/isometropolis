/**
 * Stone & Ore Mines need a real deposit. The Mill / Mine decree builds a mine only on a stone or gold-ore node (a bare
 * hill now gets a Lumber Mill), refuses a coal seam and leaves it untouched, and the computer civs follow the same
 * rule at every place they pick a mine or a lumber camp. Mines already standing are never re-checked.
 *
 * Small hand-made arenas on a `living_pantheon` world; no whole games.
 */
import { describe, expect, it } from 'vitest';
import { computeEconomyBreakdown, findBuildSiteForCiv, isArchetypeValidForZoneTier, pickArchetypeForZone } from '../sim/civAi.ts';
import { WorldState } from '../sim/engine.ts';
import { COAL_CAPITAL_REACH, createWorldMap } from '../sim/mapGen.ts';
import { MAP_PRESET_ORDER } from '../sim/mapPresetInfo.ts';
import {
  COAL_SEAM_PROTECTED_MESSAGE,
  MINE_NEEDS_DEPOSIT_MESSAGE,
  hasStoneDeposit,
  isCoalSeam,
} from '../sim/mineSites.ts';
import { MAP_SIZE, type Civilization, type StructureType, type Tile } from '../types.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

const SEED = 2026;
const A0 = 30;
const A1 = 70;

/** A flat, empty, owned arena on the player's side; every tile is a bare grass tile the decree can build on. */
function playerArena(rivals = false): { w: WorldState; me: Civilization } {
  const w = new WorldState('living_pantheon', SEED, false, { rivals });
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const me = w.getChosenCiv();
  for (let y = A0; y < A1; y++) {
    for (let x = A0; x < A1; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = me.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.districtId = null;
    }
  }
  return { w, me };
}

/** The same arena, with a computer civ (a finished town hall in the middle) owning it. */
function aiArena(): { w: WorldState; civ: Civilization } {
  const { w } = playerArena(true);
  const civ = w.civs.find((c) => c.id !== w.chosenCivId)!;
  civ.era = 2;
  civ.population = 20;
  civ.capital = { x: 50, y: 50 };
  civ.cities = [{ x: 50, y: 50 }];
  for (let y = A0; y < A1; y++) for (let x = A0; x < A1; x++) w.tiles[y][x].ownerCivId = civ.id;
  const hall = w.tiles[50][50];
  hall.structure = 'town_hall';
  hall.hp = hall.maxHp = 500;
  return { w, civ };
}

/** Where the computer civ would put a `kind`, as [x, y], or null when it finds no site. */
function siteFor(w: WorldState, civ: Civilization, kind: StructureType): [number, number] | null {
  const t = findBuildSiteForCiv(w, civ, kind);
  return t ? [t.x, t.y] : null;
}

function set(t: Tile, over: Partial<Tile>): Tile {
  Object.assign(t, over);
  return t;
}
const bareHill = (t: Tile): Tile => set(t, { terrain: 'hill', elevation: 2 });
const stoneNode = (t: Tile): Tile => set(t, { terrain: 'hill', elevation: 2, resourceNode: 'stone', resourceAmount: 120 });
const goldNode = (t: Tile): Tile => set(t, { terrain: 'hill', elevation: 2, resourceNode: 'gold_ore', resourceAmount: 90 });
const coalSeam = (t: Tile, terrain: Tile['terrain'] = 'hill'): Tile =>
  set(t, { terrain, elevation: 2, resourceNode: 'coal', resourceAmount: 150 });

describe('where a Stone & Ore Mine may stand: the two predicates', () => {
  it('only a stone or gold-ore node counts as a deposit, and only a coal node is a seam, whatever the terrain', () => {
    const { w } = playerArena();
    const t = w.tiles[40][40];
    expect(hasStoneDeposit(bareHill(t))).toBe(false);
    expect(hasStoneDeposit(set(t, { terrain: 'scorched' }))).toBe(false);
    expect(hasStoneDeposit(set(t, { terrain: 'grass', resourceNode: 'timber' }))).toBe(false);
    expect(hasStoneDeposit(set(t, { terrain: 'grass', resourceNode: 'stone' }))).toBe(true);
    expect(hasStoneDeposit(set(t, { terrain: 'grass', resourceNode: 'gold_ore' }))).toBe(true);
    expect(hasStoneDeposit(coalSeam(t))).toBe(false);

    expect(isCoalSeam(set(t, { terrain: 'grass', resourceNode: 'coal' }))).toBe(true); // a capital's seam on bare grass
    expect(isCoalSeam(coalSeam(t, 'hill'))).toBe(true);
    expect(isCoalSeam(set(t, { terrain: 'hill', resourceNode: 'stone' }))).toBe(false);
    expect(isCoalSeam(set(t, { terrain: 'hill', resourceNode: 'none' }))).toBe(false);
  });

  it('the two messages are plain: they say what to build or use, not an internal name', () => {
    expect(COAL_SEAM_PROTECTED_MESSAGE).toMatch(/coal seam/i);
    expect(COAL_SEAM_PROTECTED_MESSAGE).toMatch(/Coal Mine/);
    expect(MINE_NEEDS_DEPOSIT_MESSAGE).toMatch(/stone or gold-ore deposit/);
    for (const m of [COAL_SEAM_PROTECTED_MESSAGE, MINE_NEEDS_DEPOSIT_MESSAGE]) expect(m).not.toMatch(/resourceNode|hasStoneDeposit|undefined/);
  });
});

describe('the Mill / Mine decree', () => {
  it('a bare hill gets a lumber mill, not a mine', () => {
    const { w } = playerArena();
    for (const [x, y] of [[40, 40], [42, 40]] as const) bareHill(w.tiles[y][x]);
    set(w.tiles[40][42], { terrain: 'scorched' });
    for (const [x, y] of [[40, 40], [42, 40]] as const) {
      const out = w.applyToolToTiles('civ_industry', [{ x, y }]);
      expect(out.appliedCount).toBe(1);
      expect(w.tiles[y][x].structure).toBe('lumber_camp');
    }
  });

  it('a stone node or a gold ore node gets a mine', () => {
    const { w } = playerArena();
    stoneNode(w.tiles[40][40]);
    goldNode(w.tiles[40][42]);
    expect(w.applyToolToTiles('civ_industry', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_industry', [{ x: 42, y: 40 }]).appliedCount).toBe(1);
    expect(w.tiles[40][40].structure).toBe('mine');
    expect(w.tiles[40][42].structure).toBe('mine');
  });

  it('a node on flat grass still gets a mine: the deposit decides, not the ground', () => {
    const { w } = playerArena();
    set(w.tiles[40][40], { resourceNode: 'stone', resourceAmount: 80 });
    expect(w.applyToolToTiles('civ_industry', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
    expect(w.tiles[40][40].structure).toBe('mine');
  });

  it('a coal seam gets nothing and the seam is untouched', () => {
    const { w, me } = playerArena();
    coalSeam(w.tiles[40][40], 'hill');
    set(w.tiles[40][44], { terrain: 'grass', resourceNode: 'coal', resourceAmount: 110 }); // a capital's seam on bare grass
    const woodBefore = me.wood;
    const stoneBefore = me.stone;
    for (const [x, y, amount] of [[40, 40, 150], [44, 40, 110]] as const) {
      const out = w.applyToolToTiles('civ_industry', [{ x, y }]);
      expect(out.appliedCount).toBe(0);
      expect(out.reason).toBe(COAL_SEAM_PROTECTED_MESSAGE);
      const t = w.tiles[y][x];
      expect(t.structure).toBe('none');
      expect(t.resourceNode).toBe('coal');
      expect(t.resourceAmount).toBe(amount);
    }
    expect(me.wood).toBe(woodBefore);
    expect(me.stone).toBe(stoneBefore);
  });

  it('the refusal also holds when infinite mana is off and when the seam is under a forest', () => {
    const { w, me } = playerArena();
    w.infiniteMana = false;
    me.wood = me.stone = me.gold = 500;
    coalSeam(w.tiles[40][40], 'forest');
    const out = w.applyToolToTiles('civ_industry', [{ x: 40, y: 40 }]);
    expect(out.appliedCount).toBe(0);
    expect(out.reason).toBe(COAL_SEAM_PROTECTED_MESSAGE);
    expect(w.tiles[40][40].resourceNode).toBe('coal');
    expect(w.tiles[40][40].terrain).toBe('forest');
    expect(me.wood).toBe(500);
  });

  it('a dragged lot never covers a coal seam, whichever corner it sits in', () => {
    const { w } = playerArena();
    for (const [sx, sy] of [[40, 40], [41, 40], [40, 41], [41, 41]] as const) {
      const fresh = playerArena().w;
      coalSeam(fresh.tiles[sy][sx]);
      const out = fresh.applyToolToTiles('civ_industry', [{ x: 40, y: 40 }, { x: 41, y: 40 }, { x: 40, y: 41 }, { x: 41, y: 41 }]);
      expect(out.appliedCount, `seam at ${sx},${sy}`).toBe(0);
      expect(out.reason).toBe(COAL_SEAM_PROTECTED_MESSAGE);
      expect(fresh.tiles[sy][sx].resourceNode).toBe('coal');
      expect(fresh.tiles[sy][sx].resourceAmount).toBe(150);
      for (const [x, y] of [[40, 40], [41, 40], [40, 41], [41, 41]] as const) expect(fresh.tiles[y][x].structure).toBe('none');
    }
    // and the same lot with no seam in it is built
    const clean = w.applyToolToTiles('civ_industry', [{ x: 40, y: 40 }, { x: 41, y: 40 }, { x: 40, y: 41 }, { x: 41, y: 41 }]);
    expect(clean.appliedCount).toBeGreaterThan(0);
  });

  it('the hover preview says why a coal seam is refused', () => {
    const { w } = playerArena();
    coalSeam(w.tiles[40][40]);
    const d = w.previewToolDetails('civ_industry', [{ x: 40, y: 40 }]);
    expect(d.validTiles).toBe(0);
    expect(d.label).toBe(COAL_SEAM_PROTECTED_MESSAGE);
    // a lot with the seam in its first corner or in its last one
    for (const [sx, sy] of [[40, 40], [41, 40]] as const) {
      const fresh = playerArena().w;
      coalSeam(fresh.tiles[sy][sx]);
      const lot = fresh.previewToolDetails('civ_industry', [{ x: 40, y: 40 }, { x: 41, y: 40 }]);
      expect(lot.validTiles, `seam at ${sx},${sy}`).toBe(0);
      expect(lot.label).toBe(COAL_SEAM_PROTECTED_MESSAGE);
    }
    // the same lot on clean ground previews as buildable
    expect(playerArena().w.previewToolDetails('civ_industry', [{ x: 40, y: 40 }, { x: 41, y: 40 }]).validTiles).toBe(2);
  });

  it('mines already standing on bare hills are untouched after 20 ticks', () => {
    const { w } = playerArena();
    const spots = [[40, 40], [42, 40], [44, 40]] as const;
    for (const [x, y] of spots) {
      const t = bareHill(w.tiles[y][x]);
      t.structure = 'mine';
      t.level = 1;
      t.hp = t.maxHp = 150;
      t.buildProgress = 100;
    }
    set(w.tiles[40][44], { terrain: 'scorched' });
    for (let i = 0; i < 20; i++) w.stepWorldTick();
    for (const [x, y] of spots) {
      const t = w.tiles[y][x];
      expect(t.structure, `${x},${y}`).toBe('mine');
      expect(t.resourceNode).toBe('none');
    }
  }, SIM_TEST_TIMEOUT_MS);
});

describe('the computer civs follow the same rule', () => {
  it('a mine site is never a bare hill, scorched rock or a coal seam, and is found on a real deposit', () => {
    const { w, civ } = aiArena();
    // Bare hills, scorched rock and coal seams (on a hill and on bare grass) all around the town; no deposit anywhere.
    for (let y = 40; y < 60; y += 2) {
      for (let x = 40; x < 60; x += 2) {
        if (x === 50 && y === 50) continue;
        const t = w.tiles[y][x];
        if ((x + y) % 3 === 0) bareHill(t);
        else if ((x + y) % 3 === 1) set(t, { terrain: 'scorched', elevation: 1 });
        else if ((x + y) % 4 === 0) coalSeam(t);
        else set(t, { terrain: 'grass', resourceNode: 'coal', resourceAmount: 100 });
      }
    }
    for (let i = 0; i < 12; i++) expect(siteFor(w, civ, 'mine')).toBeNull();

    stoneNode(w.tiles[47][56]);
    for (let i = 0; i < 12; i++) expect(siteFor(w, civ, 'mine')).toEqual([56, 47]);
    // a gold node counts too, and wins when it is the only one left
    w.tiles[47][56].resourceNode = 'none';
    goldNode(w.tiles[53][44]);
    expect(siteFor(w, civ, 'mine')).toEqual([44, 53]);
  });

  it('a lumber camp site is never a coal seam, even when a seam is the only bare ground left', () => {
    const { w, civ } = aiArena();
    // Every tile of the arena is a seam but one.
    for (let y = A0; y < A1; y++) for (let x = A0; x < A1; x++) if (!(x === 50 && y === 50)) coalSeam(w.tiles[y][x], 'forest');
    for (let i = 0; i < 12; i++) expect(siteFor(w, civ, 'lumber_camp')).toBeNull();
    set(w.tiles[52][54], { resourceNode: 'none', resourceAmount: 0 });
    for (let i = 0; i < 12; i++) expect(siteFor(w, civ, 'lumber_camp')).toEqual([54, 52]);
  });

  it('zone growth builds a mine only on a deposit, and a lumber mill never on a coal seam', () => {
    const { w } = aiArena();
    const industrial = (t: Tile): StructureType => pickArchetypeForZone(w, t, 'industrial', 1, undefined, undefined, () => 0.5);
    const hill = bareHill(w.tiles[40][40]);
    const rock = set(w.tiles[40][42], { terrain: 'scorched', elevation: 1 });
    const stone = stoneNode(w.tiles[40][44]);
    const gold = goldNode(w.tiles[40][46]);
    const seamHill = coalSeam(w.tiles[40][48], 'hill');
    const seamGrass = set(w.tiles[40][50], { terrain: 'grass', resourceNode: 'coal', resourceAmount: 100 });
    const seamForest = coalSeam(w.tiles[40][52], 'forest');
    const forest = set(w.tiles[40][54], { terrain: 'forest' });
    const timber = set(w.tiles[40][56], { terrain: 'grass', resourceNode: 'timber', resourceAmount: 80 });

    expect(industrial(hill)).not.toBe('mine');
    expect(industrial(rock)).not.toBe('mine');
    expect(industrial(stone)).toBe('mine');
    expect(industrial(gold)).toBe('mine');
    for (const seam of [seamHill, seamGrass, seamForest]) {
      expect(['mine', 'lumber_camp']).not.toContain(industrial(seam));
    }
    // the lumber rule is otherwise unchanged
    expect(industrial(forest)).toBe('lumber_camp');
    expect(industrial(timber)).toBe('lumber_camp');
  });

  it('a mining district still builds mines on deposits only, never on a bare hill or a coal seam', () => {
    const { w, civ } = aiArena();
    const d = w.createDistrict(civ.id, 'Quarry Row');
    d.specialization = 'mining';
    for (let y = 38; y < 42; y++) for (let x = 38; x < 58; x++) w.tiles[y][x].districtId = d.id;
    const pick = (t: Tile, tier: 1 | 2) => pickArchetypeForZone(w, t, 'industrial', tier, undefined, undefined, () => 0.5);
    const plain = w.tiles[40][40];
    const hill = bareHill(w.tiles[40][42]);
    const stone = stoneNode(w.tiles[40][44]);
    const seam = coalSeam(w.tiles[40][46], 'hill');
    for (const tier of [1, 2] as const) {
      expect(pick(stone, tier)).toBe('mine');
      expect(pick(plain, tier)).not.toBe('mine');
      expect(pick(hill, tier)).not.toBe('mine');
      expect(['mine', 'lumber_camp']).not.toContain(pick(seam, tier));
    }
  });
});

describe('zone growth: what the picker builds is always accepted by the validity check', () => {
  // `isArchetypeValidForZoneTier` decides whether a standing building still belongs on its lot; if the picker ever
  // returns something it rejects, the upgrade scan would tear the building down and re-pick it, over and over.
  const KINDS: Array<{ name: string; prep: (t: Tile) => Tile }> = [
    { name: 'stone node', prep: stoneNode },
    { name: 'gold ore node', prep: goldNode },
    { name: 'bare hill', prep: bareHill },
    { name: 'scorched rock', prep: (t) => set(t, { terrain: 'scorched', elevation: 1 }) },
    { name: 'coal seam on a hill', prep: (t) => coalSeam(t, 'hill') },
    { name: 'coal seam on bare grass', prep: (t) => set(t, { terrain: 'grass', resourceNode: 'coal', resourceAmount: 100 }) },
    { name: 'coal seam under forest', prep: (t) => coalSeam(t, 'forest') },
    { name: 'plain grass', prep: (t) => t },
    { name: 'forest', prep: (t) => set(t, { terrain: 'forest' }) },
  ];
  const ROLLS = [0.02, 0.2, 0.4, 0.6, 0.8, 0.98];

  for (const spec of ['mining', 'forestry', 'general'] as const) {
    it(`${spec} district: every pick, on every kind of ground, at tiers 1 and 2 and in both eras, is valid for its lot`, () => {
      const { w, civ } = aiArena();
      const d = w.createDistrict(civ.id, 'Agreement Row');
      d.specialization = spec;
      const problems: string[] = [];
      let n = 0;
      for (const era of [1, 2] as const) {
        civ.era = era;
        for (const tier of [1, 2] as const) {
          KINDS.forEach((kind, i) => {
            const t = kind.prep(w.tiles[40][36 + i * 2]);
            t.districtId = spec === 'general' ? null : d.id;
            for (const roll of ROLLS) {
              const picked = pickArchetypeForZone(w, t, 'industrial', tier, undefined, undefined, () => roll);
              n++;
              if (!isArchetypeValidForZoneTier(w, t, picked, 'industrial', tier)) {
                problems.push(`${spec}/era ${era}/tier ${tier}/${kind.name}/roll ${roll}: picked ${picked}, judged invalid`);
              }
            }
          });
        }
      }
      expect(n).toBe(2 * 2 * KINDS.length * ROLLS.length);
      expect(problems.slice(0, 5)).toEqual([]);
    });
  }

  it('a mine already standing on a bare hill in a mining district stays valid, at tiers 1 and 2', () => {
    const { w, civ } = aiArena();
    const d = w.createDistrict(civ.id, 'Old Quarry Row');
    d.specialization = 'mining';
    const hill = bareHill(w.tiles[40][40]);
    hill.districtId = d.id;
    for (const tier of [1, 2] as const) expect(isArchetypeValidForZoneTier(w, hill, 'mine', 'industrial', tier)).toBe(true);
    // on a real deposit the district still wants nothing but its mine
    const stone = stoneNode(w.tiles[40][42]);
    stone.districtId = d.id;
    for (const tier of [1, 2] as const) {
      expect(isArchetypeValidForZoneTier(w, stone, 'mine', 'industrial', tier)).toBe(true);
      expect(isArchetypeValidForZoneTier(w, stone, 'workshop', 'industrial', tier)).toBe(false);
    }
  });

  it('a mine already standing on a bare hill (an older save) keeps working and is never re-checked', () => {
    // Before deposits mattered, any hill could hold a mine. Rebuild that city: a real mine, then the deposit taken away.
    const { w, me } = playerArena();
    const hall = w.tiles[50][50];
    hall.structure = 'town_hall';
    hall.hp = hall.maxHp = 500;
    me.capital = { x: 50, y: 50 };
    me.cities = [{ x: 50, y: 50 }];
    const hill = stoneNode(w.tiles[40][40]);
    expect(w.applyToolToTiles('civ_industry', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
    expect(hill.structure).toBe('mine');
    hill.buildProgress = 100;
    hill.resourceNode = 'none';
    hill.resourceAmount = 0;
    expect(hasStoneDeposit(hill)).toBe(false);
    expect(hill.terrain).toBe('hill');

    const stoneRate = (world: WorldState): number => computeEconomyBreakdown(world, world.getChosenCiv()).stonePerTick;
    expect(stoneRate(w)).toBeGreaterThan(0); // still counted as a working mine
    const stoneBefore = me.stone;
    for (let i = 0; i < 3; i++) w.stepWorldTick();
    expect(hill.structure).toBe('mine'); // not torn down, not swapped for a lumber camp
    expect(me.stone).toBeGreaterThan(stoneBefore); // and it kept producing

    // The same through a save and load, which is how an older save reaches the game.
    const loaded = WorldState.deserialize(w.serialize());
    const back = loaded.tiles[40][40];
    expect(back.structure).toBe('mine');
    expect(back.resourceNode).toBe('none');
    expect(stoneRate(loaded)).toBeGreaterThan(0);
    const loadedStone = loaded.getChosenCiv().stone;
    for (let i = 0; i < 3; i++) loaded.stepWorldTick();
    expect(loaded.tiles[40][40].structure).toBe('mine');
    expect(loaded.getChosenCiv().stone).toBeGreaterThan(loadedStone);
  });

  it('a forestry district never counts a lumber camp as the right thing for a coal seam at tier 1', () => {
    const { w, civ } = aiArena();
    const d = w.createDistrict(civ.id, 'Timber Row');
    d.specialization = 'forestry';
    const seam = coalSeam(w.tiles[40][40], 'forest');
    seam.districtId = d.id;
    const open = set(w.tiles[40][42], { terrain: 'forest' });
    open.districtId = d.id;
    expect(isArchetypeValidForZoneTier(w, open, 'lumber_camp', 'industrial', 1)).toBe(true);
    expect(isArchetypeValidForZoneTier(w, open, 'workshop', 'industrial', 1)).toBe(false);
    // a seam is not a forestry lot at tier 1: the ordinary tier-1 pool applies to it
    expect(isArchetypeValidForZoneTier(w, seam, 'workshop', 'industrial', 1)).toBe(true);
  });
});

describe('every preset still gives each capital a stone or gold deposit to mine', () => {
  // 14 tiles is the radius the generator promises for coal (`COAL_CAPITAL_REACH`) and the one the capital guarantee test
  // in coalGeneration.test.ts uses, so stone and coal are held to the same short walk. The worst real distance at this
  // seed is 12.4 tiles (alpine_fjord); the earlier bound of 24 sat well above every real value, so a deposit pushed
  // 10 tiles further out would still have passed. Stone is not guaranteed by the generator (seed 7 on archipelago_realms
  // has none within 56 tiles of one capital), so this checks seed 2026 only and will need a new bound if that map changes.
  const REACH = COAL_CAPITAL_REACH;
  for (const preset of MAP_PRESET_ORDER) {
    it(`${preset}: a stone or gold-ore node lies within ${REACH} tiles of every capital`, () => {
      const m = createWorldMap(preset, SEED);
      expect(m.spawns.length).toBeGreaterThan(0);
      for (const s of m.spawns) {
        let best = Infinity;
        for (let y = Math.max(0, s.y - REACH); y <= Math.min(MAP_SIZE - 1, s.y + REACH); y++) {
          for (let x = Math.max(0, s.x - REACH); x <= Math.min(MAP_SIZE - 1, s.x + REACH); x++) {
            if (hasStoneDeposit(m.tiles[y][x])) best = Math.min(best, Math.hypot(x - s.x, y - s.y));
          }
        }
        expect(best, `${preset} capital at ${s.x},${s.y}`).toBeLessThanOrEqual(REACH);
      }
    });
  }
});
