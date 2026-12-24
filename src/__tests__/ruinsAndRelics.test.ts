/**
 * Ruins and relics: zoning and town growth leave unexplored ruins for the player to choose about, the player is told
 * where those ruins are, a relic swap shows both relics first, and a blockbuster exhibition lifts tourism and mood.
 */
import { describe, expect, it } from 'vitest';
import { growNightlifeQuarters, processZonesForCiv, recalculateTerritories } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { invalidateDesirabilityCache } from '../sim/desirability.ts';
import { WorldState } from '../sim/engine.ts';
import { startCityEvent, stepEventsTick } from '../sim/events.ts';
import { getActiveSpectacleEffects } from '../sim/spectacles.ts';
import { isUnexploredRuin, previewRelicSwap } from '../sim/tourism.ts';
import { buildProblemGroups, createRuinLotCache, findExplorableRuins } from '../ui/problemsModel.ts';
import { renderProblemsHtml } from '../ui/problemsView.ts';
import { relicSwapChooserHtml, relicSwapSummary } from '../ui/relicSwapView.ts';
import type { ArchaeologicalArtifact, ArtifactTheme, Civilization, StructureType, Tile } from '../types.ts';

/** A flat, empty grass square around (40..60, 30..60), owned by the player, with every other civ out of the way. */
function makeWorld(seed: number): WorldState {
  const world = new WorldState('living_pantheon', seed);
  world.infiniteMana = true;
  world.paceYear = 20;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  civ.population = 1200;
  civ.residents = 1200;
  civ.gold = 20_000;
  civ.food = 10_000;
  civ.archaeology = undefined;
  for (let y = 30; y < 80; y++) {
    for (let x = 30; x < 80; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 75;
      t.fertility = 50;
      t.structure = 'none';
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.ownerCivId = civ.id;
      t.historic = false;
      t.buildProgress = 0;
      t.blightLevel = 0;
      t.vacantSince = undefined;
      t.excavated = undefined;
      t.ruinKind = undefined;
      t.ruinArtifactSeed = undefined;
      t.districtId = null;
    }
  }
  return world;
}

function put(world: WorldState, x: number, y: number, st: StructureType, extra: Partial<Tile> = {}): Tile {
  const t = world.tiles[y][x];
  t.structure = st;
  t.buildProgress = 100;
  t.level = 2;
  t.builtYear = 5;
  Object.assign(t, extra);
  return t;
}

function seedServicedBlock(world: WorldState): void {
  put(world, 40, 38, 'town_hall');
  put(world, 42, 38, 'power_plant');
  put(world, 43, 38, 'market');
  put(world, 44, 38, 'hospital');
  put(world, 46, 38, 'police_station');
  put(world, 48, 38, 'fire_station');
  put(world, 50, 38, 'university');
  for (let dx = -1; dx <= 20; dx++) {
    put(world, 40 + dx, 39, 'road', { roadStyle: 'street', waterPipe: true });
    put(world, 40 + dx, 43, 'road', { roadStyle: 'street', waterPipe: true });
  }
}

function grow(world: WorldState, civ: Civilization, ticks = 60): void {
  for (let tick = 0; tick < ticks; tick++) {
    world.totalTicks = tick;
    invalidateDesirabilityCache();
    processZonesForCiv(world, civ, { residential: 80, commercial: 60, industrial: 60 });
  }
}

const relicCount = (civ: Civilization): number => civ.archaeology?.artifacts.length ?? 0;

function expectUntouchedRuin(t: Tile): void {
  expect(t.structure).toBe('ruins');
  expect(Boolean(t.excavated)).toBe(false);
  expect(t.multiTileOrigin ?? null).toBeNull();
}

describe('zoning and town growth leave unexplored ruins alone', () => {
  it('knows which ruins are still unexplored', () => {
    expect(isUnexploredRuin({ structure: 'ruins' })).toBe(true);
    expect(isUnexploredRuin({ structure: 'ruins', excavated: true })).toBe(false);
    expect(isUnexploredRuin({ structure: 'ruins', ruinKind: 'collapsed' })).toBe(false);
    expect(isUnexploredRuin({ structure: 'ruins', ruinKind: 'archaeological_park' })).toBe(false);
    expect(isUnexploredRuin({ structure: 'none' })).toBe(false);
  });

  it('zoning over unexplored ruins leaves them and gives no relic', () => {
    const world = makeWorld(7101);
    const civ = world.getChosenCiv();
    const single = put(world, 50, 50, 'ruins');
    const dragged = put(world, 53, 50, 'ruins');
    world.applyToolToTiles('zone_res', [{ x: 50, y: 50 }]);
    world.applyToolToTiles('zone_com', [
      { x: 52, y: 50 },
      { x: 53, y: 50 },
      { x: 54, y: 50 },
    ]);
    expectUntouchedRuin(single);
    expectUntouchedRuin(dragged);
    expect(single.zone).toBe('residential');
    expect(dragged.zone).toBe('commercial');
    expect(relicCount(civ)).toBe(0);
  });

  it('your town never grows over them, alone or as part of a bigger lot', () => {
    const world = makeWorld(7102);
    const civ = world.getChosenCiv();
    seedServicedBlock(world);
    const lots: Tile[] = [];
    const ruins: Tile[] = [];
    for (let x = 40; x < 56; x++) {
      for (const y of [40, 42]) {
        const zone = { zone: 'residential' as const, zoneDensity: 3 as const, landValue: 85, ownerCivId: civ.id };
        if (x % 3 === 1) ruins.push(put(world, x, y, 'ruins', { ...zone, excavated: undefined }));
        else lots.push(Object.assign(world.tiles[y][x], zone));
      }
    }
    evaluateCitySystems(world);
    grow(world, civ);
    expect(lots.some((t) => t.structure !== 'none')).toBe(true);
    for (const t of ruins) expectUntouchedRuin(t);
    expect(relicCount(civ)).toBe(0);
  });

  it('your town does not clear an unexplored ruin in the middle of a block', () => {
    const world = makeWorld(7103);
    const civ = world.getChosenCiv();
    seedServicedBlock(world);
    const interior = put(world, 45, 41, 'ruins', { zone: 'residential', zoneDensity: 1 });
    evaluateCitySystems(world);
    grow(world, civ, 80);
    expectUntouchedRuin(interior);
    expect(relicCount(civ)).toBe(0);
  });

  it('builds on the lot once the ruin has been dug', () => {
    const world = makeWorld(7104);
    const civ = world.getChosenCiv();
    seedServicedBlock(world);
    const lot = put(world, 45, 40, 'ruins', { zone: 'residential', zoneDensity: 1 });
    evaluateCitySystems(world);
    expect(world.fundRuinsDig(45, 40).ok).toBe(true);
    grow(world, civ);
    expect(lot.structure).not.toBe('ruins');
    expect(relicCount(civ)).toBe(1);
  });

  it('a neon quarter does not raise a hotel over an unexplored ruin', () => {
    const build = (unexplored: boolean): StructureType => {
      const world = makeWorld(7105);
      const civ = world.getChosenCiv();
      seedServicedBlock(world);
      world.districts = [{ id: 1, civId: civ.id, name: 'Neon', specialization: 'nightlife_quarter', color: '#f0f' }] as never;
      const zoned: Tile[] = [];
      for (const [x, y] of [
        [45, 40],
        [46, 40],
        [45, 41],
        [46, 41],
      ]) {
        zoned.push(put(world, x, y, 'ruins', { zone: 'commercial', districtId: 1, excavated: true, buildProgress: 100 }));
      }
      if (unexplored) zoned[3].excavated = undefined;
      world.totalTicks = 0;
      for (let tick = 0; tick < 40; tick++) {
        world.totalTicks = tick;
        growNightlifeQuarters(world, civ, zoned);
      }
      return zoned[0].structure;
    };
    expect(build(false)).toBe('grand_hotel');
    expect(build(true)).toBe('ruins');
  });

  it('your missionaries take the land and leave the ruin', () => {
    const world = makeWorld(7107);
    const civ = world.getChosenCiv();
    const rival = world.civs.find((c) => c.id !== civ.id)!;
    rival.isAlive = true;
    civ.relations[rival.id] = 'neutral';
    rival.relations[civ.id] = 'neutral';
    const ruin = put(world, 50, 50, 'ruins', { ownerCivId: rival.id });
    world.units = [];
    world.spawnUnit({
      role: 'priest',
      civId: civ.id,
      x: 50.5,
      y: 50.5,
      tx: 50.5,
      ty: 50.5,
      state: 'work',
      homeX: 50,
      homeY: 50,
      carryType: 'lore',
      carryAmount: 0,
      hp: 50,
      maxHp: 50,
      attack: 0,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });
    world.stepRealtime(0.1);
    expect(ruin.ownerCivId).toBe(civ.id);
    expectUntouchedRuin(ruin);
    expect(relicCount(civ)).toBe(0);
  });

  it('a rival still claims the relic', () => {
    const world = makeWorld(7106);
    const rival = world.civs.find((c) => c.id !== world.chosenCivId)!;
    rival.isAlive = true;
    rival.era = 3;
    rival.archaeology = undefined;
    for (let y = 30; y < 80; y++) for (let x = 30; x < 80; x++) world.tiles[y][x].ownerCivId = null;
    put(world, 40, 38, 'town_hall', { ownerCivId: rival.id });
    const ruin = put(world, 41, 38, 'ruins');
    recalculateTerritories(world);
    expect(ruin.ownerCivId).toBe(rival.id);
    expect(ruin.excavated).toBe(true);
    expect(relicCount(rival)).toBe(1);
  });
});

describe('the player is told about ruins', () => {
  const from = { x: 45, y: 40 };

  function worldWithRuin(): { world: WorldState; civ: Civilization } {
    const world = makeWorld(7201);
    put(world, 50, 50, 'ruins');
    return { world, civ: world.getChosenCiv() };
  }

  function rows(world: WorldState, civ: Civilization, cache = createRuinLotCache()) {
    const ruins = cache.explore(world.tiles, civ.id, from, world.totalTicks);
    return buildProblemGroups({
      recommendations: [],
      ruinLots: [],
      ruins,
      infiniteMana: false,
      smartToolFor: () => 'smite_clear',
    });
  }

  const at = (world: WorldState, civ: Civilization) =>
    findExplorableRuins(world.tiles, civ.id, from).filter((r) => r.x === 50 && r.y === 50);

  it('lists a ruin on your land with a button that jumps to it and opens its choices', () => {
    const { world, civ } = worldWithRuin();
    const g = rows(world, civ);
    const row = g.explore?.find((e) => e.focus?.x === 50 && e.focus.y === 50);
    expect(row).toBeDefined();
    expect(row!.title).toContain('(50, 50)');
    expect(row!.cause).toMatch(/buried/);
    expect(g.badgeCount).toBe(0);
    expect(g.isEmpty).toBe(false);
    const html = renderProblemsHtml(g, new Set());
    expect(html).toContain('Unexplored ruins');
    expect(html).toContain('data-advisor-select="1"');
    expect(html).toContain('data-advisor-focus-x="50"');
  });

  it('includes an unclaimed ruin a field team can reach, and no other', () => {
    const { world, civ } = worldWithRuin();
    expect(at(world, civ)[0].onLand).toBe(true);
    world.tiles[50][50].ownerCivId = null;
    expect(at(world, civ)[0].onLand).toBe(false);
    for (let y = 40; y <= 60; y++) for (let x = 40; x <= 60; x++) world.tiles[y][x].ownerCivId = null;
    expect(at(world, civ)).toHaveLength(0);
    world.tiles[50][50].ownerCivId = civ.id + 1;
    expect(at(world, civ)).toHaveLength(0);
  });

  it('drops the row as soon as the ruin is dug or preserved', () => {
    for (const choose of ['dig', 'preserve'] as const) {
      const { world, civ } = worldWithRuin();
      const cache = createRuinLotCache();
      const listed = (): boolean => Boolean(rows(world, civ, cache).explore?.some((e) => e.focus?.x === 50 && e.focus.y === 50));
      expect(listed()).toBe(true);
      const res = choose === 'dig' ? world.fundRuinsDig(50, 50) : world.preserveArchaeologicalPark(50, 50);
      expect(res.ok).toBe(true);
      expect(listed()).toBe(false);
    }
  });

  it('lists only the nearest few and says how many there are', () => {
    const { world, civ } = worldWithRuin();
    for (let x = 60; x < 68; x++) put(world, x, 50, 'ruins');
    const g = rows(world, civ);
    expect(g.explore).toHaveLength(5);
    expect(g.exploreTotal).toBeGreaterThanOrEqual(9);
    expect(renderProblemsHtml(g, new Set())).toContain(`of ${g.exploreTotal}`);
  });

  it('says the relic stays buried when an unexplored ruin is preserved', () => {
    const { world } = worldWithRuin();
    expect(world.preserveArchaeologicalPark(50, 50).message).toMatch(/relic .*buried/i);
    put(world, 52, 52, 'ruins', { excavated: true });
    expect(world.preserveArchaeologicalPark(52, 52).message).not.toMatch(/buried/i);
  });
});

function relic(id: string, theme: ArtifactTheme, wing?: { x: number; y: number }): ArchaeologicalArtifact {
  return {
    id,
    name: `Relic ${id}`,
    theme,
    source: 'ruins',
    discoveredTick: 1,
    slottedAt: wing ? { ...wing, structure: 'museum' } : undefined,
  };
}

function swapWorld(mine: ArchaeologicalArtifact[], theirs: ArchaeologicalArtifact[]) {
  const world = new WorldState('living_pantheon', 7301);
  const civ = world.getChosenCiv();
  const rival = world.civs.find((c) => c.id !== civ.id)!;
  rival.isAlive = true;
  civ.gold = 500;
  const curation = (artifacts: ArchaeologicalArtifact[]) => ({
    artifacts,
    slots: [],
    activeSetCount: 0,
    totalTourismBonus: 0,
    totalLoreBonus: 0,
    totalFaithBonus: 0,
  });
  civ.archaeology = curation(mine);
  rival.archaeology = curation(theirs);
  const standing = (otherCivId: number) => ({
    otherCivId,
    trust: 60,
    tier: 'cordial' as const,
    trend: 0,
    borderSmogSpillover: 0,
    embargoActive: false,
    sisterCityCompact: false,
    driverSummary: 'Cordial',
  });
  civ.diplomacyStandings = { [rival.id]: standing(rival.id) };
  rival.diplomacyStandings = { [civ.id]: standing(civ.id) };
  civ.relations[rival.id] = 'neutral';
  rival.relations[civ.id] = 'neutral';
  return { world, civ, rival };
}

const WING = { x: 20, y: 20 };

describe('a relic swap shows both relics first', () => {
  it('names the relics the swap then moves', () => {
    const { world, civ, rival } = swapWorld(
      [relic('a', 'sunken_maritime'), relic('b', 'arcane_astral')],
      [relic('c', 'ancient_solar')]
    );
    const preview = previewRelicSwap(world, civ.id, rival.id);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const res = world.swapDiplomaticRelic(rival.id, preview.given.id, preview.received.id);
    expect(res.ok).toBe(true);
    expect(res.message).toContain(preview.given.name);
    expect(res.message).toContain(preview.received.name);
    expect(civ.archaeology!.artifacts.map((a) => a.id)).toContain(preview.received.id);
    expect(rival.archaeology!.artifacts.map((a) => a.id)).toContain(preview.given.id);
  });

  it('changes nothing until you confirm', () => {
    const { world, civ, rival } = swapWorld([relic('a', 'sunken_maritime')], [relic('c', 'ancient_solar')]);
    const before = JSON.stringify([civ, rival]);
    expect(previewRelicSwap(world, civ.id, rival.id).ok).toBe(true);
    expect(JSON.stringify([civ, rival])).toBe(before);
  });

  it('never breaks a 2-of-3 museum set on its own', () => {
    // Old behaviour: with nothing else of another theme to give, one of the pair went.
    const onlyPair = swapWorld(
      [relic('s1', 'ancient_solar', WING), relic('s2', 'ancient_solar', WING)],
      [relic('c', 'sunken_maritime')]
    );
    const refused = previewRelicSwap(onlyPair.world, onlyPair.civ.id, onlyPair.rival.id);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.reason).toMatch(/museum set/i);
    expect(onlyPair.world.swapDiplomaticRelic(onlyPair.rival.id).ok).toBe(false);
    expect(onlyPair.civ.archaeology!.artifacts.map((a) => a.id)).toEqual(['s1', 's2']);
    expect(onlyPair.civ.gold).toBe(500);

    // Their sets are safe too: the automatic pick takes their loose relic.
    const theirPair = swapWorld(
      [relic('a', 'sunken_maritime')],
      [relic('t1', 'ancient_solar', WING), relic('t2', 'ancient_solar', WING), relic('loose', 'arcane_astral')]
    );
    const preview = previewRelicSwap(theirPair.world, theirPair.civ.id, theirPair.rival.id);
    expect(preview.ok && preview.received.id).toBe('loose');
  });

  it('lets you choose a relic from a set yourself, and refuses one that is gone', () => {
    const { world, civ, rival } = swapWorld(
      [relic('s1', 'ancient_solar', WING), relic('s2', 'ancient_solar', WING)],
      [relic('c', 'sunken_maritime')]
    );
    expect(previewRelicSwap(world, civ.id, rival.id, 's1', 'c').ok).toBe(true);
    expect(previewRelicSwap(world, civ.id, rival.id, 'nope', 'c').ok).toBe(false);
    expect(world.swapDiplomaticRelic(rival.id, 's1', 'nope').ok).toBe(false);
  });

  it('the chooser shows both relics, warns about a broken set and waits for a choice', () => {
    const mine = [relic('s1', 'ancient_solar', WING), relic('s2', 'ancient_solar', WING)];
    const theirs = [relic('c', 'sunken_maritime')];
    const { world, civ, rival } = swapWorld(mine, theirs);
    const html = relicSwapChooserHtml(world, civ.id, rival.id, { giveId: '', takeId: '' });
    expect(html).toContain('Relic s1');
    expect(html).toContain('Relic c');
    expect(html).toContain('in a museum set');
    expect(html).toMatch(/data-relic-swap-confirm="\d+" disabled/);

    const summary = relicSwapSummary(world, civ.id, rival.id, { giveId: 's1', takeId: 'c' });
    expect(summary.ready).toBe(true);
    expect(summary.text).toContain('Relic s1');
    expect(summary.text).toContain('Relic c');
    expect(summary.text).toMatch(/breaks your museum set/i);
  });
});

describe('blockbuster exhibitions lift tourism and mood', () => {
  function runExhibition(withSet: boolean): { world: WorldState; civ: Civilization } {
    const world = makeWorld(7401);
    const civ = world.getChosenCiv();
    civ.spectacleAfterglows = undefined;
    civ.population = 120;
    const museum = put(world, 50, 50, 'museum', { powered: true, roadConnected: true });
    civ.archaeology = {
      artifacts: withSet ? [relic('s1', 'ancient_solar', { x: 50, y: 50 }), relic('s2', 'ancient_solar', { x: 50, y: 50 })] : [],
      slots: [],
      activeSetCount: 0,
      totalTourismBonus: 0,
      totalLoreBonus: 0,
      totalFaithBonus: 0,
    };
    evaluateCitySystems(world);
    const ev = startCityEvent(world, 'exhibition', museum)!;
    expect(Boolean(ev.isBlockbuster)).toBe(withSet);
    for (let i = 0; i < 400 && ev.phase !== 'done'; i++) {
      world.totalTicks++;
      stepEventsTick(world);
    }
    expect(ev.phase).toBe('done');
    return { world, civ };
  }

  it('leaves a tourism, mood and approval glow behind', () => {
    const { world, civ } = runExhibition(true);
    const glow = civ.spectacleAfterglows?.find((a) => a.kind === 'exhibition');
    expect(glow).toMatchObject({ tourismBoostPct: 15, happinessBonus: 3, mayorApprovalBonus: 3 });
    expect(glow!.remainingTicks).toBeGreaterThan(0);
    const fx = getActiveSpectacleEffects(world, civ);
    expect(fx.tourismBoostPct).toBeGreaterThanOrEqual(15);
    expect(fx.afterglowHappinessBonus).toBeGreaterThanOrEqual(3);
    expect(world.chronicle.some((c) => /lift tourism and mood/i.test(c.text))).toBe(true);
  });

  it('an ordinary exhibition leaves none', () => {
    const { civ } = runExhibition(false);
    expect(civ.spectacleAfterglows?.some((a) => a.kind === 'exhibition')).toBeFalsy();
  });

  it('keeps the glow through save and load', () => {
    const { world, civ } = runExhibition(true);
    const glow = civ.spectacleAfterglows!.find((a) => a.kind === 'exhibition')!;
    const loaded = WorldState.deserialize(world.serialize());
    expect(loaded.getCiv(civ.id)!.spectacleAfterglows).toContainEqual(glow);
    const restored = new WorldState();
    restored.restoreFromSnapshot(world.toSnapshot());
    expect(restored.getCiv(civ.id)!.spectacleAfterglows).toContainEqual(glow);
  });
});
