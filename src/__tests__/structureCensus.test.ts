/**
 * stepUnitsRealtime's naval blockade, supply hub, drawbridge and aura passes read a cached structure census
 * (sim/structureCensus.ts) instead of walking all MAP_SIZE² tiles every frame. These tests check that the cached
 * results follow placements, removals and captures, and match a full-map walk.
 */
import { describe, expect, it } from 'vitest';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  CENSUS_MAX_AGE_S,
  getFreshStructureCensus,
  getRealtimeStructureCensus,
  structureCensusStats,
} from '../sim/structureCensus.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { collectSupplyHubsByCiv, evaluateNavalBlockades } from '../sim/warfare.ts';
import { MAP_SIZE, type Tile, type UnitAgent } from '../types.ts';

const DT = 1 / 60;

function setSt(world: WorldState, x: number, y: number, st: Tile['structure'], civId: number | null): Tile {
  const t = world.tiles[y][x];
  t.ownerCivId = civId;
  t.structure = st;
  t.structureEra = 2;
  t.level = 1;
  t.maxHp = STRUCTURE_DEFS[st].maxHp;
  t.hp = t.maxHp;
  t.buildProgress = 100;
  return t;
}

/** Flat land with one lake x 30..60, y 30..50; no units. */
function lakeWorld(): WorldState {
  const world = new WorldState('living_pantheon', 2026);
  world.infiniteMana = true;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      const lake = x >= 30 && x <= 60 && y >= 30 && y <= 50;
      t.elevation = lake ? 0 : 1;
      t.terrain = lake ? 'water' : 'grass';
      t.ownerCivId = null;
      t.structure = 'none';
      t.buildProgress = 100;
      t.blockaded = false;
      t.drawbridgeOpen = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  world.units = [];
  return world;
}

function spawnShip(world: WorldState, role: UnitAgent['role'], civId: number | null, x: number, y: number): UnitAgent {
  return world.spawnUnit({
    role,
    civId,
    isRaider: civId === null,
    x,
    y,
    tx: x,
    ty: y,
    state: 'idle',
    homeX: Math.floor(x),
    homeY: Math.floor(y),
    carryType: 'none',
    carryAmount: 0,
    hp: 200,
    maxHp: 200,
    attack: 0,
    cooldown: 0,
    era: 2,
    animPhase: 0,
    stateTimer: 99,
  });
}

/**
 * One realtime frame that is guaranteed to run on a cached census: absorbs any pending invalidation (e.g. the
 * markTileDirty a drawbridge toggle makes) with a zero-time lookup first, then checks the step walked nothing.
 */
function stepOnCachedCensus(world: WorldState): void {
  getRealtimeStructureCensus(world, 0);
  const walks = structureCensusStats.walks;
  stepUnitsRealtime(world, DT);
  expect(structureCensusStats.walks).toBe(walks);
}

const hubsOf = (world: WorldState, civId: number) => {
  const census = getRealtimeStructureCensus(world, DT);
  return (collectSupplyHubsByCiv(world, census).get(civId) ?? []).map((c) => `${c.x},${c.y}`).sort();
};

describe('realtime structure census', () => {
  it('is reused between frames and walked again on markTileDirty, a macro tick, a new tiles array or old age', () => {
    const world = lakeWorld();
    expect(getRealtimeStructureCensus(world, DT).fresh).toBe(true);
    expect(getRealtimeStructureCensus(world, DT).fresh).toBe(false);

    world.markTileDirty(5, 5);
    expect(getRealtimeStructureCensus(world, DT).fresh).toBe(true);
    expect(getRealtimeStructureCensus(world, DT).fresh).toBe(false);

    world.totalTicks++;
    expect(getRealtimeStructureCensus(world, DT).fresh).toBe(true);

    world.tiles = world.tiles.map((row) => row.slice());
    expect(getRealtimeStructureCensus(world, DT).fresh).toBe(true);

    let reused = 0;
    while (!getRealtimeStructureCensus(world, DT).fresh) reused++;
    expect(reused * DT).toBeLessThanOrEqual(CENSUS_MAX_AGE_S + 1e-9);
    expect(reused).toBeGreaterThan(5);

    // Steps as coarse as stepRealtime's 0.25 s substep (most tests) walk every time, as the full scans did.
    expect(getRealtimeStructureCensus(world, 0.25).fresh).toBe(true);
    expect(getRealtimeStructureCensus(world, 0.25).fresh).toBe(true);
  });

  it('supply hubs follow placement, removal, capture and construction like a full walk', () => {
    const world = lakeWorld();
    const [civ1, civ2] = world.civs;
    setSt(world, 10, 10, 'town_hall', civ1.id);
    expect(hubsOf(world, civ1.id)).toEqual(['10,10']);

    // Placed through the engine's dirty marking: seen on the next frame.
    setSt(world, 12, 10, 'barracks', civ1.id);
    world.markTileDirty(12, 10);
    expect(hubsOf(world, civ1.id)).toEqual(['10,10', '12,10']);

    // Written straight into the tile (no markTileDirty): seen within CENSUS_MAX_AGE_S of sim time.
    setSt(world, 14, 10, 'warehouse', civ1.id);
    let waited = 0;
    while (!hubsOf(world, civ1.id).includes('14,10') && waited < 5) waited += DT;
    expect(waited).toBeLessThan(CENSUS_MAX_AGE_S);

    // Removal, capture and an unfinished build are seen at once, even from a cached census.
    expect(getRealtimeStructureCensus(world, DT).fresh).toBe(false);
    world.tiles[10][12].structure = 'none';
    world.tiles[10][14].ownerCivId = civ2.id;
    world.tiles[10][10].buildProgress = 40;
    expect(getRealtimeStructureCensus(world, DT).fresh).toBe(false);
    expect(hubsOf(world, civ1.id)).toEqual([]);
    expect(hubsOf(world, civ2.id)).toEqual(['14,10']);
    world.tiles[10][10].buildProgress = 100;
    expect(hubsOf(world, civ1.id)).toEqual(['10,10']);

    const census = getRealtimeStructureCensus(world, DT);
    expect(collectSupplyHubsByCiv(world, census)).toEqual(collectSupplyHubsByCiv(world));
  });

  it('naval blockades still follow ship movement every frame, and a removed dock loses its flag at once', () => {
    const world = lakeWorld();
    const civ1 = world.civs[0];
    const dockA = setSt(world, 29, 35, 'dock', civ1.id);
    const dockB = setSt(world, 29, 45, 'dock', civ1.id);
    world.markTileDirty(29, 35);
    const raider = spawnShip(world, 'warship', null, 31.5, 35.5);

    stepUnitsRealtime(world, DT);
    expect(dockA.blockaded).toBe(true);
    expect(dockB.blockaded).toBe(false);

    // The fleet sails south: blockade moves with it on the next (cached-census) frame.
    raider.x = 31.5;
    raider.y = 45.5;
    stepOnCachedCensus(world);
    expect(dockA.blockaded).toBe(false);
    expect(dockB.blockaded).toBe(true);

    // Demolished without the engine's cleanup: the stale flag is cleared on the next frame, like the full walk did.
    dockB.structure = 'none';
    stepOnCachedCensus(world);
    expect(dockB.blockaded).toBe(false);

    const census = getRealtimeStructureCensus(world, DT);
    expect(evaluateNavalBlockades(world, census)).toEqual(evaluateNavalBlockades(world));
  });

  it('drawbridges open for nearby boats, and a demolished one is closed, from the cached census', () => {
    const world = lakeWorld();
    const civ1 = world.civs[0];
    const bridgeA = setSt(world, 40, 32, 'drawbridge', civ1.id);
    const bridgeB = setSt(world, 50, 32, 'drawbridge', civ1.id);
    world.markTileDirty(40, 32);
    const boat = spawnShip(world, 'boat', civ1.id, 40.5, 33.5);

    stepUnitsRealtime(world, DT);
    expect(bridgeA.drawbridgeOpen).toBe(true);
    expect(bridgeB.drawbridgeOpen).toBe(false);

    boat.x = 50.5;
    boat.y = 33.5;
    stepOnCachedCensus(world);
    expect(bridgeA.drawbridgeOpen).toBe(false);
    expect(bridgeB.drawbridgeOpen).toBe(true);

    bridgeB.structure = 'none';
    stepOnCachedCensus(world);
    expect(bridgeB.drawbridgeOpen).toBe(false);

    // A drawbridge added between walks starts working within CENSUS_MAX_AGE_S.
    const bridgeC = setSt(world, 55, 40, 'drawbridge', civ1.id);
    boat.x = 55.5;
    boat.y = 41.5;
    let waited = 0;
    while (!bridgeC.drawbridgeOpen && waited < 5) {
      stepUnitsRealtime(world, DT);
      waited += DT;
    }
    expect(waited).toBeLessThanOrEqual(CENSUS_MAX_AGE_S);
  });

  it('ten seconds of 60 fps frames walks the map at most once per CENSUS_MAX_AGE_S', () => {
    const world = lakeWorld();
    setSt(world, 10, 10, 'town_hall', world.civs[0].id);
    const before = structureCensusStats.walks;
    const frames = 600;
    for (let i = 0; i < frames; i++) stepUnitsRealtime(world, DT);
    const walks = structureCensusStats.walks - before;
    expect(walks).toBeGreaterThan(0);
    expect(walks).toBeLessThanOrEqual(Math.ceil((frames * DT) / CENSUS_MAX_AGE_S) + 2);
  });
  it('a world tick leaves a census the next realtime frame reuses instead of walking the map again', () => {
    const world = new WorldState('living_pantheon', 2026);
    world.stepWorldTick();
    const walks = structureCensusStats.walks;
    const census = getRealtimeStructureCensus(world, DT);
    expect(census.fresh).toBe(false);
    expect(structureCensusStats.walks).toBe(walks);
    // A fresh census walks even while the cached one is still valid; only with `cache` does it replace it.
    const cached = getRealtimeStructureCensus(world, 0);
    expect(getFreshStructureCensus(world).fresh).toBe(true);
    expect(structureCensusStats.walks).toBe(walks + 1);
    expect(getRealtimeStructureCensus(world, 0)).toBe(cached);
    getFreshStructureCensus(world, true);
    expect(getRealtimeStructureCensus(world, 0)).not.toBe(cached);
    expect(structureCensusStats.walks).toBe(walks + 2);
  });

  it('the blockade pass on a fresh census matches the full-map pass, stale flags included', () => {
    const build = () => {
      const world = lakeWorld();
      const [a, b] = world.civs;
      setSt(world, 30, 40, 'dock', a.id);
      setSt(world, 60, 35, 'cargo_seaport', a.id);
      setSt(world, 45, 51, 'ferry_terminal', b.id);
      setSt(world, 45, 29, 'sea_fort', b.id);
      world.setDiplomacy(a.id, b.id, 'war');
      spawnShip(world, 'warship', b.id, 32, 40);
      spawnShip(world, 'warship', b.id, 58, 36);
      // Leftover flags on tiles that are no longer ports.
      world.tiles[10][10].blockaded = true;
      world.tiles[40][45].blockaded = true;
      return world;
    };
    const flags = (world: WorldState) =>
      world.tiles.flatMap((row) => row.filter((t) => t.blockaded).map((t) => `${t.x},${t.y}`));
    const full = build();
    const viaCensus = build();
    const fullReport = evaluateNavalBlockades(full);
    const censusReport = evaluateNavalBlockades(viaCensus, getFreshStructureCensus(viaCensus));
    expect(JSON.stringify(censusReport, (_k, v) => (v instanceof Map || v instanceof Set ? [...v] : v))).toBe(
      JSON.stringify(fullReport, (_k, v) => (v instanceof Map || v instanceof Set ? [...v] : v))
    );
    expect(flags(viaCensus)).toEqual(flags(full));
    expect(flags(full)).not.toContain('10,10');
  });

  it('lists every airport, market building and holy site row-major, exactly as a scan of the whole map would', () => {
    const world = lakeWorld();
    const kinds: Tile['structure'][] = [
      'regional_airport', 'international_airport', 'market', 'bank', 'emporium',
      'shrine', 'amphitheater', 'mage_tower', 'wonder',
      'town_hall', 'barracks', 'dock', 'house', 'road',
    ];
    const civId = world.civs[0].id;
    // A deterministic scatter over the whole map, including its first and last tiles.
    for (let i = 0; i < 400; i++) setSt(world, (i * 37 + 11) % MAP_SIZE, (i * 91 + 5) % MAP_SIZE, kinds[i % kinds.length], civId);
    setSt(world, 0, 0, 'shrine', civId);
    setSt(world, MAP_SIZE - 1, MAP_SIZE - 1, 'market', civId);

    const scan = (names: readonly string[]) =>
      world.tiles.flatMap((row) => row.filter((t) => names.includes(t.structure))).map((t) => `${t.x},${t.y}`);
    const keys = (tiles: Tile[]) => tiles.map((t) => `${t.x},${t.y}`);
    const census = getFreshStructureCensus(world);

    const trade = scan(['regional_airport', 'international_airport', 'market', 'bank', 'emporium']);
    const holy = scan(['shrine', 'amphitheater', 'mage_tower', 'wonder']);
    expect(trade.length).toBeGreaterThan(50);
    expect(holy.length).toBeGreaterThan(50);
    expect(keys(census.tradeSites)).toEqual(trade);
    expect(keys(census.holySites)).toEqual(holy);
    // The lists the realtime passes use are unchanged by sharing the walk.
    expect(keys(census.candidates)).toEqual(
      scan([
        'town_hall', 'barracks', 'citadel', 'sea_fort', 'forge', 'warehouse', 'granary', 'hospital', 'train_station',
        'airdock', 'ferry_terminal', 'dock', 'cargo_seaport', 'drawbridge',
      ])
    );
  });

  it('victory progress counts the chosen civ\'s finished holy sites the same from a census as from its own walk', () => {
    const world = lakeWorld();
    const chosen = world.getChosenCiv();
    const other = world.civs.find((c) => c.id !== chosen.id)!;
    const counted: [number, number][] = [[10, 10], [12, 10], [14, 10], [16, 10]];
    setSt(world, 10, 10, 'shrine', chosen.id);
    setSt(world, 12, 10, 'amphitheater', chosen.id);
    setSt(world, 14, 10, 'mage_tower', chosen.id);
    setSt(world, 16, 10, 'wonder', chosen.id);
    // Not counted: another civ's site and one still under construction.
    setSt(world, 18, 10, 'shrine', other.id);
    setSt(world, 20, 10, 'shrine', chosen.id).buildProgress = 50;

    const culture = (progress: ReturnType<WorldState['evaluateVictories']>) =>
      progress.find((p) => p.type === 'faith_culture')!.current;
    const ownWalk = world.evaluateVictories(false);
    const viaCensus = world.evaluateVictories(false, getFreshStructureCensus(world));
    expect(viaCensus).toEqual(ownWalk);

    for (const [x, y] of counted) world.tiles[y][x].structure = 'none';
    const withoutSites = world.evaluateVictories(false, getFreshStructureCensus(world));
    expect(culture(ownWalk) - culture(withoutSites)).toBe(counted.length * 45);
    expect(world.evaluateVictories(false)).toEqual(withoutSites);
  });

  it('trade routes follow town halls, docks, airports and markets: finished buildings only, halls in map order', () => {
    const world = lakeWorld();
    const [a, b] = world.civs;
    world.setDiplomacy(a.id, b.id, 'trade');
    expect(a.relations[b.id]).toBe('trade');
    setSt(world, 40, 10, 'town_hall', a.id);
    setSt(world, 10, 10, 'town_hall', a.id);
    setSt(world, 5, 20, 'town_hall', a.id);
    setSt(world, 70, 70, 'town_hall', b.id);
    a.capital = { x: 10, y: 10 };
    b.capital = { x: 70, y: 70 };
    const rebuild = () => {
      world.rebuildTradeRoutes();
      return world.tradeRoutes;
    };
    const ext = () => rebuild().find((r) => r.id === `ext-${a.id}-${b.id}`);

    // Capital first, then the other halls row-major; no trade building anywhere yet.
    let routes = rebuild();
    expect(a.cities.map((c) => `${c.x},${c.y}`)).toEqual(['10,10', '40,10', '5,20']);
    expect(routes.filter((r) => r.id.startsWith(`dom-${a.id}-`)).map((r) => `${r.id} ${r.mode} -> ${r.toCity.x},${r.toCity.y}`)).toEqual([
      `dom-${a.id}-1 land -> 40,10`,
      `dom-${a.id}-2 land -> 5,20`,
    ]);
    expect(ext()).toBeUndefined();

    // A market still being built does not open trade; the finished one does.
    const market = setSt(world, 80, 80, 'market', b.id);
    market.buildProgress = 60;
    expect(ext()).toBeUndefined();
    market.buildProgress = 100;
    expect(ext()?.mode).toBe('land');

    setSt(world, 100, 100, 'dock', a.id);
    expect(ext()?.mode).toBe('land');
    setSt(world, 101, 100, 'dock', b.id);
    expect(ext()?.mode).toBe('sea');

    setSt(world, 110, 110, 'airdock', a.id);
    expect(ext()?.mode).toBe('sea');
    setSt(world, 111, 110, 'airdock', b.id);
    const air = ext()!;
    expect(air.mode).toBe('air');
    // An international airport on either side lifts the air route's income.
    setSt(world, 120, 120, 'international_airport', a.id);
    expect(ext()!.goldPerTick).toBeGreaterThan(air.goldPerTick);
    // A domestic air route needs an air dock or airport of the civ's own.
    expect(rebuild().find((r) => r.id === `dom-${a.id}-1`)?.mode).toBe('air');
    expect(rebuild().find((r) => r.id === `dom-${b.id}-1`)).toBeUndefined();
  });
});
