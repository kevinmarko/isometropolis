import { describe, expect, it } from 'vitest';
import {
  centerCameraOnTile,
  rotateCameraBy,
  screenToTile,
  screenToTileElevated,
  tileToScreen,
  tileToScreenElevated,
} from '../render/isoMath.ts';
import { computeRouteQueryLinks } from '../render/routeQuery.ts';
import {
  cleanupRedundantRoadBlobs,
  connectSiteToRoadNetwork,
  evaluateCitySystems,
  getRushHourPhase,
  isRailTile,
  wouldCreateRoad2x2,
} from '../sim/citySystems.ts';
import {
  checkAndAdvanceEra,
  computeCityAttractiveness,
  computeDetailedRciDemand,
  computeEconomyBreakdown,
  computeRciDemand,
  diagnoseTileUpgrade,
} from '../sim/civAi.ts';
import {
  ROAD_STYLE_DEFS,
  ROAD_STYLE_ORDER,
  STRUCTURE_DEFS,
  getEffectiveRoadStyle,
  getLandmarkUnlockStatus,
  getMultiTileSize,
  getRotatedMultiTileDims,
  getStructureDensityTier,
  getStructureZoneCategory,
  hasWaterConduit,
  isMultiTile,
  isMultiTileFrontCorner,
  isWaterPipeEra,
} from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { isUnitGarrisoned } from '../sim/units.ts';
import { CameraRotation, CameraState, Coord, MAP_SIZE, RoadStyle, StructureType, TILE_H, TILE_W } from '../types.ts';

function findEmptyLandNear(state: WorldState, origin: Coord, civId: number): Coord | null {
  for (let r = 2; r <= 8; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = origin.x + dx;
        const y = origin.y + dy;
        if (x < 1 || y < 1 || x >= MAP_SIZE - 1 || y >= MAP_SIZE - 1) continue;
        const t = state.tiles[y][x];
        if (
          t.elevation >= 1 &&
          t.elevation <= 2 &&
          t.structure === 'none' &&
          t.terrain !== 'lava' &&
          (t.ownerCivId === null || t.ownerCivId === civId)
        ) {
          return { x, y };
        }
      }
    }
  }
  return null;
}

describe('IsoPantheon Living God Game & Civ Simulation', () => {
  it('initializes a 192x192 Living Pantheon world with 3 rival civilizations and living agents', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    expect(world.tiles.length).toBe(MAP_SIZE);
    expect(world.tiles[0].length).toBe(MAP_SIZE);
    expect(world.civs.length).toBe(3);
    expect(world.civs.every((c) => c.isAlive && c.capital !== null)).toBe(true);

    const villagers = world.units.filter((u) => u.role === 'villager');
    const priests = world.units.filter((u) => u.role === 'priest');
    const boats = world.units.filter((u) => u.role === 'boat');
    const wildlife = world.units.filter((u) => u.role === 'wildlife');

    expect(villagers.length).toBeGreaterThanOrEqual(9);
    expect(priests.length).toBeGreaterThanOrEqual(3);
    expect(boats.length).toBeGreaterThanOrEqual(3);
    expect(wildlife.length).toBeGreaterThan(0);

    const claimedTiles = world.tiles.flat().filter((t) => t.ownerCivId !== null);
    expect(claimedTiles.length).toBeGreaterThan(60);
  });

  it('supports 2.5D terraforming brushes and respects Infinite Mana mode', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const target = { x: 26, y: 26 };
    world.tiles[target.y][target.x].elevation = 0;
    world.tiles[target.y][target.x].terrain = 'water';

    const startFaith = world.faith;
    const raise1 = world.applyToolToTiles('raise_land', [target]);
    expect(raise1.appliedCount).toBe(1);
    expect(world.tiles[target.y][target.x].elevation).toBe(1);
    expect(world.tiles[target.y][target.x].terrain).toBe('sand');
    expect(world.faith).toBe(startFaith - 8);

    world.applyToolToTiles('raise_land', [target]);
    expect(world.tiles[target.y][target.x].elevation).toBe(2);
    expect(world.tiles[target.y][target.x].terrain).toBe('hill');

    world.infiniteMana = true;
    const faithBeforeFree = world.faith;
    world.applyToolToTiles('lower_land', [target]);
    world.applyToolToTiles('lower_land', [target]);
    expect(world.tiles[target.y][target.x].elevation).toBe(0);
    expect(world.tiles[target.y][target.x].terrain).toBe('water');
    expect(world.faith).toBe(faithBeforeFree);

    // Raise back to dry land and plant forest + bless fertility
    world.applyToolToTiles('raise_land', [target]);
    world.applyToolToTiles('plant_forest', [target]);
    expect(world.tiles[target.y][target.x].terrain).toBe('forest');
    world.applyToolToTiles('bless_fertility', [target]);
    expect(world.tiles[target.y][target.x].fertility).toBe(96);
    expect(world.tiles[target.y][target.x].blessedTimer).toBeGreaterThan(0);
  });

  it('erupts volcanoes with lava and cools lava into basalt when cast with Rain Cloud', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const epicenter = { x: 24, y: 24 };

    const erupt = world.applyToolToTiles('volcano', [epicenter]);
    expect(erupt.appliedCount).toBe(1);
    expect(world.tiles[epicenter.y][epicenter.x].elevation).toBe(4);
    expect(world.tiles[epicenter.y][epicenter.x].terrain).toBe('lava');

    world.stepWorldTick();
    world.stepWorldTick();

    const rain = world.applyToolToTiles('rain_cloud', [epicenter]);
    expect(rain.appliedCount).toBe(1);
    expect(world.weather.some((w) => w.type === 'rain')).toBe(true);
    expect(world.tiles[epicenter.y][epicenter.x].terrain).not.toBe('lava');
    expect(world.tiles[epicenter.y][epicenter.x].onFire).toBe(0);
  });

  it('lets the player switch Chosen Civ, place city blueprints & rally banner, and have builders construct them', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    expect(world.setChosenCiv(2)).toBe(true); // Azurea
    const azurea = world.getChosenCiv();
    azurea.wood = 200;
    azurea.stone = 200;
    azurea.gold = 200;

    const spot1 = findEmptyLandNear(world, azurea.capital!, azurea.id)!;
    expect(spot1).not.toBeNull();

    const houseRes = world.applyToolToTiles('civ_house', [spot1]);
    expect(houseRes.appliedCount).toBe(1);
    expect(world.tiles[spot1.y][spot1.x].structure).toBe('house');
    expect(world.tiles[spot1.y][spot1.x].buildProgress).toBeLessThan(100);

    const rallySpot = findEmptyLandNear(world, azurea.capital!, azurea.id)!;
    const rallyRes = world.applyToolToTiles('rally_banner', [rallySpot]);
    expect(rallyRes.appliedCount).toBe(1);
    expect(azurea.rallyPoint).toEqual(rallySpot);

    // Step real-time simulation so Azurea builders walk over and hammer the blueprint to 100%
    for (let i = 0; i < 60; i++) {
      world.stepRealtime(0.25);
    }
    expect(world.tiles[spot1.y][spot1.x].buildProgress).toBe(100);

    const roadSpot = findEmptyLandNear(world, azurea.capital!, azurea.id)!;
    const roadRes = world.applyToolToTiles('civ_road', [roadSpot]);
    expect(roadRes.appliedCount).toBe(1);
    expect(world.tiles[roadSpot.y][roadSpot.x].structure).toBe('road');
  });

  it('advances a civilization through Ages I -> II -> III -> IV and unlocks Grand Wonders', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const solaris = world.getCiv(1)!;
    solaris.wood = 300;
    solaris.stone = 300;
    solaris.gold = 300;
    expect(solaris.era).toBe(1);

    // Era 1 blocks Wonder without Inf. Mana
    const wonderSpot = findEmptyLandNear(world, solaris.capital!, solaris.id)!;
    const blocked = world.applyToolToTiles('civ_wonder', [wonderSpot]);
    expect(blocked.appliedCount).toBe(0);

    expect(world.grantEpiphany(1)).toBe(true);
    expect(solaris.era).toBe(2);
    expect(world.tiles[solaris.capital!.y][solaris.capital!.x].structureEra).toBe(2);

    // Now Wonder is unlocked in Age II!
    const wonderOk = world.applyToolToTiles('civ_wonder', [wonderSpot]);
    expect(wonderOk.appliedCount).toBe(1);
    expect(world.tiles[wonderSpot.y][wonderSpot.x].structure).toBe('wonder');

    expect(world.grantEpiphany(1)).toBe(true);
    expect(solaris.era).toBe(3);
    // Age III is the last age
    expect(world.grantEpiphany(1)).toBe(false);
    expect(solaris.era).toBe(3);
    const solarisBoats = world.units.filter((u) => u.civId === 1 && u.role === 'boat');
    expect(solarisBoats.every((b) => b.era === 3)).toBe(true);
  });

  it('summons Divine Avatar, redirects for free, heals allies, and defeats Elder Fire Drake', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const solaris = world.getChosenCiv();
    const cap = solaris.capital!;

    const faithBefore = world.faith;
    const summonRes = world.applyToolToTiles('summon_avatar', [cap]);
    expect(summonRes.appliedCount).toBe(1);
    expect(world.faith).toBe(faithBefore - 45);

    const avatar = world.units.find((u) => u.civId === solaris.id && u.role === 'avatar');
    expect(avatar).toBeDefined();

    // Redirecting existing Avatar costs 0 Faith and does not duplicate
    const faithAfterSummon = world.faith;
    const redirectSpot = { x: cap.x + 2, y: cap.y };
    const redirectRes = world.applyToolToTiles('summon_avatar', [redirectSpot]);
    expect(redirectRes.appliedCount).toBe(1);
    expect(world.faith).toBe(faithAfterSummon);
    expect(world.units.filter((u) => u.role === 'avatar').length).toBe(1);

    // Injure a nearby villager and verify Avatar healing aura restores health
    const villager = world.units.find((u) => u.civId === solaris.id && u.role === 'villager')!;
    villager.x = avatar!.x + 0.5;
    villager.y = avatar!.y + 0.5;
    villager.hp = 20;
    world.stepRealtime(1.0);
    expect(villager.hp).toBeGreaterThan(20);

    // Spawn Elder Fire Drake next to Avatar + strike with Chain Lightning + let combat defeat it
    world.infiniteMana = true;
    world.applyToolToTiles('spawn_dragon', [cap]);
    expect(world.units.some((u) => u.role === 'dragon')).toBe(true);

    world.applyToolToTiles('lightning_bolt', [cap]);
    world.applyToolToTiles('lightning_bolt', [cap]);
    for (let i = 0; i < 40; i++) {
      world.stepRealtime(0.25);
    }
    expect(world.units.some((u) => u.role === 'dragon')).toBe(false);
    expect(solaris.gold).toBeGreaterThanOrEqual(160);
  });

  it('tracks rival diplomacy, oracle alerts, and Stone Behemoth boss behavior', () => {
    const world = new WorldState('twin_continents', 42);
    world.setDiplomacy(1, 3, 'war');
    expect(world.getCiv(1)!.relations[3]).toBe('war');
    expect(world.getCiv(3)!.relations[1]).toBe('war');

    world.infiniteMana = true;
    world.applyToolToTiles('spawn_behemoth', [{ x: 20, y: 20 }]);
    const oracles = world.getOracles();
    const marshal = oracles.find((o) => o.id === 'marshal')!;
    expect(marshal.status).toBe('urgent');
    expect(marshal.focusTile).toBeDefined();
  });

  it('round-trips full world snapshot via serialize and deserialize', () => {
    const original = cachedWorldFromKey('sim:living_pantheon:777', () => new WorldState('living_pantheon', 777));
    original.worldName = 'Olympus Prime';
    original.setChosenCiv(3);
    original.infiniteMana = true;
    original.applyToolToTiles('raise_land', [{ x: 20, y: 20 }]);
    original.stepWorldTick();

    const json = original.serialize();
    const restored = WorldState.deserialize(json);

    expect(restored.worldName).toBe('Olympus Prime');
    expect(restored.chosenCivId).toBe(3);
    expect(restored.infiniteMana).toBe(true);
    expect(restored.tiles[20][20].elevation).toBe(original.tiles[20][20].elevation);
    expect(restored.units.length).toBe(original.units.length);
  });

  it('accurately picks elevated 2.5D tiles with screenToTileElevated', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const cam: CameraState = { x: 0, y: 0, zoom: 1.0 };
    world.tiles[25][25].elevation = 4;
    centerCameraOnTile(cam, 25, 25);

    const screenPt = tileToScreenElevated(25, 25, 4, cam, 1000, 700);
    const picked = screenToTileElevated(screenPt.x, screenPt.y + 16, world.tiles, cam, 1000, 700);
    expect(picked).toEqual({ tx: 25, ty: 25 });
  });

  it('populates Living Pantheon starter cities with new buildings and specialist/military units', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const allTiles = world.tiles.flat();

    expect(allTiles.some((t) => t.structure === 'academy')).toBe(true);
    expect(allTiles.some((t) => t.structure === 'forge')).toBe(true);
    expect(allTiles.some((t) => t.structure === 'amphitheater')).toBe(true);
    expect(allTiles.some((t) => t.structure === 'mage_tower')).toBe(true);
    expect(allTiles.some((t) => t.structure === 'wall')).toBe(true);

    expect(world.units.some((u) => u.role === 'scholar')).toBe(true);
    expect(world.units.some((u) => u.role === 'archer')).toBe(true);
    expect(world.units.some((u) => u.role === 'cavalry')).toBe(true);
    expect(world.units.some((u) => u.role === 'mage')).toBe(true);
    expect(world.units.some((u) => u.role === 'warship')).toBe(true);
  });

  it('supports new building decrees, Amphitheater blessing aura, Forge attack bonus, and hostile wall blocking', () => {
    const world = new WorldState('archipelago_realms', 123);
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    const cap = solaris.capital!;

    // Drag an L-shaped Fortified Wall around (24, 24) -> (26, 24)
    for (let y = 23; y <= 25; y++) {
      for (let x = 23; x <= 27; x++) {
        world.tiles[y][x].elevation = 1;
        world.tiles[y][x].terrain = 'grass';
        world.tiles[y][x].structure = 'none';
        world.tiles[y][x].ownerCivId = null;
      }
    }
    const wallCoords = world.computeDragTiles('civ_wall', { x: 24, y: 24 }, { x: 26, y: 24 });
    const wallRes = world.applyToolToTiles('civ_wall', wallCoords);
    expect(wallRes.appliedCount).toBe(3);
    expect(world.tiles[24][25].structure).toBe('wall');
    expect(world.tiles[24][25].buildProgress).toBe(100);

    // Place Academy, Forge, Amphitheater, and Arcane Sanctum on dry tiles near capital
    const spots: Coord[] = [];
    for (let dy = -6; dy <= 6 && spots.length < 4; dy++) {
      for (let dx = -6; dx <= 6 && spots.length < 4; dx++) {
        const tx = cap.x + dx;
        const ty = cap.y + dy;
        const t = world.tiles[ty]?.[tx];
        if (
          t &&
          t.elevation >= 1 &&
          t.elevation <= 2 &&
          t.structure === 'none' &&
          t.terrain !== 'lava' &&
          (t.ownerCivId === null || t.ownerCivId === solaris.id)
        ) {
          spots.push({ x: tx, y: ty });
        }
      }
    }
    expect(spots.length).toBe(4);
    expect(world.applyToolToTiles('civ_academy', [spots[0]]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_forge', [spots[1]]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_culture', [spots[2]]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_arcane', [spots[3]]).appliedCount).toBe(1);

    // Tier-scaled builder progress: 3 medium buildings + 1 large Arcane Sanctum complete within ~30s realtime
    for (let i = 0; i < 120; i++) world.stepRealtime(0.25);
    expect(world.tiles[spots[0].y][spots[0].x].structure).toBe('academy');
    expect(world.tiles[spots[0].y][spots[0].x].buildProgress).toBe(100);
    expect(world.tiles[spots[1].y][spots[1].x].buildProgress).toBe(100);
    expect(world.tiles[spots[2].y][spots[2].x].buildProgress).toBe(100);
    expect(world.tiles[spots[3].y][spots[3].x].buildProgress).toBe(100);

    // Amphitheater radiates blessing timer to nearby owned tiles on macro tick
    world.tiles[spots[2].y][spots[2].x].blessedTimer = 0;
    world.stepWorldTick();
    expect(world.tiles[spots[2].y][spots[2].x].blessedTimer).toBeGreaterThan(0);

    // Verify Forge +25% attack bonus for Solaris soldier vs Stone Behemoth (HP 720, base soldier atk 16)
    // Use isolated arena at (8, 8) away from capital watchtowers & arcane sanctums
    world.units = [];
    for (let ay = 6; ay <= 11; ay++) {
      for (let ax = 6; ax <= 11; ax++) {
        world.tiles[ay][ax].elevation = 1;
        world.tiles[ay][ax].terrain = 'grass';
        world.tiles[ay][ax].structure = 'none';
      }
    }
    const targetBoss = world.spawnUnit({
      role: 'behemoth',
      civId: null,
      x: 8.5,
      y: 8.5,
      tx: 8.5,
      ty: 8.5,
      state: 'combat',
      homeX: 8,
      homeY: 8,
      carryType: 'none',
      carryAmount: 0,
      hp: 720,
      maxHp: 720,
      attack: 0,
      cooldown: 10,
      era: 3,
      animPhase: 0,
      stateTimer: 10,
    });
    world.spawnUnit({
      role: 'soldier',
      civId: solaris.id,
      x: 8.2,
      y: 8.5,
      tx: 8.2,
      ty: 8.5,
      state: 'combat',
      homeX: cap.x,
      homeY: cap.y,
      carryType: 'none',
      carryAmount: 0,
      hp: 115,
      maxHp: 115,
      attack: 16,
      cooldown: 0,
      era: 1,
      animPhase: 0,
      stateTimer: 1,
    });
    world.stepRealtime(0.1);
    // 16 * 1.25 = 20 damage dealt cleanly
    expect(targetBoss.hp).toBe(700);
    targetBoss.hp = 0;
    world.stepRealtime(0.05);

    // Verify completed Wall blocks hostile Behemoth from stepping onto (25, 24)
    const wallBlocker = world.spawnUnit({
      role: 'behemoth',
      civId: null,
      x: 25.5,
      y: 23.7,
      tx: 25.5,
      ty: 24.5,
      state: 'combat',
      homeX: 25,
      homeY: 23,
      carryType: 'none',
      carryAmount: 0,
      hp: 720,
      maxHp: 720,
      attack: 10,
      cooldown: 5,
      era: 3,
      animPhase: 0,
      stateTimer: 5,
    });
    world.stepRealtime(0.5);
    expect(Math.floor(wallBlocker.y)).not.toBe(24);
  });

  it('supports contextual civ_muster, ranged projectile combat, Scholar Lore, and Mage healing', () => {
    const world = new WorldState('archipelago_realms', 99);
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();

    // Clear test arena around (30, 30)
    for (let y = 26; y <= 35; y++) {
      for (let x = 26; x <= 35; x++) {
        world.tiles[y][x].elevation = 1;
        world.tiles[y][x].terrain = 'grass';
        world.tiles[y][x].structure = 'none';
        world.tiles[y][x].ownerCivId = solaris.id;
      }
    }
    // Water tile for Warship muster
    world.tiles[32][34].elevation = 0;
    world.tiles[32][34].terrain = 'water';
    world.tiles[32][34].ownerCivId = null;

    expect(world.applyToolToTiles('civ_muster', [{ x: 34, y: 32 }]).appliedCount).toBe(1);
    expect(world.units.some((u) => u.civId === solaris.id && u.role === 'warship')).toBe(true);

    // Land muster (Archer + Cavalry)
    expect(world.applyToolToTiles('civ_muster', [{ x: 28, y: 28 }]).appliedCount).toBe(2);
    expect(world.units.some((u) => u.civId === solaris.id && u.role === 'archer')).toBe(true);
    expect(world.units.some((u) => u.civId === solaris.id && u.role === 'cavalry')).toBe(true);

    // Forge -> Siege muster
    world.tiles[30][28].structure = 'forge';
    world.tiles[30][28].buildProgress = 100;
    expect(world.applyToolToTiles('civ_muster', [{ x: 28, y: 29 }]).appliedCount).toBe(1);
    expect(world.units.some((u) => u.civId === solaris.id && u.role === 'siege')).toBe(true);

    // Mage Tower -> Mage muster
    world.tiles[30][28].structure = 'none';
    world.tiles[30][32].structure = 'mage_tower';
    world.tiles[30][32].buildProgress = 100;
    expect(world.applyToolToTiles('civ_muster', [{ x: 32, y: 29 }]).appliedCount).toBe(1);
    expect(world.units.some((u) => u.civId === solaris.id && u.role === 'mage')).toBe(true);

    // Academy -> Scholar + Archer muster
    world.tiles[30][32].structure = 'none';
    world.tiles[27][31].structure = 'academy';
    world.tiles[27][31].buildProgress = 100;
    expect(world.applyToolToTiles('civ_muster', [{ x: 31, y: 28 }]).appliedCount).toBe(2);
    expect(world.units.some((u) => u.civId === solaris.id && u.role === 'scholar')).toBe(true);

    // Scholar generates Knowledge
    const loreBefore = solaris.knowledge;
    for (let i = 0; i < 30; i++) world.stepRealtime(0.25);
    expect(solaris.knowledge).toBeGreaterThan(loreBefore);

    // Mage heals wounded ally nearby
    const mage = world.units.find((u) => u.civId === solaris.id && u.role === 'mage')!;
    const injuredArcher = world.units.find((u) => u.civId === solaris.id && u.role === 'archer')!;
    injuredArcher.x = mage.x + 0.5;
    injuredArcher.y = mage.y + 0.5;
    injuredArcher.hp = 30;
    world.stepRealtime(1.0);
    expect(injuredArcher.hp).toBeGreaterThan(30);

    // Archer fires projectile at nearby Dragon boss
    world.applyToolToTiles('spawn_dragon', [{ x: Math.floor(injuredArcher.x) + 2, y: Math.floor(injuredArcher.y) }]);
    world.stepRealtime(0.1);
    expect(world.effects.some((fx) => fx.type === 'projectile')).toBe(true);
  });

  it('summons Abyssal Sea Kraken boss, triggers Warmaster Oracle alert, and awards bounty when slain', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    const startGold = solaris.gold;
    const startLore = solaris.knowledge;
    const startFaith = world.faith;
    world.faith = 200;

    // Spawn Kraken near Solaris bay
    const baySpot = { x: Math.min(MAP_SIZE - 2, solaris.capital!.x + 5), y: solaris.capital!.y };
    const res = world.applyToolToTiles('spawn_kraken', [baySpot]);
    expect(res.appliedCount).toBe(1);
    const kraken = world.units.find((u) => u.role === 'kraken')!;
    expect(kraken).toBeDefined();

    // Oracle alert check
    const marshal = world.getOracles().find((o) => o.id === 'marshal')!;
    expect(marshal.status).toBe('urgent');
    expect(marshal.summary).toContain('Abyssal Sea Kraken');

    // Focus ranged firepower & Chain Lightning near Kraken to slay it
    world.applyToolToTiles('lightning_bolt', [{ x: Math.floor(kraken.x), y: Math.floor(kraken.y) }]);
    world.applyToolToTiles('lightning_bolt', [{ x: Math.floor(kraken.x), y: Math.floor(kraken.y) }]);
    world.applyToolToTiles('lightning_bolt', [{ x: Math.floor(kraken.x), y: Math.floor(kraken.y) }]);
    world.applyToolToTiles('lightning_bolt', [{ x: Math.floor(kraken.x), y: Math.floor(kraken.y) }]);
    for (let i = 0; i < 20; i++) world.stepRealtime(0.25);

    expect(world.units.some((u) => u.role === 'kraken')).toBe(false);
    expect(solaris.gold).toBeGreaterThanOrEqual(startGold + 140);
    expect(solaris.knowledge).toBeGreaterThanOrEqual(startLore + 100);
    expect(world.faith).toBeGreaterThanOrEqual(200 + 65);
    expect(startFaith).toBeGreaterThan(0);
  });

  it('evolves house density Lv.1 -> Lv.2 -> Lv.3 with road/aqueduct/granary/hospital and cures plague', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    const cap = solaris.capital!;

    // Use starter house beside avenue (cap.x + 1, cap.y - 1) and add adjacent aqueduct if dry + completed hospital & granary
    const hTile = world.tiles[cap.y - 1][cap.x + 1];
    expect(hTile.structure).toBe('house');
    expect(hTile.level).toBe(1);
    hTile.moisture = 20;

    // Ensure nearby hospital (at cap.x + 2, cap.y - 2) and granary (at cap.x - 1, cap.y + 2) and market are completed
    const hosp = world.tiles[cap.y - 2][cap.x + 2];
    const gran = world.tiles[cap.y + 2][cap.x - 1];
    expect(hosp.structure).toBe('hospital');
    expect(gran.structure).toBe('granary');
    // Decree an aqueduct right next to house at (cap.x + 1, cap.y - 2) -> Wait (cap.x + 1, cap.y - 2) is forge! Check free spot or direct tile
    const aqSpot = findEmptyLandNear(world, cap, solaris.id)!;
    const testHouseSpot = { x: hTile.x, y: hTile.y };
    // Place completed aqueduct right beside starter house if empty, else make (cap.x + 2, cap.y) road -> put aqueduct near house (within r=3.2)
    world.tiles[aqSpot.y][aqSpot.x].structure = 'none';
    const aqPlace = world.tiles[cap.y - 3]?.[cap.x + 1];
    if (aqPlace && aqPlace.elevation > 0 && aqPlace.structure === 'none') {
      world.applyToolToTiles('civ_aqueduct', [{ x: aqPlace.x, y: aqPlace.y }]);
    } else {
      hTile.moisture = 65;
    }

    const capBefore = solaris.housingCap;
    world.stepWorldTick();
    expect(world.tiles[testHouseSpot.y][testHouseSpot.x].level).toBeGreaterThanOrEqual(2);
    world.stepWorldTick();
    expect(world.tiles[testHouseSpot.y][testHouseSpot.x].level).toBe(3);
    expect(solaris.housingCap).toBeGreaterThan(capBefore);

    // Plague outbreak cured rapidly by Hospital
    hTile.plagueTimer = 8;
    world.stepWorldTick();
    world.stepWorldTick();
    expect(hTile.plagueTimer).toBe(0);
    expect(solaris.health).toBeGreaterThan(50);
  });

  it('auto-converts wall/road intersections to City Gates, blocks enemies/bosses, and mitigates damage on garrisons', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    const cap = solaris.capital!;

    // Starter wall exists on western flank of Solaris; check road-over-wall conversion
    const wallSpot = findEmptyLandNear(world, cap, solaris.id)!;
    world.applyToolToTiles('civ_wall', [wallSpot]);
    expect(world.tiles[wallSpot.y][wallSpot.x].structure).toBe('wall');
    world.applyToolToTiles('civ_road', [wallSpot]);
    expect(world.tiles[wallSpot.y][wallSpot.x].structure).toBe('gate');

    // Hostile war enemy cannot step onto Solaris Gate while allied/trade unit can
    const azuria = world.civs[1];
    world.setDiplomacy(solaris.id, azuria.id, 'war');
    const enemy = world.spawnUnit({
      role: 'soldier',
      civId: azuria.id,
      x: wallSpot.x - 0.3,
      y: wallSpot.y + 0.5,
      tx: wallSpot.x + 0.8,
      ty: wallSpot.y + 0.5,
      state: 'move',
      homeX: wallSpot.x - 1,
      homeY: wallSpot.y,
      carryType: 'none',
      carryAmount: 0,
      hp: 100,
      maxHp: 100,
      attack: 12,
      cooldown: 0,
      era: 1,
      animPhase: 0,
      stateTimer: 0,
    });
    const prevX = enemy.x;
    world.stepRealtime(0.4);
    expect(enemy.x).toBeLessThan(wallSpot.x + 0.15);
    expect(enemy.x).toBeGreaterThanOrEqual(prevX - 1);

    // Switch back to trade partner and verify Gate allows passage at road speed
    world.setDiplomacy(solaris.id, azuria.id, 'trade');
    enemy.x = wallSpot.x - 0.15;
    enemy.tx = wallSpot.x + 0.9;
    enemy.ty = wallSpot.y + 0.5;
    world.stepRealtime(0.5);
    expect(enemy.x).toBeGreaterThan(wallSpot.x);

    // Garrisoned Archer on friendly Gate/Watchtower gets damage mitigation (0.55x)
    const gateArcher = world.spawnUnit({
      role: 'archer',
      civId: solaris.id,
      x: wallSpot.x + 0.5,
      y: wallSpot.y + 0.5,
      tx: wallSpot.x + 0.5,
      ty: wallSpot.y + 0.5,
      state: 'idle',
      homeX: cap.x,
      homeY: cap.y,
      carryType: 'none',
      carryAmount: 0,
      hp: 100,
      maxHp: 100,
      attack: 14,
      cooldown: 10,
      era: 1,
      animPhase: 0,
      stateTimer: 5,
    });
    expect(isUnitGarrisoned(world.tiles, gateArcher)).toBe(true);

    world.setDiplomacy(solaris.id, azuria.id, 'war');
    const attacker = world.spawnUnit({
      role: 'cavalry',
      civId: azuria.id,
      x: wallSpot.x + 1.2,
      y: wallSpot.y + 0.5,
      tx: wallSpot.x + 0.5,
      ty: wallSpot.y + 0.5,
      state: 'move',
      homeX: wallSpot.x + 1,
      homeY: wallSpot.y,
      carryType: 'none',
      carryAmount: 0,
      hp: 120,
      maxHp: 120,
      attack: 20,
      cooldown: 0,
      era: 1,
      animPhase: 0,
      stateTimer: 0,
    });
    expect(attacker.attack).toBe(20);
    world.stepRealtime(0.1);
    // Azuria starter Forge (+25% -> 25 raw dmg) reduced by Garrison (0.55x -> 14 dmg): 100 - 14 = 86 (open ground would be 75)
    expect(gateArcher.hp).toBe(86);
  });

  it('founds multi-city outposts (>= 8 tiles away), sparks distant colonies, and generates Trade Route income', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    const cap = solaris.capital!;

    // Outpost placement < 8 tiles from capital is rejected
    const tooClose = findEmptyLandNear(world, cap, solaris.id)!;
    const failRes = world.applyToolToTiles('civ_outpost', [tooClose]);
    expect(failRes.appliedCount).toBe(0);

    // Find an unclaimed dry tile >= 9 tiles from any Town Hall
    let validOutpost: Coord | null = null;
    for (let y = 4; y < MAP_SIZE - 4 && !validOutpost; y++) {
      for (let x = 4; x < MAP_SIZE - 4 && !validOutpost; x++) {
        const t = world.tiles[y][x];
        if (t.ownerCivId !== null || t.elevation === 0 || t.elevation >= 3 || t.terrain === 'lava' || t.structure !== 'none') {
          continue;
        }
        const farEnough = world.civs.every(
          (c) => !c.capital || Math.hypot(c.capital.x - x, c.capital.y - y) >= 10
        );
        if (farEnough) validOutpost = { x, y };
      }
    }
    expect(validOutpost).not.toBeNull();
    const okRes = world.applyToolToTiles('civ_outpost', [validOutpost!]);
    expect(okRes.appliedCount).toBe(1);
    expect(world.tiles[validOutpost!.y][validOutpost!.x].structure).toBe('town_hall');
    expect(solaris.cities.length).toBeGreaterThanOrEqual(2);

    // Domestic & international trade routes active and produce Gold
    expect(world.tradeRoutes.some((r) => r.fromCivId === solaris.id && r.toCivId === solaris.id)).toBe(true);
    expect(world.tradeRoutes.some((r) => r.fromCivId === 1 && r.toCivId === 2)).toBe(true);

    // Verify spark_settlers on another unclaimed distant tile >= 9 tiles away also founds a colony
    let colonySpot: Coord | null = null;
    for (let y = 4; y < MAP_SIZE - 4 && !colonySpot; y++) {
      for (let x = 4; x < MAP_SIZE - 4 && !colonySpot; x++) {
        const t = world.tiles[y][x];
        if (t.ownerCivId !== null || t.elevation === 0 || t.elevation >= 3 || t.terrain === 'lava' || t.structure !== 'none') {
          continue;
        }
        const allHalls = world.tiles.flat().filter((h) => h.structure === 'town_hall');
        if (allHalls.every((h) => Math.hypot(h.x - x, h.y - y) >= 10)) {
          colonySpot = { x, y };
        }
      }
    }
    if (colonySpot) {
      world.applyToolToTiles('spark_settlers', [colonySpot]);
      expect(world.tiles[colonySpot.y][colonySpot.x].structure).toBe('town_hall');
    }
  });

  it('executes active diplomacy (Gift, Alliance, Tribute) and Missionary border tile conversion persists', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const solaris = world.getChosenCiv();
    const azuria = world.civs[1];
    const verdant = world.civs[2];
    solaris.gold = 120;

    // Gift turns Verdant from neutral -> trade
    expect(solaris.relations[verdant.id]).toBe('neutral');
    const giftRes = world.executeDiplomacyAction(verdant.id, 'gift');
    expect(giftRes.ok).toBe(true);
    expect(solaris.relations[verdant.id]).toBe('trade');
    expect(verdant.relations[solaris.id]).toBe('trade');

    // Alliance action spends 25 Faith and seals 'alliance'
    world.faith = 60;
    const allyRes = world.executeDiplomacyAction(verdant.id, 'alliance');
    expect(allyRes.ok).toBe(true);
    expect(solaris.relations[verdant.id]).toBe('alliance');
    expect(verdant.relations[solaris.id]).toBe('alliance');

    // Tribute action collects Gold & steps alliance -> trade
    const tribRes = world.executeDiplomacyAction(verdant.id, 'tribute');
    expect(tribRes.ok).toBe(true);
    expect(solaris.relations[verdant.id]).toBe('trade');

    // Missionary conversion on rival border bare tile plants a persistent wayside shrine
    const azTile = world.tiles.flat().find(
      (t) =>
        t.ownerCivId === azuria.id &&
        t.structure === 'none' &&
        t.elevation > 0 &&
        t.terrain !== 'lava'
    )!;
    expect(azTile).toBeDefined();
    world.spawnUnit({
      role: 'priest',
      civId: solaris.id,
      x: azTile.x + 0.5,
      y: azTile.y + 0.5,
      tx: azTile.x + 0.5,
      ty: azTile.y + 0.5,
      state: 'work',
      homeX: solaris.capital!.x,
      homeY: solaris.capital!.y,
      carryType: 'lore',
      carryAmount: 0,
      hp: 70,
      maxHp: 70,
      attack: 5,
      cooldown: 0,
      era: 1,
      animPhase: 0,
      stateTimer: 0.05,
    });
    world.stepRealtime(0.2);
    expect(azTile.ownerCivId).toBe(solaris.id);
    expect(azTile.structure).toBe('shrine');
    expect(azTile.buildProgress).toBe(100);
    // Persists across territory recalculation in stepWorldTick
    world.stepWorldTick();
    expect(azTile.ownerCivId).toBe(solaris.id);
  });

  it('unlocks Age III Metropolis, Sky Harbor + flying Airships, triggers Wonder Victory & serializes v3 cleanly', async () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();

    expect(world.grantEpiphany(solaris.id)).toBe(true);
    expect(world.grantEpiphany(solaris.id)).toBe(true);
    expect(solaris.era).toBe(3);
    expect(world.grantEpiphany(solaris.id)).toBe(false);

    // Decree Sky Harbor (airdock) and complete it to launch flying Skyship
    const portSpot = findEmptyLandNear(world, solaris.capital!, solaris.id)!;
    const portRes = world.applyToolToTiles('civ_airdock', [portSpot]);
    expect(portRes.appliedCount).toBe(1);
    const portTile = world.tiles[portSpot.y][portSpot.x];
    portTile.buildProgress = 100;

    const musterRes = world.applyToolToTiles('civ_muster', [portSpot]);
    expect(musterRes.appliedCount).toBe(1);
    const ship = world.units.find((u) => u.civId === solaris.id && u.role === 'airship')!;
    expect(ship).toBeDefined();

    // Airship flies over molten lava unharmed
    const lavaX = Math.floor(ship.x);
    const lavaY = Math.floor(ship.y);
    world.tiles[lavaY][lavaX].terrain = 'lava';
    const hpBefore = ship.hp;
    world.stepRealtime(0.4);
    expect(ship.hp).toBe(hpBefore);

    // Build Grand Wonder in Age V -> achieves 'wonder' Victory and keeps sandbox running
    const wonderSpot = findEmptyLandNear(world, solaris.capital!, solaris.id)!;
    const wRes = world.applyToolToTiles('civ_wonder', [wonderSpot]);
    expect(wRes.appliedCount).toBe(1);
    world.tiles[wonderSpot.y][wonderSpot.x].buildProgress = 100;
    world.recalculatePopAndCap();
    world.stepWorldTick();
    expect(world.victory).not.toBeNull();
    expect(world.victory?.type).toBe('wonder');
    expect(world.victory?.winnerCivId).toBe(solaris.id);
    const prevYear = world.year;
    for (let i = 0; i < 12; i++) {
      world.stepWorldTick();
      if (i % 5 === 4) await new Promise<void>((r) => setTimeout(r, 0));
    }
    expect(world.year).toBe(prevYear + 1);

    // V3 snapshot round-trip preserves Age III, cities, health, tradeRoutes & victory
    const raw = world.serialize();
    const restored = WorldState.deserialize(raw);
    expect(restored.getChosenCiv().era).toBe(3);
    expect(restored.getChosenCiv().cities.length).toBeGreaterThanOrEqual(1);
    expect(restored.getChosenCiv().health).toBeGreaterThan(0);
    expect(restored.victory?.type).toBe('wonder');
    expect(restored.tradeRoutes.length).toBeGreaterThan(0);
    expect(STRUCTURE_DEFS.airdock.minEra).toBe(3);
  });

  it('paints RCI zone layers, preserves roads, layers densities 1->2->3, and clears with dezone', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const solaris = world.getChosenCiv();
    const cap = solaris.capital!;
    solaris.gold = 300;

    const emptyLots = world.tiles
      .flat()
      .filter(
        (t) =>
          t.ownerCivId === solaris.id &&
          t.elevation > 0 &&
          t.elevation <= 2 &&
          t.structure === 'none' &&
          t.zone === 'none' &&
          Math.hypot(t.x - cap.x, t.y - cap.y) <= 5
      );
    expect(emptyLots.length).toBeGreaterThanOrEqual(3);
    const spotA = { x: emptyLots[0].x, y: emptyLots[0].y };
    const comSpot = { x: emptyLots[1].x, y: emptyLots[1].y };
    const indSpot = { x: emptyLots[2].x, y: emptyLots[2].y };

    const roadTile = world.tiles.flat().find(
      (t) => t.ownerCivId === solaris.id && t.structure === 'road' && Math.hypot(t.x - cap.x, t.y - cap.y) <= 4
    )!;
    expect(roadTile).toBeDefined();

    // Drag rectangle covering the road tile should zone empty land while leaving road intact
    const dragCoords = world.computeDragTiles(
      'zone_res',
      { x: roadTile.x - 1, y: roadTile.y - 1 },
      { x: roadTile.x + 1, y: roadTile.y + 1 }
    );
    const zoneOutcome = world.applyToolToTiles('zone_res', dragCoords);
    expect(zoneOutcome.appliedCount).toBeGreaterThanOrEqual(1);
    expect(roadTile.structure).toBe('road');
    expect(roadTile.zone).toBe('none');

    // Clear spotA in case the rectangle touched it, then test single-click 1 -> 2 -> 3 layering
    world.applyToolToTiles('zone_dezone', [spotA]);
    world.setZoneDensity(1);
    const r1 = world.applyToolToTiles('zone_res', [spotA]);
    expect(r1.appliedCount).toBe(1);
    expect(world.tiles[spotA.y][spotA.x].zone).toBe('residential');
    expect(world.tiles[spotA.y][spotA.x].zoneDensity).toBe(1);

    const r2 = world.applyToolToTiles('zone_res', [spotA]);
    expect(r2.appliedCount).toBe(1);
    expect(world.tiles[spotA.y][spotA.x].zoneDensity).toBe(2);

    const r3 = world.applyToolToTiles('zone_res', [spotA]);
    expect(r3.appliedCount).toBe(1);
    expect(world.tiles[spotA.y][spotA.x].zoneDensity).toBe(3);

    // Explicit high-density commercial & medium-density industrial zones
    world.applyToolToTiles('zone_dezone', [comSpot, indSpot]);
    world.setZoneDensity(3);
    world.applyToolToTiles('zone_com', [comSpot]);
    expect(world.tiles[comSpot.y][comSpot.x].zone).toBe('commercial');
    expect(world.tiles[comSpot.y][comSpot.x].zoneDensity).toBe(3);

    world.setZoneDensity(2);
    world.applyToolToTiles('zone_ind', [indSpot]);
    expect(world.tiles[indSpot.y][indSpot.x].zone).toBe('industrial');
    expect(world.tiles[indSpot.y][indSpot.x].zoneDensity).toBe(2);

    // Dezone removes zone designation cleanly
    const dez = world.applyToolToTiles('zone_dezone', [indSpot]);
    expect(dez.appliedCount).toBe(1);
    expect(world.tiles[indSpot.y][indSpot.x].zone).toBe('none');
    expect(world.tiles[indSpot.y][indSpot.x].zoneDensity).toBe(1);
  });

  it('develops zoned RCI districts organically and promotes housing/commerce/industry with density', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 2;
    solaris.gold = 500;
    solaris.food = 180;
    const cap = solaris.capital!;

    const emptyLots = world.tiles
      .flat()
      .filter(
        (t) =>
          t.ownerCivId === solaris.id &&
          t.elevation > 0 &&
          t.elevation <= 2 &&
          t.structure === 'none' &&
          t.zone === 'none' &&
          Math.hypot(t.x - cap.x, t.y - cap.y) <= 6
      );
    expect(emptyLots.length).toBeGreaterThanOrEqual(4);
    const rSpot = { x: emptyLots[0].x, y: emptyLots[0].y };
    const roadAdjacent = [
      { x: rSpot.x + 1, y: rSpot.y },
      { x: rSpot.x - 1, y: rSpot.y },
      { x: rSpot.x, y: rSpot.y + 1 },
      { x: rSpot.x, y: rSpot.y - 1 },
    ].find(
      (c) =>
        world.tiles[c.y]?.[c.x]?.elevation > 0 &&
        world.tiles[c.y][c.x].elevation <= 2 &&
        world.tiles[c.y][c.x].structure === 'none'
    );
    if (roadAdjacent) {
      const rt = world.tiles[roadAdjacent.y][roadAdjacent.x];
      rt.ownerCivId = solaris.id;
      rt.structure = 'road';
      rt.buildProgress = 100;
    }

    const otherLots = emptyLots.filter(
      (t) => !(t.x === rSpot.x && t.y === rSpot.y) && !(roadAdjacent && t.x === roadAdjacent.x && t.y === roadAdjacent.y)
    );
    const cSpot = { x: otherLots[0].x, y: otherLots[0].y };
    const iSpot = { x: otherLots[1].x, y: otherLots[1].y };

    world.setZoneDensity(3);
    world.applyToolToTiles('zone_res', [rSpot]);
    world.applyToolToTiles('zone_com', [cSpot]);
    world.applyToolToTiles('zone_ind', [iSpot]);

    // Allow gradual construction of the initial zoned building plus density promotion & completion
    // Gradual construction timeline: house done ~tick 12, townhouse upgrade starts ~tick 23 and is done ~tick 29.
    for (let i = 0; i < 40; i++) {
      world.stepWorldTick();
      const rt = world.tiles[rSpot.y][rSpot.x];
      if (getStructureDensityTier(rt.structure) >= 2 && rt.buildProgress === 100) break;
    }

    const resTile = world.tiles[rSpot.y][rSpot.x];
    expect(getStructureZoneCategory(resTile.structure)).toBe('residential');
    expect(getStructureDensityTier(resTile.structure)).toBeGreaterThanOrEqual(2);
    expect(resTile.buildProgress).toBe(100);

    // Check demand computation stays well-bounded
    const demand = computeRciDemand(world, solaris);
    expect(demand.residential).toBeGreaterThanOrEqual(5);
    expect(demand.residential).toBeLessThanOrEqual(98);
    expect(demand.commercial).toBeGreaterThanOrEqual(5);
    expect(demand.industrial).toBeGreaterThanOrEqual(5);
  });

  it('supports direct decrees for all 9 new buildings, high population growth, and v4 save round-trip', async () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 3;
    solaris.wood = 900;
    solaris.stone = 900;
    solaris.gold = 900;
    solaris.food = 400;
    const cap = solaris.capital!;

    const newDecrees = [
      { tool: 'civ_townhouse', expectSt: 'townhouse' },
      { tool: 'civ_villa', expectSt: 'villa' },
      { tool: 'civ_apartment', expectSt: 'apartment' },
      { tool: 'civ_apartment', expectSt: 'apartment' },
      { tool: 'civ_apartment', expectSt: 'apartment' },
      { tool: 'civ_tavern', expectSt: 'tavern' },
      { tool: 'civ_bank', expectSt: 'bank' },
      { tool: 'civ_emporium', expectSt: 'emporium' },
      { tool: 'civ_workshop', expectSt: 'workshop' },
      { tool: 'civ_warehouse', expectSt: 'warehouse' },
      { tool: 'civ_factory', expectSt: 'factory' },
    ] as const;

    for (const item of newDecrees) {
      const spot = findEmptyLandNear(world, cap, solaris.id)!;
      expect(spot).not.toBeNull();
      const res = world.applyToolToTiles(item.tool, [spot]);
      expect(res.appliedCount).toBe(1);
      const t = world.tiles[spot.y][spot.x];
      expect(t.structure).toBe(item.expectSt);
      t.buildProgress = 100;
    }

    world.recalculatePopAndCap();
    expect(solaris.housingCap).toBeGreaterThan(100);

    for (let i = 0; i < 14; i++) {
      world.stepWorldTick();
      if (i % 5 === 4) await new Promise<void>((r) => setTimeout(r, 0));
    }

    // Continuous demographic residents grows well beyond old walking-agent caps
    expect(solaris.population).toBeGreaterThanOrEqual(80);
    expect(solaris.residents).toBeGreaterThanOrEqual(80);

    // V4 snapshot round-trip preserves activeZoneDensity, zones, and residents
    world.setZoneDensity(3);
    const snapJson = world.serialize();
    const restored = WorldState.deserialize(snapJson);
    expect(restored.activeZoneDensity).toBe(3);
    expect(restored.getChosenCiv().population).toBeGreaterThanOrEqual(80);
    expect(restored.getChosenCiv().residents).toBeGreaterThanOrEqual(80);
  });

  it('uses an expanded 256x256 world grid, auto-carves neighborhood streets in 5x5 zone drags, and spaces out Tier-3 towers', async () => {
    expect(MAP_SIZE).toBe(256);
    expect(TILE_W).toBe(48);
    expect(TILE_H).toBe(24);

    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 3;
    solaris.gold = 900;
    solaris.food = 300;
    expect(world.tiles.length * world.tiles[0].length).toBe(MAP_SIZE * MAP_SIZE);

    // Clear a flat dry 6x6 meadow block on the western side and drag High-III Residential across it
    const bx = 10;
    const by = 40;
    for (let y = by; y < by + 6; y++) {
      for (let x = bx; x < bx + 6; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.zone = 'none';
        t.zoneDensity = 1;
        t.ownerCivId = solaris.id;
      }
    }

    world.setZoneDensity(3);
    expect(world.autoZoneGridRoads).toBe(false);
    const drag = world.computeDragTiles('zone_res', { x: bx, y: by }, { x: bx + 5, y: by + 5 });
    expect(drag.length).toBe(36);

    // By default (autoZoneGridRoads = false), dragging a 6x6 zone carves 0 automatic roads
    expect(world.applyToolToTiles('zone_res', drag).appliedCount).toBe(36);
    for (let y = by; y < by + 6; y++) {
      for (let x = bx; x < bx + 6; x++) {
        expect(world.tiles[y][x].structure).toBe('none');
      }
    }

    // Opting in to autoZoneGridRoads = true subdivides large zones with neighborhood streets (leaving 4x4 pure blocks)
    world.applyToolToTiles('zone_dezone', drag);
    world.autoZoneGridRoads = true;
    const res = world.applyToolToTiles('zone_res', drag);
    expect(res.appliedCount).toBe(36);

    const patch = [];
    for (let y = by; y < by + 6; y++) {
      for (let x = bx; x < bx + 6; x++) {
        patch.push(world.tiles[y][x]);
      }
    }
    const autoRoads = patch.filter((t) => t.structure === 'road');
    const resLots = patch.filter((t) => t.zone === 'residential' && t.zoneDensity === 3);
    expect(autoRoads.length).toBeGreaterThanOrEqual(5);
    expect(resLots.length).toBeGreaterThanOrEqual(16);

    // Towers only rise where the market supports them (src/sim/desirability.ts): put jobs, police and a hospital
    // just south of the block.
    const civic: StructureType[] = ['office_tower', 'office_tower', 'office_tower', 'office_tower', 'police_station', 'hospital'];
    civic.forEach((st, i) => {
      const t = world.tiles[by + 7][bx + i];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = st;
      t.buildProgress = 100;
      t.level = 1;
      t.ownerCivId = solaris.id;
    });

    // Run ticks so zoned lots develop & promote into multiple SimCity 3000 parcels (no 4x4 slab; 3x3 complexes stay spaced out)
    for (let i = 0; i < 16; i++) {
      world.stepWorldTick();
      if (i % 6 === 5) await new Promise<void>((r) => setTimeout(r, 0));
    }
    const apartments = patch.filter((t) => t.structure === 'apartment');
    expect(apartments.length).toBeGreaterThanOrEqual(1);
    const aptPrimaries = apartments.filter(
      (t) => !t.multiTileOrigin || (t.multiTileOrigin.x === t.x && t.multiTileOrigin.y === t.y)
    );
    expect(aptPrimaries.length).toBeGreaterThanOrEqual(2);
    for (const apt of aptPrimaries) {
      const sz = apt.multiTileSize ?? { w: 1, h: 1 };
      expect(sz.w * sz.h).toBeLessThanOrEqual(9);
      if (sz.w * sz.h >= 9) {
        for (let dy = -1; dy <= sz.h; dy++) {
          for (let dx = -1; dx <= sz.w; dx++) {
            if (dx >= 0 && dx < sz.w && dy >= 0 && dy < sz.h) continue;
            const nt = world.tiles[apt.y + dy]?.[apt.x + dx];
            if (nt && nt.structure === 'apartment') {
              const nsz = nt.multiTileSize ?? { w: 1, h: 1 };
              expect(nsz.w * nsz.h).toBeLessThan(9);
            }
          }
        }
      }
    }
  });

  it('computes accurate per-tick economy yields and district building counts', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const solaris = world.getChosenCiv();
    const econ = computeEconomyBreakdown(world, solaris);

    expect(econ.foodPerTick).toBeGreaterThan(4);
    expect(econ.woodPerTick).toBeGreaterThan(3);
    expect(econ.stonePerTick).toBeGreaterThanOrEqual(0.8);
    expect(econ.goldPerTick).toBeGreaterThan(2);
    expect(econ.lorePerTick).toBeGreaterThan(3);
    expect(econ.faithPerTick).toBeGreaterThanOrEqual(2.5);
    expect(econ.counts.residential).toBeGreaterThanOrEqual(3);
    expect(econ.counts.commercial).toBeGreaterThanOrEqual(2);
    expect(econ.counts.industrial).toBeGreaterThanOrEqual(1);
    expect(econ.counts.farms).toBeGreaterThanOrEqual(2);
    expect(econ.counts.civic).toBeGreaterThanOrEqual(3);
    expect(econ.counts.roads).toBeGreaterThanOrEqual(4);
  });

  it('diagnoses road, water, supply, and civic aura upgrade readiness across levels 1 to 3', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const solaris = world.getChosenCiv();

    // Pick a clean grass parcel far from starter infrastructure
    const tx = 14;
    const ty = 44;
    for (let y = ty - 4; y <= ty + 4; y++) {
      for (let x = tx - 4; x <= tx + 4; x++) {
        const tile = world.tiles[y][x];
        tile.elevation = 1;
        tile.terrain = 'grass';
        tile.moisture = 20;
        tile.structure = 'none';
        tile.blessedTimer = 0;
        tile.ownerCivId = solaris.id;
      }
    }

    const houseTile = world.tiles[ty][tx];
    expect(diagnoseTileUpgrade(world, houseTile)).toBeNull();

    houseTile.structure = 'house';
    houseTile.level = 1;
    houseTile.buildProgress = 100;

    let diag = diagnoseTileUpgrade(world, houseTile)!;
    expect(diag).not.toBeNull();
    expect(diag.hasRoad).toBe(false);
    expect(diag.nextHint).toContain('Road');

    world.tiles[ty][tx + 1].structure = 'road';
    world.tiles[ty][tx + 1].buildProgress = 100;
    diag = diagnoseTileUpgrade(world, houseTile)!;
    expect(diag.hasRoad).toBe(true);
    expect(diag.hasWater).toBe(false);
    expect(diag.nextHint).toContain('Aqueduct');

    world.tiles[ty - 1][tx].structure = 'aqueduct';
    world.tiles[ty - 1][tx].buildProgress = 100;
    diag = diagnoseTileUpgrade(world, houseTile)!;
    expect(diag.hasWater).toBe(true);
    expect(diag.hasSupply).toBe(false);
    expect(diag.nextHint).toContain('Granary');

    world.tiles[ty + 2][tx].structure = 'granary';
    world.tiles[ty + 2][tx].buildProgress = 100;
    diag = diagnoseTileUpgrade(world, houseTile)!;
    expect(diag.hasSupply).toBe(true);
    expect(diag.nextHint).toContain('Lv.2');

    houseTile.level = 2;
    diag = diagnoseTileUpgrade(world, houseTile)!;
    expect(diag.hasCivicAura).toBe(false);
    expect(diag.nextHint).toContain('Lv.3');

    world.tiles[ty][tx - 2].structure = 'shrine';
    world.tiles[ty][tx - 2].buildProgress = 100;
    diag = diagnoseTileUpgrade(world, houseTile)!;
    expect(diag.hasCivicAura).toBe(true);
    expect(diag.nextHint).toContain('Ready to upgrade to Lv.3');

    houseTile.level = 3;
    diag = diagnoseTileUpgrade(world, houseTile)!;
    expect(diag.nextHint).toContain('Max Lv.3');
  });

  it('prevents and cleans up 2x2 road blobs while preserving road connectivity', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const solaris = world.getChosenCiv();

    // Clear a 7x7 patch anchored to a Town Hall
    const ox = 16;
    const oy = 52;
    for (let y = oy - 2; y <= oy + 6; y++) {
      for (let x = ox - 2; x <= ox + 6; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.ownerCivId = solaris.id;
      }
    }

    world.tiles[oy][ox].structure = 'town_hall';
    world.tiles[oy][ox].buildProgress = 100;

    // Paint an intentional 2x2 road blob plus an outer spur
    for (const [rx, ry] of [
      [ox + 1, oy],
      [ox + 2, oy],
      [ox + 1, oy + 1],
      [ox + 2, oy + 1],
      [ox + 3, oy + 1],
    ]) {
      const rt = world.tiles[ry][rx];
      rt.structure = 'road';
      rt.buildProgress = 100;
    }

    expect(wouldCreateRoad2x2(world.tiles, ox + 4, oy)).toBe(false);
    // Placing another corner forming a 2x2 should be flagged
    world.tiles[oy][ox + 3].structure = 'road';
    expect(wouldCreateRoad2x2(world.tiles, ox + 3, oy)).toBe(true);

    const cleaned = cleanupRedundantRoadBlobs(world, 60);
    expect(cleaned).toBeGreaterThanOrEqual(1);
    evaluateCitySystems(world);

    // No 2x2 all-road quads remain inside the cleaned block
    for (let y = oy; y <= oy + 1; y++) {
      for (let x = ox + 1; x <= ox + 2; x++) {
        const allRoad =
          world.tiles[y][x].structure === 'road' &&
          world.tiles[y][x + 1].structure === 'road' &&
          world.tiles[y + 1][x].structure === 'road' &&
          world.tiles[y + 1][x + 1].structure === 'road';
        expect(allRoad).toBe(false);
      }
    }
    // Outer spur remains road-connected back to the Town Hall
    expect(world.tiles[oy + 1][ox + 3].roadConnected).toBe(true);
  });

  it('connectSiteToRoadNetwork links distant plots cleanly without forming 2x2 blobs', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const solaris = world.getChosenCiv();

    const ox = 16;
    const oy = 60;
    for (let y = oy - 3; y <= oy + 5; y++) {
      for (let x = ox - 2; x <= ox + 8; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.ownerCivId = solaris.id;
      }
    }
    world.tiles[oy][ox].structure = 'town_hall';
    world.tiles[oy][ox].buildProgress = 100;
    world.tiles[oy][ox + 1].structure = 'road';
    world.tiles[oy][ox + 1].buildProgress = 100;
    world.tiles[oy][ox + 2].structure = 'road';
    world.tiles[oy][ox + 2].buildProgress = 100;
    evaluateCitySystems(world);

    const site = world.tiles[oy + 3][ox + 5];
    site.structure = 'house';
    site.buildProgress = 100;
    connectSiteToRoadNetwork(world, solaris, site);
    evaluateCitySystems(world);

    expect(site.roadConnected).toBe(true);
    for (let y = oy; y <= oy + 4; y++) {
      for (let x = ox; x <= ox + 6; x++) {
        const allRoad =
          world.tiles[y][x].structure === 'road' &&
          world.tiles[y][x + 1].structure === 'road' &&
          world.tiles[y + 1][x].structure === 'road' &&
          world.tiles[y + 1][x + 1].structure === 'road';
        expect(allRoad).toBe(false);
      }
    }
  });

  it('widens existing roads from Lv.1 Street to Lv.2 Avenue and Lv.3 Boulevard via civ_road', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const solaris = world.getChosenCiv();
    solaris.era = 2;
    solaris.stone = 60;
    solaris.gold = 60;

    const spot = findEmptyLandNear(world, solaris.capital!, solaris.id)!;
    const r1 = world.applyToolToTiles('civ_road', [spot]);
    expect(r1.appliedCount).toBe(1);
    expect(world.tiles[spot.y][spot.x].structure).toBe('road');
    expect(world.tiles[spot.y][spot.x].level).toBe(1);

    const r2 = world.applyToolToTiles('civ_road', [spot]);
    expect(r2.appliedCount).toBe(1);
    expect(world.tiles[spot.y][spot.x].level).toBe(2);

    const r3 = world.applyToolToTiles('civ_road', [spot]);
    expect(r3.appliedCount).toBe(1);
    expect(world.tiles[spot.y][spot.x].level).toBe(3);

    const r4 = world.applyToolToTiles('civ_road', [spot]);
    expect(r4.appliedCount).toBe(1);
    expect(world.tiles[spot.y][spot.x].level).toBe(4);

    const r5 = world.applyToolToTiles('civ_road', [spot]);
    expect(r5.appliedCount).toBe(0);
  });

  it('conducts power along connected roads from Power Works to distant buildings', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const solaris = world.getChosenCiv();
    solaris.wood = 80;
    solaris.stone = 80;
    solaris.gold = 80;

    const px = 20;
    const py = 70;
    for (let y = py - 2; y <= py + 2; y++) {
      for (let x = px - 1; x <= px + 9; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.ownerCivId = solaris.id;
      }
    }

    for (let x = px + 1; x <= px + 6; x++) {
      const rt = world.tiles[py][x];
      rt.structure = 'road';
      rt.buildProgress = 100;
    }
    const houseTile = world.tiles[py + 1][px + 6];
    houseTile.structure = 'apartment';
    houseTile.buildProgress = 100;

    evaluateCitySystems(world);
    expect(houseTile.powered).toBe(false);

    const powRes = world.applyToolToTiles('civ_power', [{ x: px, y: py }]);
    expect(powRes.appliedCount).toBe(1);
    world.tiles[py][px].buildProgress = 100;
    evaluateCitySystems(world);

    expect(houseTile.powered).toBe(true);
  });

  it('models industrial smog vs Civic Park scrubbing and Land Value response', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const solaris = world.getChosenCiv();
    solaris.wood = 60;
    solaris.stone = 60;
    solaris.gold = 60;

    const fx = 55;
    const fy = 66;
    for (let y = fy - 2; y <= fy + 2; y++) {
      for (let x = fx - 2; x <= fx + 2; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.ownerCivId = solaris.id;
      }
    }

    const factoryTile = world.tiles[fy][fx];
    factoryTile.structure = 'factory';
    factoryTile.buildProgress = 100;
    const neighborLot = world.tiles[fy][fx + 1];

    evaluateCitySystems(world);
    const smogBefore = neighborLot.pollution ?? 0;
    const lvBefore = neighborLot.landValue ?? 0;
    expect(smogBefore).toBeGreaterThan(25);

    const parkRes = world.applyToolToTiles('civ_park', [{ x: fx + 2, y: fy }]);
    expect(parkRes.appliedCount).toBe(1);

    const smogAfter = neighborLot.pollution ?? 0;
    const lvAfter = neighborLot.landValue ?? 0;
    expect(smogAfter).toBeLessThan(smogBefore);
    expect(lvAfter).toBeGreaterThan(lvBefore);
  });

  it('persists taxRate, ordinances, and cleans legacy 2x2 road slabs on deserialize', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const solaris = world.getChosenCiv();

    world.setTaxRate(solaris.id, 13);
    world.toggleOrdinance(solaris.id, 'clean_air');
    world.toggleOrdinance(solaris.id, 'night_markets');

    const econ = computeEconomyBreakdown(world, solaris);
    expect(econ.taxGoldPerTick).toBeGreaterThan(0);
    expect(econ.ordinanceUpkeepPerTick).toBeGreaterThan(0);

    // Inject a legacy 2x2 road slab before serialize -> deserialize should prune it automatically
    for (const [x, y] of [
      [18, 66],
      [19, 66],
      [18, 67],
      [19, 67],
    ]) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.ownerCivId = solaris.id;
      t.structure = 'road';
      t.buildProgress = 100;
    }

    const snap = world.serialize();
    const restored = WorldState.deserialize(snap);
    const restoredCiv = restored.getChosenCiv();
    expect(restoredCiv.taxRate).toBe(13);
    expect(restoredCiv.ordinances.clean_air).toBe(true);
    expect(restoredCiv.ordinances.night_markets).toBe(true);
    expect(restoredCiv.ordinances.free_clinics).toBe(false);

    const still2x2 =
      restored.tiles[66][18].structure === 'road' &&
      restored.tiles[66][19].structure === 'road' &&
      restored.tiles[67][18].structure === 'road' &&
      restored.tiles[67][19].structure === 'road';
    expect(still2x2).toBe(false);
  });

  it('requires road access within 2 tiles for zoned RCI development', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;

    const ix = 14;
    const iy = 64;
    for (let y = iy - 4; y <= iy + 4; y++) {
      for (let x = ix - 4; x <= ix + 4; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 50;
        t.structure = 'none';
        t.zone = 'none';
        t.ownerCivId = solaris.id;
      }
    }

    const isolatedPlot = world.tiles[iy][ix];
    world.setZoneDensity(1);
    world.applyToolToTiles('zone_res', [{ x: ix, y: iy }]);
    expect(isolatedPlot.zone).toBe('residential');

    for (let i = 0; i < 4; i++) world.stepWorldTick();
    expect(isolatedPlot.structure).toBe('none');

    // Lay a connected road beside the parcel and run ticks -> now it develops
    world.applyToolToTiles('civ_road', [{ x: ix + 1, y: iy }]);
    for (let i = 0; i < 5; i++) world.stepWorldTick();
    expect(isolatedPlot.structure).not.toBe('none');
  });

  it('flags disconnected buildings as missingUtility="road" with reduced housingCap until connected', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;

    const hx = 10;
    const hy = 72;
    for (let y = hy - 2; y <= hy + 2; y++) {
      for (let x = hx - 2; x <= hx + 12; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 55;
        t.structure = 'none';
        t.ownerCivId = solaris.id;
      }
    }

    // Isolated frontier House + local hall far away vs disconnected House alone
    const hTile = world.tiles[hy][hx];
    world.applyToolToTiles('civ_house', [{ x: hx, y: hy }]);
    hTile.buildProgress = 100;
    evaluateCitySystems(world);
    world.recalculatePopAndCap();

    expect(hTile.roadConnected).toBe(false);
    expect(hTile.missingUtility).toBe('road');
    const isolatedCap = solaris.housingCap;

    // Anchor a Town Hall at x=hx+9 and connect with a straight road
    world.tiles[hy][hx + 9].structure = 'town_hall';
    world.tiles[hy][hx + 9].buildProgress = 100;
    world.applyToolToTiles('civ_road', [
      { x: hx + 1, y: hy },
      { x: hx + 2, y: hy },
      { x: hx + 3, y: hy },
      { x: hx + 4, y: hy },
      { x: hx + 5, y: hy },
      { x: hx + 6, y: hy },
      { x: hx + 7, y: hy },
      { x: hx + 8, y: hy },
    ]);
    evaluateCitySystems(world);
    world.recalculatePopAndCap();

    expect(hTile.roadConnected).toBe(true);
    expect(hTile.missingUtility).toBe('none');
    expect(solaris.housingCap).toBeGreaterThan(isolatedCap);
  });

  it('enforces progressive Aqueduct Water (Age II+) and Power Works (Age III+ & Lv.3) conduction along roads', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 2;
    solaris.residents = 30;
    solaris.population = 30;

    // Build an inland dry district on rows y=54..58 with a 4-tile dry buffer around it
    const bx = 38;
    const by = 56;
    for (let y = by - 5; y <= by + 5; y++) {
      for (let x = bx - 4; x <= bx + 13; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 15;
        t.structure = 'none';
        t.ownerCivId = solaris.id;
      }
    }

    world.tiles[by][bx].structure = 'town_hall';
    world.tiles[by][bx].buildProgress = 100;
    for (let x = bx + 1; x <= bx + 8; x++) {
      const rt = world.tiles[by][x];
      rt.structure = 'road';
      rt.buildProgress = 100;
    }

    const house = world.tiles[by + 1][bx + 8];
    house.structure = 'townhouse';
    house.level = 2;
    house.buildProgress = 100;
    const gran = world.tiles[by + 1][bx + 7];
    gran.structure = 'granary';
    gran.buildProgress = 100;
    const hosp = world.tiles[by - 1][bx + 7];
    hosp.structure = 'hospital';
    hosp.buildProgress = 100;

    evaluateCitySystems(world);
    expect(house.roadConnected).toBe(true);
    expect(house.watered).toBe(false);
    expect(house.missingUtility).toBe('water');

    // Place an Aqueduct at bx+1 touching the connected street -> conducts water 7+ tiles to house
    world.applyToolToTiles('civ_aqueduct', [{ x: bx + 1, y: by - 1 }]);
    evaluateCitySystems(world);
    expect(house.watered).toBe(true);
    expect(house.missingUtility).toBe('none');

    // Elevate to Age III Metropolis -> now house needs Power to stay supplied and unlock Lv.3
    solaris.era = 2;
    solaris.residents = 48;
    solaris.population = 48;
    evaluateCitySystems(world);
    expect(house.powered).toBe(false);
    expect(house.missingUtility).toBe('power');

    // Stepping world tick in Age III must NOT promote to Lv.3 without Power Works
    world.stepWorldTick();
    expect(house.level).toBe(2);

    // Connect a Power Works to the street at bx+2 -> conducts power along streets & unlocks Lv.3
    world.applyToolToTiles('civ_power', [{ x: bx + 2, y: by - 1 }]);
    world.tiles[by - 1][bx + 2].buildProgress = 100;
    evaluateCitySystems(world);
    expect(house.powered).toBe(true);
    expect(house.missingUtility).toBe('none');

    world.stepWorldTick();
    expect(house.level).toBe(3);
  });
});

describe('6-Phase Cities: Skylines Realism Expansion', () => {
  it('Phase 1: Transit Depots and Metro Stations project transit coverage, link metro lines, cut traffic, and dispatch buses', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 3;
    solaris.residents = 50;
    solaris.population = 50;

    const bx = 36;
    const by = 52;
    for (let y = by - 3; y <= by + 3; y++) {
      for (let x = bx - 2; x <= bx + 12; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 65;
        t.structure = 'none';
        t.ownerCivId = solaris.id;
      }
    }

    world.tiles[by][bx].structure = 'town_hall';
    world.tiles[by][bx].buildProgress = 100;
    for (let x = bx + 1; x <= bx + 10; x++) {
      world.tiles[by][x].structure = 'road';
      world.tiles[by][x].buildProgress = 100;
    }

    // Place heavy traffic attractors along the street corridor
    for (const [x, st] of [
      [bx + 4, 'factory'],
      [bx + 5, 'emporium'],
      [bx + 6, 'apartment'],
      [bx + 7, 'factory'],
    ] as const) {
      const bt = world.tiles[by + 1][x];
      bt.structure = st;
      bt.buildProgress = 100;
    }

    evaluateCitySystems(world);
    const streetTile = world.tiles[by][bx + 5];
    const baselineTraffic = streetTile.trafficLoad ?? 0;
    expect(baselineTraffic).toBeGreaterThan(20);

    // Add Transit Depot + paired Metro Stations within 36 tiles
    world.applyToolToTiles('civ_transit', [{ x: bx + 2, y: by - 1 }]);
    world.tiles[by - 1][bx + 2].buildProgress = 100;
    world.applyToolToTiles('civ_metro', [{ x: bx + 5, y: by - 1 }]);
    world.tiles[by - 1][bx + 5].buildProgress = 100;
    world.applyToolToTiles('civ_metro', [{ x: bx + 10, y: by - 1 }]);
    world.tiles[by - 1][bx + 10].buildProgress = 100;
    // Unconnected stations no longer form a pathless "ghost" metro line: lay the tunnel between the two stations.
    for (let x = bx + 5; x <= bx + 10; x++) world.tiles[by - 1][x].subwayTunnel = true;

    evaluateCitySystems(world);
    expect(streetTile.transitCoverage ?? 0).toBeGreaterThan(30);
    expect(world.transitLines.some((l) => l.civId === solaris.id && l.mode === 'metro')).toBe(true);
    expect(streetTile.trafficLoad ?? 100).toBeLessThan(baselineTraffic);

    world.stepWorldTick();
    const bus = world.units.find((u) => u.civId === solaris.id && u.role === 'bus');
    expect(bus).toBeDefined();
    const busStartX = bus!.x;
    const busStartY = bus!.y;
    for (let i = 0; i < 12; i++) world.stepRealtime(0.2);
    expect(Math.hypot(bus!.x - busStartX, bus!.y - busStartY)).toBeGreaterThan(0.2);
  });

  it('Phase 2: Fire Engines, Medic Carts, and Sanitation Trucks dispatch along streets to douse fires, cure plague, and recycle waste', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 2;
    solaris.residents = 32;
    solaris.population = 32;

    const bx = 36;
    const by = 52;
    for (let y = by - 3; y <= by + 3; y++) {
      for (let x = bx - 2; x <= bx + 10; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 65;
        t.structure = 'none';
        t.ownerCivId = solaris.id;
      }
    }

    world.tiles[by][bx].structure = 'town_hall';
    world.tiles[by][bx].buildProgress = 100;
    for (let x = bx + 1; x <= bx + 8; x++) {
      world.tiles[by][x].structure = 'road';
      world.tiles[by][x].buildProgress = 100;
    }

    world.applyToolToTiles('civ_fire', [{ x: bx + 1, y: by - 1 }]);
    world.tiles[by - 1][bx + 1].buildProgress = 100;
    world.applyToolToTiles('civ_hospital', [{ x: bx + 2, y: by - 1 }]);
    world.tiles[by - 1][bx + 2].buildProgress = 100;
    world.applyToolToTiles('civ_sanitation', [{ x: bx + 3, y: by - 1 }]);
    world.tiles[by - 1][bx + 3].buildProgress = 100;

    // Create fire, plague, and waste targets slightly down the street
    const fireTile = world.tiles[by + 1][bx + 5];
    fireTile.structure = 'house';
    fireTile.buildProgress = 100;
    fireTile.onFire = 8;

    const sickTile = world.tiles[by + 1][bx + 6];
    sickTile.structure = 'house';
    sickTile.buildProgress = 100;
    sickTile.plagueTimer = 6;

    const wasteTile = world.tiles[by + 1][bx + 7];
    wasteTile.structure = 'workshop';
    wasteTile.buildProgress = 100;
    wasteTile.wasteLoad = 75;

    world.stepWorldTick();
    const fireTruck = world.units.find((u) => u.civId === solaris.id && u.role === 'fire_engine');
    const medic = world.units.find((u) => u.civId === solaris.id && u.role === 'medic_cart');
    const sanTruck = world.units.find((u) => u.civId === solaris.id && u.role === 'sanitation_truck');
    expect(fireTruck).toBeDefined();
    expect(medic).toBeDefined();
    expect(sanTruck).toBeDefined();

    // Freeze elements fire burn side-effects by only stepping realtime vehicle simulation
    for (let i = 0; i < 48; i++) world.stepRealtime(0.25);

    expect(fireTile.onFire).toBe(0);
    expect(sickTile.plagueTimer).toBe(0);
    expect(wasteTile.wasteLoad).toBe(0);
  });

  it('Phase 3: Schools and Universities raise educationLevel and promote educated Age III+ zones into zero-pollution Office Towers', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 2;
    solaris.residents = 45;
    solaris.population = 45;

    const bx = 36;
    const by = 52;
    for (let y = by - 4; y <= by + 4; y++) {
      for (let x = bx - 2; x <= bx + 10; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 65;
        t.structure = 'none';
        t.ownerCivId = solaris.id;
        t.zone = 'none';
      }
    }

    world.tiles[by][bx].structure = 'town_hall';
    world.tiles[by][bx].buildProgress = 100;
    for (let x = bx + 1; x <= bx + 8; x++) {
      world.tiles[by][x].structure = 'road';
      world.tiles[by][x].buildProgress = 100;
    }

    for (const [dx, tool] of [
      [1, 'civ_school'],
      [2, 'civ_academy'],
      [3, 'civ_university'],
      [4, 'civ_power'],
      [5, 'civ_park'],
    ] as const) {
      world.applyToolToTiles(tool, [{ x: bx + dx, y: by - 1 }]);
      world.tiles[by - 1][bx + dx].buildProgress = 100;
    }

    // Offices need customers and staff within reach (src/sim/desirability.ts), so give the campus a housed block.
    for (let x = bx - 2; x <= bx + 10; x++) {
      const h = world.tiles[by + 3][x];
      h.structure = 'apartment';
      h.buildProgress = 100;
      h.level = 1;
    }

    evaluateCitySystems(world);
    expect(solaris.educationLevel).toBeGreaterThanOrEqual(58);

    world.setZoneDensity(3);
    world.applyToolToTiles('zone_com', [
      { x: bx + 4, y: by + 1 },
      { x: bx + 6, y: by + 1 },
      { x: bx + 8, y: by + 1 },
    ]);

    for (let i = 0; i < 6; i++) world.stepWorldTick();

    const offices = [world.tiles[by + 1][bx + 4], world.tiles[by + 1][bx + 6], world.tiles[by + 1][bx + 8]].filter(
      (t) => t.structure === 'office_tower'
    );
    expect(offices.length).toBeGreaterThanOrEqual(1);
    expect(offices[0].pollution ?? 0).toBe(0);
  });

  it('Phase 4: Named Districts apply High-Rise Ban policies, Tech Office specializations, and round-trip across save/load', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 3;
    solaris.residents = 50;
    solaris.population = 50;

    const bx = 36;
    const by = 52;
    for (let y = by - 3; y <= by + 3; y++) {
      for (let x = bx - 2; x <= bx + 9; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 65;
        t.structure = 'none';
        t.ownerCivId = solaris.id;
        t.zone = 'none';
        t.districtId = null;
      }
    }

    world.tiles[by][bx].structure = 'town_hall';
    world.tiles[by][bx].buildProgress = 100;
    for (let x = bx + 1; x <= bx + 7; x++) {
      world.tiles[by][x].structure = 'road';
      world.tiles[by][x].buildProgress = 100;
    }
    world.applyToolToTiles('civ_power', [{ x: bx + 1, y: by - 1 }]);
    world.tiles[by - 1][bx + 1].buildProgress = 100;
    world.applyToolToTiles('civ_aqueduct', [{ x: bx + 2, y: by - 1 }]);

    const plotCoords = [
      { x: bx + 3, y: by + 1 },
      { x: bx + 5, y: by + 1 },
      { x: bx + 7, y: by + 1 },
    ];
    const painted = world.applyToolToTiles('paint_district', plotCoords);
    expect(painted.appliedCount).toBe(3);
    expect(world.districts.length).toBe(1);

    const dist = world.districts[0];
    expect(world.renameDistrict(dist.id, 'Old Town Preservation')).toBe(true);
    expect(world.toggleDistrictPolicy(dist.id, 'highRiseBan')).toBe(true);

    world.setZoneDensity(3);
    world.applyToolToTiles('zone_res', plotCoords);
    for (let i = 0; i < 6; i++) world.stepWorldTick();

    for (const c of plotCoords) {
      const pt = world.tiles[c.y][c.x];
      expect(pt.structure).not.toBe('apartment');
      expect(pt.structure === 'townhouse' || pt.structure === 'villa' || pt.structure === 'house').toBe(true);
    }

    expect(world.setDistrictSpecialization(dist.id, 'tech_office')).toBe(true);
    const restored = WorldState.deserialize(world.serialize());
    const restoredDist = restored.districts.find((d) => d.id === dist.id);
    expect(restoredDist).toBeDefined();
    expect(restoredDist!.name).toBe('Old Town Preservation');
    expect(restoredDist!.specialization).toBe('tech_office');
    expect(restoredDist!.policies.highRiseBan).toBe(true);
  });

  it('Phase 5: Daily Rush-Hour waves modulate street congestion and Delivery Vans replenish Market retailStock', () => {
    expect(getRushHourPhase(0.25).id).toBe('morning_rush');
    expect(getRushHourPhase(0.48).id).toBe('midday_freight');
    expect(getRushHourPhase(0.7).id).toBe('evening_rush');
    expect(getRushHourPhase(0.92).id).toBe('quiet_night');

    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    world.autoCycleDay = false;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;

    const bx = 36;
    const by = 52;
    for (let y = by - 2; y <= by + 2; y++) {
      for (let x = bx - 2; x <= bx + 7; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 65;
        t.structure = 'none';
        t.ownerCivId = solaris.id;
      }
    }

    world.tiles[by][bx].structure = 'town_hall';
    world.tiles[by][bx].buildProgress = 100;
    for (let x = bx + 1; x <= bx + 5; x++) {
      world.tiles[by][x].structure = 'road';
      world.tiles[by][x].buildProgress = 100;
    }
    const warehouse = world.tiles[by + 1][bx + 1];
    warehouse.structure = 'warehouse';
    warehouse.buildProgress = 100;

    const market = world.tiles[by + 1][bx + 5];
    market.structure = 'market';
    market.buildProgress = 100;
    market.retailStock = 0;

    world.dayTime = 0.25;
    evaluateCitySystems(world);
    const rushTraffic = world.tiles[by][bx + 5].trafficLoad ?? 0;

    world.dayTime = 0.92;
    evaluateCitySystems(world);
    const nightTraffic = world.tiles[by][bx + 5].trafficLoad ?? 0;
    expect(rushTraffic).toBeGreaterThan(nightTraffic);

    world.stepWorldTick();
    const van = world.units.find((u) => u.civId === solaris.id && u.role === 'delivery_van');
    expect(van).toBeDefined();

    for (let i = 0; i < 40; i++) world.stepRealtime(0.25);
    expect(market.retailStock ?? 0).toBeGreaterThan(50);
  });

  it('Phase 6: Waterfront Quays, utility-conducting Pedestrian Plazas, and 2x2 Monuments place and demolish atomically', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 3;

    const bx = 34;
    const by = 52;
    for (let y = by - 4; y <= by + 4; y++) {
      for (let x = bx - 2; x <= bx + 10; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 15;
        t.structure = 'none';
        t.ownerCivId = solaris.id;
      }
    }
    // Carve water bordering shoreline at (bx + 9, by)
    world.tiles[by][bx + 9].elevation = 0;
    world.tiles[by][bx + 9].terrain = 'water';

    // Quay must fail inland and succeed on coastline bordering water
    expect(world.applyToolToTiles('civ_quay', [{ x: bx + 2, y: by }]).appliedCount).toBe(0);
    expect(world.applyToolToTiles('civ_quay', [{ x: bx + 8, y: by }]).appliedCount).toBe(1);
    expect(world.tiles[by][bx + 8].structure).toBe('quay');

    // Pedestrian Plaza conducts Road, Water & Power from Town Hall / Aqueduct / Power Works with 0 car traffic
    world.tiles[by][bx].structure = 'town_hall';
    world.tiles[by][bx].buildProgress = 100;
    world.applyToolToTiles('civ_aqueduct', [{ x: bx, y: by - 1 }]);
    world.applyToolToTiles('civ_power', [{ x: bx + 1, y: by - 1 }]);
    world.tiles[by - 1][bx + 1].buildProgress = 100;

    world.applyToolToTiles('civ_plaza', [
      { x: bx + 1, y: by },
      { x: bx + 2, y: by },
      { x: bx + 3, y: by },
    ]);
    const plazaTile = world.tiles[by][bx + 2];
    expect(plazaTile.structure).toBe('pedestrian_street');

    const shop = world.tiles[by + 1][bx + 3];
    shop.structure = 'emporium';
    shop.buildProgress = 100;

    evaluateCitySystems(world);
    expect(plazaTile.roadConnected).toBe(true);
    expect(plazaTile.trafficLoad).toBe(0);
    expect(shop.roadConnected).toBe(true);
    expect(shop.watered).toBe(true);
    expect(shop.powered).toBe(true);

    // Modular 2x2 Grand Stadium placement & atomic 4-tile clear
    const origin = { x: bx + 5, y: by + 1 };
    const footprint = world.computeDragTiles('civ_stadium', origin, origin);
    expect(footprint.length).toBe(4);

    const beforeCivic = computeEconomyBreakdown(world, solaris).counts.civic;
    const placedStadium = world.applyToolToTiles('civ_stadium', footprint);
    expect(placedStadium.appliedCount).toBe(1);
    const afterCivic = computeEconomyBreakdown(world, solaris).counts.civic;
    expect(afterCivic - beforeCivic).toBe(1);

    for (const c of footprint) {
      const cell = world.tiles[c.y][c.x];
      expect(cell.structure).toBe('stadium');
      expect(cell.multiTileOrigin).toEqual(origin);
    }

    // Demolishing a single corner clears all 4 tiles atomically
    world.applyToolToTiles('smite_clear', [{ x: origin.x + 1, y: origin.y + 1 }]);
    for (const c of footprint) {
      expect(world.tiles[c.y][c.x].structure).toBe('none');
      expect(world.tiles[c.y][c.x].multiTileOrigin).toBeNull();
    }
  });
});

describe('Road Styles', () => {
  function prepareCleanRoadStrip(world: WorldState, startX: number, y: number, civId: number): void {
    for (let yy = y - 3; yy <= y + 3; yy++) {
      for (let xx = startX - 1; xx <= startX + 8; xx++) {
        const t = world.tiles[yy][xx];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 20;
        t.structure = 'none';
        t.roadStyle = undefined;
        t.zone = 'none';
        t.zoneDensity = 1;
        t.ownerCivId = civId;
        t.pollution = 0;
        t.landValue = 45;
      }
    }
  }

  it('enforces Era gates and places all 6 road & bridge styles with per-style resources', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = false;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 1;
    solaris.wood = 200;
    solaris.stone = 200;
    solaris.gold = 200;

    const sx = 34;
    const sy = 52;
    prepareCleanRoadStrip(world, sx, sy, solaris.id);
    world.tiles[sy][sx + 5].elevation = 0;
    world.tiles[sy][sx + 5].terrain = 'water';

    // Age I styles succeed
    world.setRoadStyle('dirt');
    expect(world.applyToolToTiles('civ_road', [{ x: sx, y: sy }]).appliedCount).toBe(1);
    expect(getEffectiveRoadStyle(world.tiles[sy][sx])).toBe('dirt');

    world.setRoadStyle('tree_avenue');
    expect(world.applyToolToTiles('civ_road', [{ x: sx + 1, y: sy }]).appliedCount).toBe(1);
    expect(world.tiles[sy][sx + 1].level).toBe(ROAD_STYLE_DEFS.tree_avenue.defaultLevel);

    world.setRoadStyle('bike_green');
    expect(world.applyToolToTiles('civ_road', [{ x: sx + 2, y: sy }]).appliedCount).toBe(1);
    expect(getEffectiveRoadStyle(world.tiles[sy][sx + 2])).toBe('bike_green');

    // Bus & Tram blocked in Age I, unlocked in Age II
    world.setRoadStyle('bus_tram');
    expect(world.applyToolToTiles('civ_road', [{ x: sx + 3, y: sy }]).appliedCount).toBe(0);
    solaris.era = 2;
    expect(world.applyToolToTiles('civ_road', [{ x: sx + 3, y: sy }]).appliedCount).toBe(1);
    expect(getEffectiveRoadStyle(world.tiles[sy][sx + 3])).toBe('bus_tram');

    // Expressway Highway blocked in Age I, unlocked in Age II (including bridge over water)
    solaris.era = 1;
    world.setRoadStyle('highway');
    expect(world.applyToolToTiles('civ_road', [{ x: sx + 4, y: sy }]).appliedCount).toBe(0);
    solaris.era = 2;
    const hwyRes = world.applyToolToTiles('civ_road', [
      { x: sx + 4, y: sy },
      { x: sx + 5, y: sy },
    ]);
    expect(hwyRes.appliedCount).toBe(2);
    expect(world.tiles[sy][sx + 4].structure).toBe('road');
    expect(getEffectiveRoadStyle(world.tiles[sy][sx + 4])).toBe('highway');
    expect(world.tiles[sy][sx + 5].structure).toBe('bridge');
    expect(getEffectiveRoadStyle(world.tiles[sy][sx + 5])).toBe('highway');
  });

  it('converts roads, bridges, and plazas in place while preserving same-style Lv.1 to Lv.4 widening', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 2;

    const sx = 34;
    const sy = 52;
    prepareCleanRoadStrip(world, sx, sy, solaris.id);
    world.tiles[sy][sx + 1].elevation = 0;
    world.tiles[sy][sx + 1].terrain = 'water';

    // Same-style Default Small Road Lv.1 -> Lv.2 -> Lv.3 widening works
    expect(world.activeRoadStyle).toBe('street');
    expect(world.applyToolToTiles('civ_road', [{ x: sx, y: sy }]).appliedCount).toBe(1);
    expect(world.tiles[sy][sx].level).toBe(1);
    expect(world.applyToolToTiles('civ_road', [{ x: sx, y: sy }]).appliedCount).toBe(1);
    expect(world.tiles[sy][sx].level).toBe(2);
    expect(world.applyToolToTiles('civ_road', [{ x: sx, y: sy }]).appliedCount).toBe(1);
    expect(world.tiles[sy][sx].level).toBe(3);
    expect(world.applyToolToTiles('civ_road', [{ x: sx, y: sy }]).appliedCount).toBe(1);
    expect(world.tiles[sy][sx].level).toBe(4);
    expect(world.applyToolToTiles('civ_road', [{ x: sx, y: sy }]).appliedCount).toBe(0);

    // Place a Small Road Bridge on (sx + 1, sy) and Pedestrian Plaza on (sx + 2, sy)
    expect(world.applyToolToTiles('civ_road', [{ x: sx + 1, y: sy }]).appliedCount).toBe(1);
    expect(getEffectiveRoadStyle(world.tiles[sy][sx + 1])).toBe('street');
    expect(world.applyToolToTiles('civ_plaza', [{ x: sx + 2, y: sy }]).appliedCount).toBe(1);
    expect(world.tiles[sy][sx + 2].structure).toBe('pedestrian_street');

    // Switch style to Expressway Highway -> converts Lv.4 Road, Bridge, and Plaza in place!
    const strip = [
      { x: sx, y: sy },
      { x: sx + 1, y: sy },
      { x: sx + 2, y: sy },
    ];
    world.setRoadStyle('highway');
    const preview = world.previewToolCost('civ_road', strip);
    expect(preview.validTiles).toBe(3);
    expect(preview.label).toContain('Convert');
    const convertRes = world.applyToolToTiles('civ_road', strip);
    expect(convertRes.appliedCount).toBe(3);
    expect(world.tiles[sy][sx].structure).toBe('road');
    expect(world.tiles[sy][sx + 1].structure).toBe('bridge');
    expect(world.tiles[sy][sx + 2].structure).toBe('road');
    for (let x = sx; x <= sx + 2; x++) {
      expect(getEffectiveRoadStyle(world.tiles[sy][x])).toBe('highway');
    }
  });

  it('applies distinct Land Value, smog, traffic, transit, unit speed, and snapshot round-trip per road style', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 3;

    const sx = 34;
    const sy = 52;
    prepareCleanRoadStrip(world, sx, sy, solaris.id);

    // Capitol + connected road + adjacent House + Apartment + Emporium + nearby Factory
    world.tiles[sy][sx].structure = 'town_hall';
    world.tiles[sy][sx].buildProgress = 100;
    const roadCoords: Coord[] = [
      { x: sx + 1, y: sy },
      { x: sx + 2, y: sy },
      { x: sx + 3, y: sy },
      { x: sx + 4, y: sy },
    ];
    world.setRoadStyle('cobble');
    world.applyToolToTiles('civ_road', roadCoords);

    const house = world.tiles[sy - 1][sx + 2];
    house.structure = 'house';
    house.buildProgress = 100;

    const apt = world.tiles[sy + 1][sx + 2];
    apt.structure = 'apartment';
    apt.buildProgress = 100;

    const emporium = world.tiles[sy - 1][sx + 3];
    emporium.structure = 'emporium';
    emporium.buildProgress = 100;

    const factory = world.tiles[sy - 1][sx + 1];
    factory.structure = 'factory';
    factory.buildProgress = 100;

    /** Roads keep their type in play, so the comparison sets each style on the strip directly. */
    const relay = (style: RoadStyle): void => {
      for (const c of roadCoords) {
        world.tiles[c.y][c.x].roadStyle = style;
        world.markTileDirty(c.x, c.y);
      }
    };

    // 1) Cobble baseline
    evaluateCitySystems(world);
    const cobbleLv = house.landValue ?? 0;
    const cobblePoll = house.pollution ?? 0;
    const cobbleTraffic = world.tiles[sy][sx + 2].trafficLoad ?? 0;

    // 2) Tree-Lined Avenue boosts Land Value and scrubs smog
    relay('tree_avenue');
    evaluateCitySystems(world);
    expect(house.landValue ?? 0).toBeGreaterThan(cobbleLv);
    expect(house.pollution ?? 0).toBeLessThan(cobblePoll);

    // 3) Bike-Lane Green Street lowers car congestion relative to Cobble
    relay('bike_green');
    evaluateCitySystems(world);
    expect(world.tiles[sy][sx + 2].trafficLoad ?? 0).toBeLessThan(cobbleTraffic);

    // 4) Bus & Streetcar Blvd boosts transit coverage and moves buses faster than Dirt roads
    relay('dirt');
    const dirtBus = world.spawnUnit({
      role: 'bus',
      civId: solaris.id,
      x: sx + 1.5,
      y: sy + 0.5,
      tx: sx + 4.5,
      ty: sy + 0.5,
      state: 'move',
      homeX: sx + 1,
      homeY: sy,
      carryType: 'none',
      carryAmount: 0,
      hp: 95,
      maxHp: 95,
      attack: 0,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });
    const dirtStartX = dirtBus.x;
    world.stepRealtime(0.2);
    const dirtStepDist = dirtBus.x - dirtStartX;

    relay('bus_tram');
    evaluateCitySystems(world);
    expect(house.transitCoverage ?? 0).toBeGreaterThanOrEqual(20);

    const tramBus = world.spawnUnit({
      role: 'bus',
      civId: solaris.id,
      x: sx + 1.5,
      y: sy + 0.5,
      tx: sx + 4.5,
      ty: sy + 0.5,
      state: 'move',
      homeX: sx + 1,
      homeY: sy,
      carryType: 'none',
      carryAmount: 0,
      hp: 95,
      maxHp: 95,
      attack: 0,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });
    const tramStartX = tramBus.x;
    world.stepRealtime(0.2);
    const tramStepDist = tramBus.x - tramStartX;
    expect(tramStepDist).toBeGreaterThan(dirtStepDist * 1.5);

    // 5) Snapshot round-trip preserves activeRoadStyle and tile roadStyle
    world.tiles[sy][sx + 5].elevation = 0;
    world.tiles[sy][sx + 5].terrain = 'water';
    world.setRoadStyle('highway');
    world.applyToolToTiles('civ_road', [{ x: sx + 5, y: sy }]);

    const restored = WorldState.deserialize(world.serialize());
    expect(restored.activeRoadStyle).toBe('highway');
    expect(getEffectiveRoadStyle(restored.tiles[sy][sx + 2])).toBe('bus_tram');
    expect(getEffectiveRoadStyle(restored.tiles[sy][sx + 5])).toBe('highway');
  });
});

describe('Small Street, Surface Rail Trains, Subways & Undo/Redo', () => {
  function clearCorridor(world: WorldState, startX: number, endX: number, y: number, civId: number): void {
    for (let yy = y - 3; yy <= y + 3; yy++) {
      for (let xx = startX - 1; xx <= endX + 1; xx++) {
        const t = world.tiles[yy][xx];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 25;
        t.structure = 'none';
        t.roadStyle = undefined;
        t.subwayTunnel = false;
        t.zone = 'none';
        t.zoneDensity = 1;
        t.ownerCivId = civId;
      }
    }
  }

  it('defaults to Small 2-Lane Road (street), widens Lv.1 to Lv.3, and converts cleanly', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = false;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 1;
    solaris.wood = 80;
    solaris.stone = 80;
    solaris.gold = 80;

    expect(world.activeRoadStyle).toBe('street');
    expect(ROAD_STYLE_DEFS.street.bridgeLabel).toBe('Concrete Girder Bridge');

    const sx = 32;
    const sy = 52;
    clearCorridor(world, sx, sx + 4, sy, solaris.id);
    world.tiles[sy][sx + 2].elevation = 0;
    world.tiles[sy][sx + 2].terrain = 'water';

    const placed = world.applyToolToTiles('civ_road', [
      { x: sx, y: sy },
      { x: sx + 1, y: sy },
      { x: sx + 2, y: sy },
    ]);
    expect(placed.appliedCount).toBe(3);
    expect(world.tiles[sy][sx].structure).toBe('road');
    expect(getEffectiveRoadStyle(world.tiles[sy][sx])).toBe('street');
    expect(world.tiles[sy][sx + 2].structure).toBe('bridge');
    expect(getEffectiveRoadStyle(world.tiles[sy][sx + 2])).toBe('street');

    // Widen same-style street Lv.1 -> Lv.2 -> Lv.3 (with Age II for Lv.3)
    expect(world.applyToolToTiles('civ_road', [{ x: sx, y: sy }]).appliedCount).toBe(1);
    expect(world.tiles[sy][sx].level).toBe(2);
    solaris.era = 2;
    expect(world.applyToolToTiles('civ_road', [{ x: sx, y: sy }]).appliedCount).toBe(1);
    expect(world.tiles[sy][sx].level).toBe(3);

    // Convert in place to Tree-Lined Avenue and back to Small 2-Lane Road
    world.setRoadStyle('tree_avenue');
    expect(world.applyToolToTiles('civ_road', [{ x: sx, y: sy }]).appliedCount).toBe(1);
    expect(getEffectiveRoadStyle(world.tiles[sy][sx])).toBe('tree_avenue');
    world.setRoadStyle('street');
    expect(world.applyToolToTiles('civ_road', [{ x: sx, y: sy }]).appliedCount).toBe(1);
    expect(getEffectiveRoadStyle(world.tiles[sy][sx])).toBe('street');
  });

  it('builds surface Rail Tracks, Bridges & Train Stations with rail-bound Trains, and underground Subway Tunnels', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 2;

    const sx = 32;
    const ry = 52;
    const sy = 49;
    clearCorridor(world, sx, sx + 10, ry, solaris.id);
    clearCorridor(world, sx, sx + 10, sy, solaris.id);

    // Carve water along both corridors at sx + 5 to test Rail Bridge + Underwater Subway Tunnel
    world.tiles[ry][sx + 5].elevation = 0;
    world.tiles[ry][sx + 5].terrain = 'water';
    world.tiles[sy][sx + 5].elevation = 0;
    world.tiles[sy][sx + 5].terrain = 'water';

    // Surface surface house over future subway path to verify non-destructive boring
    const overHouse = world.tiles[sy][sx + 3];
    overHouse.structure = 'house';
    overHouse.buildProgress = 100;

    // 1) Surface Rail Line: 2 Train Stations linked across Rail Tracks & Steel Rail Bridge
    expect(world.applyToolToTiles('civ_train_station', [{ x: sx + 1, y: ry }]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_train_station', [{ x: sx + 8, y: ry }]).appliedCount).toBe(1);
    world.tiles[ry][sx + 1].buildProgress = 100;
    world.tiles[ry][sx + 8].buildProgress = 100;

    const railCoords: Coord[] = [];
    for (let x = sx + 2; x <= sx + 7; x++) railCoords.push({ x, y: ry });
    expect(world.applyToolToTiles('civ_rail', railCoords).appliedCount).toBe(6);
    expect(world.tiles[ry][sx + 3].structure).toBe('rail_track');
    expect(world.tiles[ry][sx + 5].structure).toBe('rail_bridge');

    // 2) Underground Subway Line (Age III+) beneath house and water
    expect(world.applyToolToTiles('civ_metro', [{ x: sx + 1, y: sy }]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_metro', [{ x: sx + 8, y: sy }]).appliedCount).toBe(1);
    world.tiles[sy][sx + 1].buildProgress = 100;
    world.tiles[sy][sx + 8].buildProgress = 100;

    const tunnelCoords: Coord[] = [];
    for (let x = sx + 2; x <= sx + 7; x++) tunnelCoords.push({ x, y: sy });
    expect(world.applyToolToTiles('civ_subway', tunnelCoords).appliedCount).toBe(6);
    expect(overHouse.structure).toBe('house');
    expect(overHouse.subwayTunnel).toBe(true);
    expect(world.tiles[sy][sx + 5].subwayTunnel).toBe(true);

    evaluateCitySystems(world);
    const railLine = world.transitLines.find((l) => l.civId === solaris.id && l.mode === 'rail');
    const metroLine = world.transitLines.find((l) => l.civId === solaris.id && l.mode === 'metro');
    expect(railLine).toBeDefined();
    expect(railLine?.path?.length ?? 0).toBe(8);
    expect(metroLine).toBeDefined();
    expect(metroLine?.path?.length ?? 0).toBe(8);

    // 3) stepWorldTick spawns a Train and moves strictly along rail tiles across the bridge
    world.stepWorldTick();
    const train = world.units.find((u) => u.civId === solaris.id && u.role === 'train');
    expect(train).toBeDefined();
    const startX = train!.x;
    for (let i = 0; i < 16; i++) {
      world.stepRealtime(0.2);
      const curTile = world.tiles[Math.floor(train!.y)][Math.floor(train!.x)];
      expect(isRailTile(curTile)).toBe(true);
    }
    expect(Math.hypot(train!.x - startX, 0)).toBeGreaterThan(1.0);

    // 4) Save/load round-trip preserves rail_bridge, train_station, and subwayTunnel
    const restored = WorldState.deserialize(world.serialize());
    expect(restored.tiles[ry][sx + 5].structure).toBe('rail_bridge');
    expect(restored.tiles[ry][sx + 8].structure).toBe('train_station');
    expect(restored.tiles[sy][sx + 3].structure).toBe('house');
    expect(restored.tiles[sy][sx + 3].subwayTunnel).toBe(true);
  });

  it('supports multi-step Undo and Redo across roads, tunnels, and demolition including resources', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = false;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 2;
    solaris.wood = 100;
    solaris.stone = 100;
    solaris.gold = 100;

    const sx = 34;
    const sy = 52;
    clearCorridor(world, sx, sx + 5, sy, solaris.id);

    expect(world.canUndo()).toBe(false);
    expect(world.canRedo()).toBe(false);

    // Step 1: Build 3 Small Roads
    expect(
      world.applyToolToTiles('civ_road', [
        { x: sx, y: sy },
        { x: sx + 1, y: sy },
        { x: sx + 2, y: sy },
      ]).appliedCount
    ).toBe(3);
    const postRoadWood = solaris.wood;
    const postRoadStone = solaris.stone;
    expect(postRoadWood).toBeLessThan(100);
    expect(world.canUndo()).toBe(true);

    // Step 2: Bore 3 Subway Tunnels underneath
    expect(
      world.applyToolToTiles('civ_subway', [
        { x: sx, y: sy },
        { x: sx + 1, y: sy },
        { x: sx + 2, y: sy },
      ]).appliedCount
    ).toBe(3);
    expect(world.tiles[sy][sx + 1].subwayTunnel).toBe(true);
    expect(solaris.gold).toBeLessThan(100);

    // Step 3: Demolish middle road tile
    expect(world.applyToolToTiles('smite_clear', [{ x: sx + 1, y: sy }]).appliedCount).toBe(1);
    expect(world.tiles[sy][sx + 1].structure).toBe('none');

    // Undo Step 3 -> road restored
    expect(world.undo().restored).toBe(true);
    expect(world.tiles[sy][sx + 1].structure).toBe('road');
    expect(world.canRedo()).toBe(true);

    // Undo Step 2 -> subway tunnels removed & Step 1 resources restored
    expect(world.undo().restored).toBe(true);
    expect(Boolean(world.tiles[sy][sx + 1].subwayTunnel)).toBe(false);
    expect(world.getChosenCiv().wood).toBe(postRoadWood);
    expect(world.getChosenCiv().stone).toBe(postRoadStone);
    expect(world.getChosenCiv().gold).toBe(100);

    // Undo Step 1 -> all roads removed & exact 100/100/100 resources restored
    expect(world.undo().restored).toBe(true);
    expect(world.tiles[sy][sx].structure).toBe('none');
    expect(world.getChosenCiv().wood).toBe(100);
    expect(world.getChosenCiv().stone).toBe(100);
    expect(world.getChosenCiv().gold).toBe(100);
    expect(world.canUndo()).toBe(false);

    // Redo Step 1 & Step 2 -> roads and subway tunnels restored
    expect(world.redo().restored).toBe(true);
    expect(world.tiles[sy][sx].structure).toBe('road');
    expect(world.redo().restored).toBe(true);
    expect(world.tiles[sy][sx + 1].subwayTunnel).toBe(true);
  });

  it('places Sidewalk Subway Stations on every kind of road, preserves road styles, links tunnels, and clears station before road', async () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 3;

    const sx = 30;
    const sy = 52;
    clearCorridor(world, sx, sx + ROAD_STYLE_ORDER.length + 3, sy, solaris.id);

    // 1) Build every kind of road + a pedestrian plaza, and place a Sidewalk Subway Station on each!
    ROAD_STYLE_ORDER.forEach((style, idx) => {
      const tx = sx + idx;
      world.setRoadStyle(style);
      expect(world.applyToolToTiles('civ_road', [{ x: tx, y: sy }]).appliedCount).toBe(1);
      expect(world.previewToolCost('civ_metro', [{ x: tx, y: sy }]).label).toBe('Sidewalk Subway Stn');
      expect(world.applyToolToTiles('civ_metro', [{ x: tx, y: sy }]).appliedCount).toBe(1);

      const tile = world.tiles[sy][tx];
      expect(tile.structure).toBe('road');
      expect(getEffectiveRoadStyle(tile)).toBe(style);
      expect(tile.hasSubwayStation).toBe(true);
      expect(tile.subwayTunnel).toBe(true);

      // Re-clicking same road with civ_metro is blocked (no duplicate station)
      expect(world.applyToolToTiles('civ_metro', [{ x: tx, y: sy }]).appliedCount).toBe(0);
    });

    const plazaX = sx + ROAD_STYLE_ORDER.length;
    expect(world.applyToolToTiles('civ_plaza', [{ x: plazaX, y: sy }]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_metro', [{ x: plazaX, y: sy }]).appliedCount).toBe(1);
    expect(world.tiles[sy][plazaX].structure).toBe('pedestrian_street');
    expect(world.tiles[sy][plazaX].hasSubwayStation).toBe(true);

    await new Promise<void>((r) => setTimeout(r, 0));
    // 2) Converting road style in place keeps sidewalk Subway Station intact
    const builtAs = getEffectiveRoadStyle(world.tiles[sy][sx]);
    const targetStyle: RoadStyle = builtAs === 'bus_tram' ? 'street' : 'bus_tram';
    world.setRoadStyle(targetStyle);
    expect(world.applyToolToTiles('civ_road', [{ x: sx, y: sy }]).appliedCount).toBe(1);
    expect(getEffectiveRoadStyle(world.tiles[sy][sx])).toBe(targetStyle);
    expect(world.tiles[sy][sx].hasSubwayStation).toBe(true);

    // 3) Sidewalk subway stations connect via Subway Tunnel and lower nearby congestion
    world.tiles[sy][sx - 1].structure = 'town_hall';
    world.tiles[sy][sx - 1].buildProgress = 100;
    const adjHouse = world.tiles[sy - 1][sx + 1];
    adjHouse.structure = 'house';
    adjHouse.buildProgress = 100;
    evaluateCitySystems(world);
    const metroLine = world.transitLines.find(
      (l) => l.civId === solaris.id && l.mode === 'metro' && l.from.x === sx && l.from.y === sy
    );
    expect(metroLine).toBeDefined();
    expect(adjHouse.transitCoverage ?? 0).toBeGreaterThanOrEqual(40);

    // 4) One Clear removes the road together with its Sidewalk Subway Station (it used to take two clicks)
    expect(world.applyToolToTiles('smite_clear', [{ x: sx + 1, y: sy }]).appliedCount).toBe(1);
    expect(world.tiles[sy][sx + 1].structure).toBe('none');
    expect(world.tiles[sy][sx + 1].hasSubwayStation).toBe(false);
    expect(world.undo().restored).toBe(true);
    expect(world.tiles[sy][sx + 1].structure).toBe('road');

    // 5) Snapshot round-trip preserves hasSubwayStation
    const restored = WorldState.deserialize(world.serialize());
    expect(restored.tiles[sy][sx].structure).toBe('road');
    expect(restored.tiles[sy][sx].hasSubwayStation).toBe(true);
    expect(restored.tiles[sy][plazaX].hasSubwayStation).toBe(true);
  });
});

describe('Multi-Tile 1x1, Long (2x1 / 1x3), 2x2 & 3x3 Buildings', () => {
  it('supports dragged 1x1, 2x1, 1x3, 2x2, and 3x3 footprints, utility sharing, atomic clear, Undo/Redo, and snapshots', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 3;

    const px = 24;
    const py = 44;
    for (let y = py; y <= py + 6; y++) {
      for (let x = px; x <= px + 14; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.zone = 'none';
        t.zoneDensity = 1;
        t.hasSubwayStation = false;
        t.subwayTunnel = false;
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.ownerCivId = solaris.id;
      }
    }

    // Build utility corridor road + Aqueduct + Power Works along y = py
    const roadTiles = world.computeDragTiles('civ_road', { x: px, y: py }, { x: px + 13, y: py });
    expect(world.applyToolToTiles('civ_road', roadTiles).appliedCount).toBe(14);
    expect(world.applyToolToTiles('civ_aqueduct', [{ x: px, y: py + 1 }]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_power', [{ x: px + 1, y: py + 1 }]).appliedCount).toBe(1);

    // 1x1 Shrine at (px+2, py+1)
    expect(world.applyToolToTiles('civ_shrine', [{ x: px + 2, y: py + 1 }]).appliedCount).toBe(1);
    const shrine = world.tiles[py + 1][px + 2];
    expect(isMultiTile(shrine)).toBe(false);
    expect(getMultiTileSize(shrine)).toEqual({ w: 1, h: 1 });

    // Long 2x1 Market at (px+3..px+4, py+1)
    const mktDrag = world.computeDragTiles('civ_market', { x: px + 3, y: py + 1 }, { x: px + 4, y: py + 1 });
    expect(mktDrag.length).toBe(2);
    expect(world.previewToolCost('civ_market', mktDrag).validTiles).toBe(2);
    expect(world.applyToolToTiles('civ_market', mktDrag).appliedCount).toBe(1);
    expect(world.tiles[py + 1][px + 3].structure).toBe('market');
    expect(world.tiles[py + 1][px + 4].structure).toBe('market');
    expect(isMultiTile(world.tiles[py + 1][px + 4])).toBe(true);
    expect(getMultiTileSize(world.tiles[py + 1][px + 4])).toEqual({ w: 2, h: 1 });
    expect(world.tiles[py + 1][px + 4].multiTileOrigin).toEqual({ x: px + 3, y: py + 1 });

    // Long 1x3 Train Station at (px+6, py+1..py+3)
    const stnDrag = world.computeDragTiles('civ_train_station', { x: px + 6, y: py + 1 }, { x: px + 6, y: py + 3 });
    expect(stnDrag.length).toBe(3);
    expect(world.applyToolToTiles('civ_train_station', stnDrag).appliedCount).toBe(1);
    expect(world.tiles[py + 1][px + 6].structure).toBe('train_station');
    expect(world.tiles[py + 3][px + 6].structure).toBe('train_station');
    expect(getMultiTileSize(world.tiles[py + 3][px + 6])).toEqual({ w: 1, h: 3 });
    expect(world.tiles[py + 3][px + 6].multiTileOrigin).toEqual({ x: px + 6, y: py + 1 });

    // 2x2 Park at (px+7..px+8, py+1..py+2)
    const parkDrag = world.computeDragTiles('civ_park', { x: px + 7, y: py + 1 }, { x: px + 8, y: py + 2 });
    expect(parkDrag.length).toBe(4);
    expect(world.applyToolToTiles('civ_park', parkDrag).appliedCount).toBe(1);
    expect(getMultiTileSize(world.tiles[py + 2][px + 8])).toEqual({ w: 2, h: 2 });

    // Big 3x3 Office Tower at (px+10..px+12, py+1..py+3) — only top edge touches road at y=py
    const offDrag = world.computeDragTiles('civ_office', { x: px + 10, y: py + 1 }, { x: px + 12, y: py + 3 });
    expect(offDrag.length).toBe(9);
    expect(world.previewToolCost('civ_office', offDrag).validTiles).toBe(9);
    expect(world.applyToolToTiles('civ_office', offDrag).appliedCount).toBe(1);

    for (let dy = 1; dy <= 3; dy++) {
      for (let dx = 10; dx <= 12; dx++) {
        const cell = world.tiles[py + dy][px + dx];
        expect(cell.structure).toBe('office_tower');
        expect(isMultiTile(cell)).toBe(true);
        expect(getMultiTileSize(cell)).toEqual({ w: 3, h: 3 });
        expect(cell.multiTileOrigin).toEqual({ x: px + 10, y: py + 1 });
      }
    }

    // Road, water, and power conduct across the entire 3x3 footprint down to far corner (px+12, py+3)
    world.tiles[py + 1][px + 1].buildProgress = 100;
    world.tiles[py + 1][px + 10].buildProgress = 100;
    evaluateCitySystems(world);
    const farCorner = world.tiles[py + 3][px + 12];
    expect(farCorner.roadConnected).toBe(true);
    expect(farCorner.watered).toBe(true);
    expect(farCorner.powered).toBe(true);

    // Atomic smite_clear on middle tile demolishes all 9 cells and clears multiTileSize/Origin
    expect(world.applyToolToTiles('smite_clear', [{ x: px + 11, y: py + 2 }]).appliedCount).toBeGreaterThanOrEqual(1);
    for (let dy = 1; dy <= 3; dy++) {
      for (let dx = 10; dx <= 12; dx++) {
        const cell = world.tiles[py + dy][px + dx];
        expect(cell.structure).toBe('none');
        expect(cell.multiTileOrigin).toBeNull();
        expect(cell.multiTileSize).toBeNull();
      }
    }

    // Undo restores all 9 cells of the 3x3 Office Tower
    expect(world.undo().restored).toBe(true);
    expect(world.tiles[py + 3][px + 12].structure).toBe('office_tower');
    expect(getMultiTileSize(world.tiles[py + 3][px + 12])).toEqual({ w: 3, h: 3 });

    // Redo clears it again, then Undo brings it back for snapshot round-trip
    expect(world.redo().restored).toBe(true);
    expect(world.tiles[py + 3][px + 12].structure).toBe('none');
    expect(world.undo().restored).toBe(true);

    const restored = WorldState.deserialize(world.serialize());
    expect(getMultiTileSize(restored.tiles[py + 1][px + 4])).toEqual({ w: 2, h: 1 });
    expect(getMultiTileSize(restored.tiles[py + 3][px + 6])).toEqual({ w: 1, h: 3 });
    expect(getMultiTileSize(restored.tiles[py + 2][px + 8])).toEqual({ w: 2, h: 2 });
    expect(getMultiTileSize(restored.tiles[py + 3][px + 12])).toEqual({ w: 3, h: 3 });
  });

  it('merges contiguous serviced RCI zones into multi-tile complexes during civAi growth', async () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = true;
    solaris.era = 3;

    const zx = 25;
    const zy = 50;
    for (let y = zy - 1; y <= zy + 5; y++) {
      for (let x = zx - 1; x <= zx + 6; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.zone = 'none';
        t.zoneDensity = 1;
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.ownerCivId = solaris.id;
      }
    }

    const roadTiles = world.computeDragTiles('civ_road', { x: zx, y: zy }, { x: zx + 5, y: zy });
    world.applyToolToTiles('civ_road', roadTiles);
    world.applyToolToTiles('civ_aqueduct', [{ x: zx, y: zy + 1 }]);
    world.applyToolToTiles('civ_power', [{ x: zx + 1, y: zy + 1 }]);

    const padCoords: Coord[] = [];
    for (let y = zy + 1; y <= zy + 3; y++) {
      for (let x = zx + 2; x <= zx + 4; x++) {
        const t = world.tiles[y][x];
        t.zone = 'residential';
        t.zoneDensity = 3;
        t.ownerCivId = solaris.id;
        padCoords.push({ x, y });
      }
    }
    // Dense housing only goes up where the market supports it (src/sim/desirability.ts): jobs, police and a
    // hospital within reach, not just pipes and power.
    const civicRow: [number, StructureType][] = [
      [zx - 1, 'office_tower'], [zx, 'office_tower'], [zx + 1, 'office_tower'], [zx + 2, 'office_tower'],
      [zx + 3, 'office_tower'], [zx + 5, 'police_station'], [zx + 6, 'hospital'],
    ];
    for (const [x, st] of civicRow) {
      const t = world.tiles[zy + 5][x];
      t.structure = st;
      t.buildProgress = 100;
      t.level = 1;
    }

    for (let i = 0; i < 18; i++) {
      world.stepWorldTick();
      if (i % 6 === 5) await new Promise<void>((r) => setTimeout(r, 0));
    }

    const builtMulti = padCoords
      .map((c) => world.tiles[c.y][c.x])
      .filter((t) => isMultiTile(t));
    expect(builtMulti.length).toBeGreaterThanOrEqual(2);
    const rep = builtMulti[0];
    const sz = getMultiTileSize(rep);
    expect(sz.w * sz.h).toBeGreaterThanOrEqual(2);
    const ox = rep.multiTileOrigin!.x;
    const oy = rep.multiTileOrigin!.y;
    for (let dy = 0; dy < sz.h; dy++) {
      for (let dx = 0; dx < sz.w; dx++) {
        const sib = world.tiles[oy + dy][ox + dx];
        expect(sib.structure).toBe(rep.structure);
        expect(sib.buildProgress).toBe(rep.buildProgress);
      }
    }
  });
});

describe('Aqueducts Over Roads, Age IV+ Water Pipes & Full-Block Road Connectivity', () => {
  it('allows dragging Aqueducts across roads/plazas/bridges/rail and roads across Aqueducts, with Undo/Redo & Save/Load', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 2;

    const sx = 24;
    const sy = 50;
    for (let y = sy - 3; y <= sy + 5; y++) {
      for (let x = sx - 2; x <= sx + 12; x++) {
        const t = world.tiles[y][x];
        t.elevation = x === sx + 3 ? 0 : 1;
        t.terrain = x === sx + 3 ? 'water' : 'grass';
        t.moisture = 15;
        t.structure = 'none';
        t.zone = 'none';
        t.hasSubwayStation = false;
        t.subwayTunnel = false;
        t.waterPipe = false;
        t.ownerCivId = solaris.id;
      }
    }

    // Build dry road, bridge over water, pedestrian plaza, and surface rail track along row sy
    world.applyToolToTiles('civ_road', [
      { x: sx + 1, y: sy },
      { x: sx + 2, y: sy },
      { x: sx + 3, y: sy },
    ]);
    world.applyToolToTiles('civ_plaza', [{ x: sx + 4, y: sy }]);
    world.applyToolToTiles('civ_rail', [{ x: sx + 5, y: sy }]);

    expect(world.tiles[sy][sx + 2].structure).toBe('road');
    expect(world.tiles[sy][sx + 3].structure).toBe('bridge');
    expect(world.tiles[sy][sx + 4].structure).toBe('pedestrian_street');
    expect(world.tiles[sy][sx + 5].structure).toBe('rail_track');

    // Drag civ_aqueduct from (sx, sy) to (sx + 6, sy) straight over open land + road + bridge + plaza + rail!
    const aqLine = world.computeDragTiles('civ_aqueduct', { x: sx, y: sy }, { x: sx + 6, y: sy });
    expect(aqLine.length).toBe(7);
    expect(world.previewToolCost('civ_aqueduct', aqLine).validTiles).toBe(7);
    expect(world.applyToolToTiles('civ_aqueduct', aqLine).appliedCount).toBe(7);

    // Underlying structures remain intact with waterPipe = true
    expect(world.tiles[sy][sx].structure).toBe('aqueduct');
    expect(world.tiles[sy][sx].waterPipe).toBe(true);
    expect(world.tiles[sy][sx + 2].structure).toBe('road');
    expect(world.tiles[sy][sx + 2].waterPipe).toBe(true);
    expect(world.tiles[sy][sx + 3].structure).toBe('bridge');
    expect(world.tiles[sy][sx + 3].waterPipe).toBe(true);
    expect(world.tiles[sy][sx + 4].structure).toBe('pedestrian_street');
    expect(world.tiles[sy][sx + 4].waterPipe).toBe(true);
    expect(world.tiles[sy][sx + 5].structure).toBe('rail_track');
    expect(world.tiles[sy][sx + 5].waterPipe).toBe(true);
    expect(hasWaterConduit(world.tiles[sy][sx + 2])).toBe(true);

    // Conversely, placing a Road directly across an existing standalone Aqueduct keeps waterPipe = true
    world.applyToolToTiles('civ_aqueduct', [{ x: sx, y: sy + 2 }]);
    expect(world.tiles[sy + 2][sx].structure).toBe('aqueduct');
    expect(world.applyToolToTiles('civ_road', [{ x: sx, y: sy + 2 }]).appliedCount).toBe(1);
    expect(world.tiles[sy + 2][sx].structure).toBe('road');
    expect(world.tiles[sy + 2][sx].waterPipe).toBe(true);

    // Clear removes waterPipe from road FIRST, leaving road intact until second Clear
    expect(world.applyToolToTiles('smite_clear', [{ x: sx + 2, y: sy }]).appliedCount).toBe(1);
    expect(world.tiles[sy][sx + 2].structure).toBe('road');
    expect(world.tiles[sy][sx + 2].waterPipe).toBe(false);
    expect(world.undo().restored).toBe(true);
    expect(world.tiles[sy][sx + 2].waterPipe).toBe(true);
    expect(world.redo().restored).toBe(true);
    expect(world.tiles[sy][sx + 2].waterPipe).toBe(false);
    expect(world.undo().restored).toBe(true);

    // Snapshot round-trip preserves waterPipe
    const restored = WorldState.deserialize(world.serialize());
    expect(restored.tiles[sy][sx + 2].structure).toBe('road');
    expect(restored.tiles[sy][sx + 2].waterPipe).toBe(true);
    expect(restored.tiles[sy][sx + 5].structure).toBe('rail_track');
    expect(restored.tiles[sy][sx + 5].waterPipe).toBe(true);
  });

  it('evolves aqueducts into Age IV+ Water Pipes & supports zoning over buried pipes, plus full road & whole-block connectivity', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 2;

    const px = 12;
    const py = 46;
    for (let y = py - 3; y <= py + 8; y++) {
      for (let x = px - 2; x <= px + 40; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 15;
        t.structure = 'none';
        t.zone = 'none';
        t.zoneDensity = 1;
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.waterPipe = false;
        t.ownerCivId = solaris.id;
      }
    }

    // 1) Long connected road (38 tiles) with Town Hall at px, Aqueduct + Power Works at px+1
    world.tiles[py][px].structure = 'town_hall';
    world.tiles[py][px].buildProgress = 100;
    const longRoad = world.computeDragTiles('civ_road', { x: px + 1, y: py }, { x: px + 38, y: py });
    world.applyToolToTiles('civ_road', longRoad);
    world.applyToolToTiles('civ_aqueduct', [{ x: px + 1, y: py }]); // over the road itself!
    world.applyToolToTiles('civ_aqueduct', [{ x: px + 3, y: py - 2 }]); // standalone tile for Era upgrade check
    world.applyToolToTiles('civ_power', [{ x: px + 2, y: py - 1 }]);
    world.tiles[py - 1][px + 2].buildProgress = 100;

    // 2) Contiguous 4x5 city block (px+33..px+36, py+1..py+5) touching road ONLY at row py+1
    for (let y = py + 1; y <= py + 5; y++) {
      for (let x = px + 33; x <= px + 36; x++) {
        const cell = world.tiles[y][x];
        cell.zone = 'residential';
        cell.zoneDensity = 2;
        cell.ownerCivId = solaris.id;
      }
    }
    const frontHouse = world.tiles[py + 1][px + 34];
    frontHouse.structure = 'house';
    frontHouse.buildProgress = 100;

    // Deepest south tile (5 tiles away from the road at y=py) + neighbor townhouse inside the same block
    const deepHouse = world.tiles[py + 5][px + 35];
    deepHouse.structure = 'townhouse';
    deepHouse.buildProgress = 100;

    // Truly isolated unroaded control house surrounded by unzoned empty wilderness grass at (px+20, py+6)
    const isolatedHouse = world.tiles[py + 6][px + 20];
    isolatedHouse.ownerCivId = solaris.id;
    isolatedHouse.structure = 'house';
    isolatedHouse.buildProgress = 100;

    evaluateCitySystems(world);

    // Water & Power conducted 35+ tiles down the road -> deepHouse 5 tiles deep in the contiguous block is 100% connected!
    expect(world.tiles[py][px + 38].watered).toBe(true);
    expect(world.tiles[py][px + 38].powered).toBe(true);
    expect(deepHouse.roadConnected).toBe(true);
    expect(deepHouse.watered).toBe(true);
    expect(deepHouse.powered).toBe(true);
    expect(deepHouse.missingUtility).toBe('none');
    expect(diagnoseTileUpgrade(world, deepHouse)?.hasRoad).toBe(true);

    // Control isolated house in open grass remains disconnected from road network
    expect(isolatedHouse.roadConnected).toBe(false);
    expect(isolatedHouse.missingUtility).toBe('road');

    // 3) Advance Era to Age IV -> aqueducts evolve to modern Water Pipes, and zoning over Age IV pipe converts to buildable zone while preserving waterPipe = true
    solaris.knowledge = 9999;
    solaris.population = 999;
    checkAndAdvanceEra(world, solaris); // II -> III
    expect(solaris.era).toBe(3);
    expect(isWaterPipeEra(solaris.era)).toBe(true);
    expect(world.tiles[py - 2][px + 3].structureEra).toBe(3);
    expect(world.tiles[py][px + 1].structureEra).toBe(3);
    expect(world.previewToolCost('civ_aqueduct', [{ x: px + 6, y: py }]).label).toBe('1 Water Pipe(s)');

    expect(world.applyToolToTiles('zone_res', [{ x: px + 3, y: py - 2 }]).appliedCount).toBe(1);
    const evolvedPipeTile = world.tiles[py - 2][px + 3];
    expect(evolvedPipeTile.structure).toBe('none');
    expect(evolvedPipeTile.zone).toBe('residential');
    expect(evolvedPipeTile.waterPipe).toBe(true);
  });
});

describe('192x192 Larger Maps, Street Architecture, Route Query, Landmarks & Ferries', () => {
  it('seamlessly expands legacy 84x84 saved snapshots into 192x192 centered worlds', () => {
    const base = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const snap = base.toSnapshot();
    const oldSize = 84;
    const cropOffset = Math.floor((MAP_SIZE - oldSize) / 2); // 22

    // Build a synthetic 84x84 snapshot with a city hall & 2x2 building at (10, 12)
    const legacyTiles = Array.from({ length: oldSize }, (_, oy) =>
      Array.from({ length: oldSize }, (_, ox) => ({
        ...snap.tiles[oy][ox],
        x: ox,
        y: oy,
        structure: 'none' as StructureType,
        ownerCivId: null as number | null,
        multiTileOrigin: null as Coord | null,
        multiTileSize: null as { w: number; h: number } | null,
      }))
    );
    legacyTiles[12][10].elevation = 1;
    legacyTiles[12][10].terrain = 'grass';
    legacyTiles[12][10].structure = 'town_hall';
    legacyTiles[12][10].ownerCivId = 1;
    legacyTiles[12][10].buildProgress = 100;

    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const cell = legacyTiles[14 + dy][10 + dx];
        cell.elevation = 1;
        cell.terrain = 'grass';
        cell.structure = 'apartment';
        cell.ownerCivId = 1;
        cell.buildProgress = 100;
        cell.multiTileOrigin = { x: 10, y: 14 };
        cell.multiTileSize = { w: 2, h: 2 };
      }
    }

    const legacySnap = {
      ...snap,
      worldName: 'Legacy 84 Save',
      tiles: legacyTiles,
      civs: snap.civs.map((c, idx) => ({
        ...c,
        capital: idx === 0 ? { x: 10, y: 12 } : { x: 60, y: 60 },
        cities: idx === 0 ? [{ x: 10, y: 12 }] : [{ x: 60, y: 60 }],
      })),
      units: [
        {
          ...snap.units[0],
          civId: 1,
          x: 10.5,
          y: 12.5,
          tx: 10.5,
          ty: 12.5,
          homeX: 10,
          homeY: 12,
        },
      ],
    };
    // Ensure rival capitals exist so civs stay valid
    legacyTiles[60][60].elevation = 1;
    legacyTiles[60][60].terrain = 'grass';
    legacyTiles[60][60].structure = 'town_hall';
    legacyTiles[60][60].ownerCivId = 2;
    legacyTiles[60][60].buildProgress = 100;

    const restored = WorldState.deserialize(JSON.stringify(legacySnap));
    expect(restored.tiles.length).toBe(MAP_SIZE);
    expect(restored.tiles[0].length).toBe(MAP_SIZE);
    expect(restored.tiles[12 + cropOffset][10 + cropOffset].structure).toBe('town_hall');
    expect(restored.getChosenCiv().capital).toEqual({ x: 10 + cropOffset, y: 12 + cropOffset });
    const migratedApt = restored.tiles[14 + cropOffset][10 + cropOffset];
    expect(migratedApt.structure).toBe('apartment');
    expect(migratedApt.multiTileOrigin).toEqual({ x: 10 + cropOffset, y: 14 + cropOffset });
    expect(restored.chronicle[0]?.text).toContain(`Expanded "Legacy 84 Save" from 84×84 onto a vast ${MAP_SIZE}×${MAP_SIZE} frontier!`);
  });

  it('seamlessly expands legacy 128x128 saved snapshots into 256x256 centered worlds', () => {
    const base = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const snap = base.toSnapshot();
    const oldSize = 128;
    const cropOffset = Math.floor((MAP_SIZE - oldSize) / 2); // 32

    const legacyTiles = Array.from({ length: oldSize }, (_, oy) =>
      Array.from({ length: oldSize }, (_, ox) => ({
        ...snap.tiles[oy][ox],
        x: ox,
        y: oy,
        structure: 'none' as StructureType,
        ownerCivId: null as number | null,
        multiTileOrigin: null as Coord | null,
        multiTileSize: null as { w: number; h: number } | null,
      }))
    );
    legacyTiles[50][40].elevation = 1;
    legacyTiles[50][40].terrain = 'grass';
    legacyTiles[50][40].structure = 'town_hall';
    legacyTiles[50][40].ownerCivId = 1;
    legacyTiles[50][40].buildProgress = 100;
    legacyTiles[90][90].elevation = 1;
    legacyTiles[90][90].terrain = 'grass';
    legacyTiles[90][90].structure = 'town_hall';
    legacyTiles[90][90].ownerCivId = 2;
    legacyTiles[90][90].buildProgress = 100;

    const legacySnap = {
      ...snap,
      worldName: 'Legacy 128 Save',
      tiles: legacyTiles,
      civs: snap.civs.map((c, idx) => ({
        ...c,
        capital: idx === 0 ? { x: 40, y: 50 } : { x: 90, y: 90 },
        cities: idx === 0 ? [{ x: 40, y: 50 }] : [{ x: 90, y: 90 }],
      })),
    };

    const restored = WorldState.deserialize(JSON.stringify(legacySnap));
    expect(restored.tiles.length).toBe(MAP_SIZE);
    expect(restored.tiles[0].length).toBe(MAP_SIZE);
    expect(restored.tiles[50 + cropOffset][40 + cropOffset].structure).toBe('town_hall');
    expect(restored.getChosenCiv().capital).toEqual({ x: 40 + cropOffset, y: 50 + cropOffset });
    expect(restored.chronicle[0]?.text).toContain(`Expanded "Legacy 128 Save" from 128×128 onto a vast ${MAP_SIZE}×${MAP_SIZE} frontier!`);
  });

  it('traces commuter/freight/transit Route Query links', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const solaris = world.getChosenCiv();
    const cap = solaris.capital!;

    // Starter house near Solaris capital should trace commute, shop, and civic links
    const starterHouse = world.tiles[cap.y - 1][cap.x - 1];
    expect(starterHouse.structure).toBe('house');
    const links = computeRouteQueryLinks(world, starterHouse);
    expect(links.length).toBeGreaterThanOrEqual(3);
    expect(links.some((l) => l.category === 'commute')).toBe(true);
    expect(links.some((l) => l.category === 'retail' || l.category === 'civic')).toBe(true);
  });

  it('supports Historic Preservation Lock, Milestone Reward Landmarks, Budget Sliders & History Charts', async () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    let solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.wood = 900;
    solaris.stone = 900;
    solaris.gold = 900;

    const cap = solaris.capital!;
    const house = world.tiles[cap.y - 1][cap.x - 1];
    house.zone = 'residential';
    house.zoneDensity = 3; // High density normally triggers upgrade to apartment!
    evaluateCitySystems(world);
    const lvBefore = house.landValue ?? 40;

    // 1) Lock Historic Preservation -> +6 Land Value, Undo/Redo, and blocks RCI redevelopment
    expect(world.toggleTileHistoric(house.x, house.y)).toBe(true);
    expect(house.historic).toBe(true);
    expect(house.landValue).toBeGreaterThanOrEqual(lvBefore + 5);

    expect(world.undo().restored).toBe(true);
    expect(world.tiles[house.y][house.x].historic).toBe(false);
    expect(world.redo().restored).toBe(true);
    expect(world.tiles[house.y][house.x].historic).toBe(true);
    solaris = world.getChosenCiv();

    // Advance era & run ticks: historic cottage stays a cottage and preserves its Era!
    solaris.era = 2;
    for (let i = 0; i < 4; i++) {
      world.stepWorldTick();
    }
    expect(world.tiles[house.y][house.x].structure).toBe('house');
    expect(world.tiles[house.y][house.x].structureEra).toBe(1);

    // 2) Milestone Reward Landmark unlock gates & Stock Exchange +18% gold boost
    solaris.residents = 50;
    solaris.population = 50;
    expect(getLandmarkUnlockStatus(world, solaris, 'mayors_manor').unlocked).toBe(false);
    solaris.residents = 90;
    solaris.population = 90;
    expect(getLandmarkUnlockStatus(world, solaris, 'mayors_manor').unlocked).toBe(true);

    const spotManor = findEmptyLandNear(world, cap, solaris.id)!;
    const manorRes = world.applyToolToTiles('civ_manor', [spotManor]);
    expect(manorRes.appliedCount).toBe(1);
    expect(world.effects.some((fx) => fx.type === 'fireworks')).toBe(true);
    // Unique per civ: second manor blocked
    const spot2 = findEmptyLandNear(world, cap, solaris.id)!;
    expect(world.applyToolToTiles('civ_manor', [spot2]).appliedCount).toBe(0);

    // Royal Stock Exchange boosts commercial/tax gold
    expect(getLandmarkUnlockStatus(world, solaris, 'stock_exchange').unlocked).toBe(true);
    const goldRateBefore = computeEconomyBreakdown(world, solaris).goldPerTick;
    expect(world.applyToolToTiles('civ_exchange', [spot2]).appliedCount).toBe(1);
    world.tiles[spot2.y][spot2.x].buildProgress = 100;
    evaluateCitySystems(world);
    const goldRateAfter = computeEconomyBreakdown(world, solaris).goldPerTick;
    expect(goldRateAfter).toBeGreaterThan(goldRateBefore + 4);

    // 3) Department Budget Sliders scale service radius & persist across serialize/deserialize
    const fsSpot = findEmptyLandNear(world, cap, solaris.id)!;
    world.tiles[fsSpot.y][fsSpot.x].structure = 'fire_station';
    world.tiles[fsSpot.y][fsSpot.x].ownerCivId = solaris.id;
    world.tiles[fsSpot.y][fsSpot.x].buildProgress = 100;

    world.setDepartmentBudget(solaris.id, 'firePolice', 50); // r = 6
    const probeX = Math.min(MAP_SIZE - 2, fsSpot.x + 10);
    world.tiles[fsSpot.y][probeX].ownerCivId = solaris.id;
    evaluateCitySystems(world);
    expect(world.tiles[fsSpot.y][probeX].fireCoverage).toBe(false);

    world.setDepartmentBudget(solaris.id, 'firePolice', 150); // r = 18
    evaluateCitySystems(world);
    expect(world.tiles[fsSpot.y][probeX].fireCoverage).toBe(true);

    // 4) Advance 12 months -> records expanded HistorySample (gold, landValue, pollution, traffic)
    for (let m = 0; m < 12; m++) {
      world.stepWorldTick();
      if (m % 4 === 3) await new Promise<void>((r) => setTimeout(r, 0));
    }
    const lastHist = world.history[world.history.length - 1];
    expect(lastHist).toBeDefined();
    expect(typeof lastHist.gold).toBe('number');
    expect(typeof lastHist.landValue).toBe('number');

    const roundTrip = WorldState.deserialize(world.serialize());
    expect(roundTrip.getChosenCiv().budget?.firePolice).toBe(150);
    expect(roundTrip.tiles[house.y][house.x].historic).toBe(true);
  });

  it('pairs coastal Harbor Docks across water into Commuter Ferry transit lines', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const solaris = world.getChosenCiv();

    // Carve an 8-tile water channel at y = 20, x = 51..58 with coastal Harbor Docks at x = 50 and x = 59
    for (let y = 18; y <= 22; y++) {
      for (let x = 49; x <= 60; x++) {
        const t = world.tiles[y][x];
        t.structure = 'none';
        t.ownerCivId = solaris.id;
        if (x >= 51 && x <= 58) {
          t.elevation = 0;
          t.terrain = 'water';
          t.ownerCivId = null;
        } else {
          t.elevation = 1;
          t.terrain = 'sand';
        }
      }
    }
    world.tiles[20][50].structure = 'dock';
    world.tiles[20][50].buildProgress = 100;
    world.tiles[20][59].structure = 'dock';
    world.tiles[20][59].buildProgress = 100;

    evaluateCitySystems(world);
    const ferryLines = world.transitLines.filter((tl) => tl.civId === solaris.id && tl.mode === 'ferry');
    expect(ferryLines.length).toBeGreaterThanOrEqual(1);
    expect(ferryLines[0].path?.length).toBeGreaterThanOrEqual(8);
    expect(world.tiles[20][50].transitCoverage).toBeGreaterThanOrEqual(60);
  });

  it('supports dedicated Garrison Barracks anywhere on dry land, Watchtowers, and Star Citadels with artillery & armor aura', () => {
    const world = new WorldState('archipelago_realms', 2026);
    const solaris = world.getChosenCiv();
    solaris.era = 2;
    solaris.wood = 400;
    solaris.stone = 400;
    solaris.gold = 400;

    // Flatten a remote frontier plateau far from capital (> 15 tiles away)
    for (let y = 12; y <= 20; y++) {
      for (let x = 12; x <= 20; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.ownerCivId = solaris.id;
      }
    }

    // 1) civ_barracks places 'barracks' even far from capital!
    const bRes = world.applyToolToTiles('civ_barracks', [{ x: 13, y: 13 }]);
    expect(bRes.appliedCount).toBe(1);
    expect(world.tiles[13][13].structure).toBe('barracks');

    // 2) civ_defense places 'watchtower' consistently
    const wRes = world.applyToolToTiles('civ_defense', [{ x: 15, y: 13 }]);
    expect(wRes.appliedCount).toBe(1);
    expect(world.tiles[13][15].structure).toBe('watchtower');

    // 3) 2x2 Star Citadel placement + completion
    const citRes = world.applyToolToTiles('civ_citadel', [
      { x: 16, y: 16 },
      { x: 17, y: 16 },
      { x: 16, y: 17 },
      { x: 17, y: 17 },
    ]);
    expect(citRes.appliedCount).toBe(1);
    for (const [cx, cy] of [
      [16, 16],
      [17, 16],
      [16, 17],
      [17, 17],
    ]) {
      world.tiles[cy][cx].buildProgress = 100;
      expect(world.tiles[cy][cx].structure).toBe('citadel');
    }

    // 4) Star Citadel fires long-range artillery (up to r=8.5) at hostile Dragon & heals nearby soldier
    const guardSoldier = world.spawnUnit({
      role: 'soldier',
      civId: solaris.id,
      x: 15.5,
      y: 16.5,
      tx: 15.5,
      ty: 16.5,
      state: 'idle',
      homeX: 16,
      homeY: 16,
      carryType: 'none',
      carryAmount: 0,
      hp: 50,
      maxHp: 120,
      attack: 20,
      cooldown: 5,
      era: 2,
      animPhase: 0,
      stateTimer: 2,
      xp: 0,
    });
    const drake = world.spawnUnit({
      role: 'dragon',
      civId: null,
      x: 16.5,
      y: 23.8, // ~7.3 tiles away (beyond watchtower 6.5, inside citadel 8.5!)
      tx: 16.5,
      ty: 23.8,
      state: 'idle',
      homeX: 16,
      homeY: 23,
      carryType: 'none',
      carryAmount: 0,
      hp: 500,
      maxHp: 500,
      attack: 30,
      cooldown: 10,
      era: 2,
      animPhase: 0,
      stateTimer: 5,
    });

    for (let i = 0; i < 20; i++) world.stepRealtime(0.25);
    expect(guardSoldier.hp).toBeGreaterThan(50);
    expect(drake.hp).toBeLessThan(500);
  });

  it('supports explicit War Room regiment mustering, Siege Assault stance, and Unit Veterancy promotions', () => {
    const world = new WorldState('archipelago_realms', 77);
    const solaris = world.getChosenCiv();
    const azurea = world.getCiv(2)!;
    solaris.era = 2;
    solaris.food = 500;
    solaris.gold = 500;
    solaris.housingCap = 80;
    solaris.relations[azurea.id] = 'war';
    azurea.relations[solaris.id] = 'war';

    // Isolate test arena from starter Azurea units/structures so (35, 29) is the nearest hostile target
    world.units = world.units.filter((u) => u.civId !== azurea.id);
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        if (world.tiles[y][x].ownerCivId === azurea.id) {
          world.tiles[y][x].structure = 'none';
          world.tiles[y][x].ownerCivId = null;
        }
      }
    }

    for (let y = 24; y <= 36; y++) {
      for (let x = 24; x <= 40; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.ownerCivId = x < 34 ? solaris.id : azurea.id;
      }
    }

    // Siege requires War Forge or Star Citadel when Infinite Mana is off
    world.setMusterRole('siege');
    expect(world.isMusterRoleUnlocked(solaris.id, 'siege').unlocked).toBe(false);
    expect(world.applyToolToTiles('civ_muster', [{ x: 28, y: 28 }]).appliedCount).toBe(0);

    // Build & complete an Apartment + War Forge -> roomy Housing Cap & unlocks Siege!
    world.tiles[26][26].structure = 'apartment';
    world.tiles[26][26].buildProgress = 100;
    world.recalculatePopAndCap();
    world.tiles[27][28].structure = 'forge';
    world.tiles[27][28].buildProgress = 100;
    expect(world.isMusterRoleUnlocked(solaris.id, 'siege').unlocked).toBe(true);
    expect(world.applyToolToTiles('civ_muster', [{ x: 28, y: 28 }]).appliedCount).toBe(1);
    expect(world.units.some((u) => u.civId === solaris.id && u.role === 'siege')).toBe(true);

    // Explicit Infantry squad muster spawns 2 soldiers
    world.setMusterRole('soldier');
    const infRes = world.applyToolToTiles('civ_muster', [{ x: 29, y: 29 }]);
    expect(infRes.appliedCount).toBe(2);
    const soldiers = world.units.filter((u) => u.civId === solaris.id && u.role === 'soldier');
    expect(soldiers.length).toBeGreaterThanOrEqual(2);

    // Place a fortified hostile Azurea Star Citadel 6 tiles east at (35, 29) and switch Solaris to 'assault' stance
    world.tiles[29][35].structure = 'citadel';
    world.tiles[29][35].ownerCivId = azurea.id;
    world.tiles[29][35].hp = 1200;
    world.tiles[29][35].maxHp = 1200;
    world.tiles[29][35].buildProgress = 100;

    world.setMilitaryStance(solaris.id, 'assault');
    const vanguard = soldiers[soldiers.length - 1];
    const startX = vanguard.x;
    vanguard.xp = 35; // 1 hit away from ★ Veteran (40 XP)!
    const baseMaxHp = vanguard.maxHp;

    // Step simulation so Assault regiments march east and besiege Azurea's Citadel
    for (let i = 0; i < 24; i++) world.stepRealtime(0.25);
    const enemyTile = world.tiles[29][35];
    expect(vanguard.x).toBeGreaterThan(startX + 3.2);
    expect(enemyTile.hp < 1200 || (enemyTile.structure as string) === 'ruins').toBe(true);
    expect(vanguard.xp ?? 0).toBeGreaterThanOrEqual(40);
    expect(vanguard.maxHp).toBeGreaterThan(baseMaxHp);
  });
});

describe('5-Phase Military & Tactical Warfare Expansion', () => {
  it('Phase 1: musters Rangers, Sappers & Paladins, applies Paladin Valor Aura, and executes Box-Select & Tactical Squad Orders', () => {
    const world = new WorldState('archipelago_realms', 101);
    const solaris = world.getChosenCiv();
    const azurea = world.getCiv(2)!;
    solaris.era = 2;
    solaris.food = 600;
    solaris.gold = 600;
    solaris.relations[azurea.id] = 'war';
    azurea.relations[solaris.id] = 'war';

    // Prepare flat dry arena around Solaris capital so units are in supply
    const cap = solaris.capital!;
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -6; dx <= 8; dx++) {
        const t = world.tiles[cap.y + dy]?.[cap.x + dx];
        if (!t || (dx === 0 && dy === 0)) continue;
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.ownerCivId = solaris.id;
      }
    }
    // High-capacity apartment + Barracks + Forge + Shrine to unlock Ranger, Sapper & Paladin
    world.tiles[cap.y - 3][cap.x - 3].structure = 'apartment';
    world.tiles[cap.y - 3][cap.x - 3].buildProgress = 100;
    world.tiles[cap.y - 2][cap.x - 2].structure = 'barracks';
    world.tiles[cap.y - 2][cap.x - 2].buildProgress = 100;
    world.tiles[cap.y - 2][cap.x - 1].structure = 'forge';
    world.tiles[cap.y - 2][cap.x - 1].buildProgress = 100;
    world.tiles[cap.y - 2][cap.x + 1].structure = 'shrine';
    world.tiles[cap.y - 2][cap.x + 1].buildProgress = 100;
    world.recalculatePopAndCap();

    world.setMusterRole('ranger');
    expect(world.applyToolToTiles('civ_muster', [{ x: cap.x + 1, y: cap.y }]).appliedCount).toBe(2);
    world.setMusterRole('sapper');
    expect(world.applyToolToTiles('civ_muster', [{ x: cap.x + 2, y: cap.y }]).appliedCount).toBe(2);
    world.setMusterRole('paladin');
    expect(world.applyToolToTiles('civ_muster', [{ x: cap.x + 1, y: cap.y + 1 }]).appliedCount).toBe(1);

    const paladin = world.units.find((u) => u.civId === solaris.id && u.role === 'paladin')!;
    const ranger = world.units.find((u) => u.civId === solaris.id && u.role === 'ranger')!;
    expect(paladin).toBeDefined();
    expect(ranger).toBeDefined();

    // Wound Ranger and verify Paladin Valor Aura heals nearby allies (+4 HP/s within r=3.8)
    ranger.hp = ranger.maxHp - 20;
    const beforeHp = ranger.hp;
    world.stepRealtime(1.0);
    expect(ranger.hp).toBeGreaterThan(beforeHp);

    // Box-select combat units in rectangle & issue March, Focus-Fire, Hold & Clear orders
    const selectedIds = world.selectCombatUnitsInRect(cap.x - 2, cap.y - 2, cap.x + 4, cap.y + 5);
    expect(selectedIds.length).toBeGreaterThanOrEqual(5);

    const marchRes = world.issueTacticalOrder(selectedIds, { x: cap.x + 5, y: cap.y + 2 }, 'auto');
    expect(marchRes.orderKind).toBe('move');
    expect(ranger.orderType).toBe('move');

    // Spawn hostile unit and right-click near it -> Focus Fire!
    const foe = world.spawnUnit({
      role: 'soldier',
      civId: azurea.id,
      x: cap.x + 6.5,
      y: cap.y + 2.5,
      tx: cap.x + 6.5,
      ty: cap.y + 2.5,
      state: 'combat',
      homeX: cap.x + 6,
      homeY: cap.y + 2,
      carryType: 'none',
      carryAmount: 0,
      hp: 180,
      maxHp: 180,
      attack: 12,
      cooldown: 5,
      era: 2,
      animPhase: 0,
      stateTimer: 1,
    });
    const focusRes = world.issueTacticalOrder(selectedIds, { x: cap.x + 6, y: cap.y + 2 }, 'auto');
    expect(focusRes.orderKind).toBe('attack_unit');
    expect(paladin.orderTargetId).toBe(foe.id);

    const holdRes = world.issueTacticalOrder(selectedIds, { x: cap.x + 2, y: cap.y + 1 }, 'hold');
    expect(holdRes.orderKind).toBe('hold');
    expect(paladin.orderType).toBe('hold');

    expect(world.clearTacticalOrders(selectedIds)).toBe(selectedIds.length);
    expect(paladin.orderType).toBeUndefined();
  });

  it('Phase 2: annexes intact rival Outposts on capture and subjugates conquered last Capitols into Tribute-Paying Vassals', () => {
    const world = new WorldState('living_pantheon', 202);
    const solaris = world.getChosenCiv();
    const azurea = world.getCiv(2)!;
    solaris.doctrine = 'balanced';
    solaris.relations[azurea.id] = 'war';
    azurea.relations[solaris.id] = 'war';
    world.units = world.units.filter((u) => u.civId !== azurea.id);

    const azCap = azurea.capital!;
    // Give Azurea a secondary Outpost Town Hall + surrounding neighborhood 14 tiles away
    const ox = Math.min(MAP_SIZE - 8, azCap.x + 12);
    const oy = Math.min(MAP_SIZE - 8, azCap.y);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const t = world.tiles[oy + dy][ox + dx];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.ownerCivId = azurea.id;
      }
    }
    const outpostTile = world.tiles[oy][ox];
    outpostTile.structure = 'town_hall';
    outpostTile.hp = 15;
    outpostTile.maxHp = 300;
    outpostTile.buildProgress = 100;
    azurea.cities.push({ x: ox, y: oy });

    const houseTile = world.tiles[oy][ox + 1];
    houseTile.structure = 'house';
    houseTile.hp = 90;
    houseTile.maxHp = 90;
    houseTile.buildProgress = 100;

    // Solaris soldier captures the secondary Outpost -> annexed intact!
    const raider = world.spawnUnit({
      role: 'soldier',
      civId: solaris.id,
      x: ox + 0.5,
      y: oy + 0.8,
      tx: ox + 0.5,
      ty: oy + 0.5,
      state: 'combat',
      homeX: solaris.capital!.x,
      homeY: solaris.capital!.y,
      carryType: 'none',
      carryAmount: 0,
      hp: 150,
      maxHp: 150,
      attack: 40,
      cooldown: 0,
      era: 2,
      animPhase: 0,
      stateTimer: 1,
    });
    world.issueTacticalOrder([raider.id], { x: ox, y: oy }, 'auto');
    for (let i = 0; i < 6; i++) world.stepRealtime(0.2);

    expect(outpostTile.structure).toBe('town_hall');
    expect(outpostTile.ownerCivId).toBe(solaris.id);
    expect(houseTile.structure).toBe('house');
    expect(houseTile.ownerCivId).toBe(solaris.id);

    // Now reduce Azurea's last remaining Capitol to low HP and defeat it under 'balanced' doctrine -> Vassalage!
    azurea.cities = [{ ...azCap }];
    const capTile = world.tiles[azCap.y][azCap.x];
    capTile.structure = 'town_hall';
    capTile.ownerCivId = azurea.id;
    capTile.hp = 12;
    capTile.maxHp = 300;
    capTile.buildProgress = 100;

    raider.x = azCap.x + 0.5;
    raider.y = azCap.y + 0.8;
    raider.cooldown = 0;
    world.issueTacticalOrder([raider.id], { x: azCap.x, y: azCap.y }, 'auto');
    for (let i = 0; i < 6; i++) world.stepRealtime(0.2);

    expect(azurea.isAlive).toBe(true);
    expect(azurea.vassalOf).toBe(solaris.id);
    expect(solaris.relations[azurea.id]).toBe('alliance');
    expect(capTile.structure).toBe('town_hall');
    expect(capTile.ownerCivId).toBe(azurea.id);

    // Vassal pays tribute on macro tick & counts toward Supreme Dominion
    azurea.gold = 120;
    const goldBefore = solaris.gold;
    world.stepWorldTick();
    expect(solaris.gold).toBeGreaterThan(goldBefore);
    const conquestTrack = world.evaluateVictories(false).find((tr) => tr.type === 'conquest')!;
    expect(conquestTrack.current).toBeGreaterThanOrEqual(1);

    // Diplomatic Annexation absorbs vassal provinces cleanly
    world.infiniteMana = true;
    const annexRes = world.executeDiplomacyAction(azurea.id, 'annex_vassal');
    expect(annexRes.ok).toBe(true);
    expect(azurea.isAlive).toBe(false);
    expect(capTile.ownerCivId).toBe(solaris.id);
  });

  it('Phase 3: enforces Expeditionary Supply Lines, Naval Harbor Blockades, and Coastal Sea Fort defense', () => {
    const world = new WorldState('archipelago_realms', 303);
    const solaris = world.getChosenCiv();
    const azurea = world.getCiv(2)!;
    const sylvan = world.getCiv(3)!;
    solaris.era = 2;
    solaris.wood = 300;
    solaris.stone = 300;
    solaris.gold = 300;
    solaris.relations[azurea.id] = 'trade';
    azurea.relations[solaris.id] = 'trade';
    solaris.relations[sylvan.id] = 'war';
    sylvan.relations[solaris.id] = 'war';

    // Clear existing docks for Solaris & Azurea, then set up 1 coastal Dock for each so they share a Sea Trade Route
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = world.tiles[y][x];
        if ((t.ownerCivId === solaris.id || t.ownerCivId === azurea.id) && (t.structure === 'dock' || t.structure === 'airdock')) {
          t.structure = 'none';
        }
      }
    }

    // Carve coastal bay at (20..25, 20..24)
    for (let y = 20; y <= 24; y++) {
      for (let x = 20; x <= 25; x++) {
        const t = world.tiles[y][x];
        const isWater = x >= 22;
        t.elevation = isWater ? 0 : 1;
        t.terrain = isWater ? 'water' : 'grass';
        t.structure = 'none';
        t.ownerCivId = isWater ? null : solaris.id;
      }
    }
    world.tiles[22][21].structure = 'dock';
    world.tiles[22][21].ownerCivId = solaris.id;
    world.tiles[22][21].hp = 200;
    world.tiles[22][21].maxHp = 200;
    world.tiles[22][21].buildProgress = 100;

    const azCap = azurea.capital!;
    world.tiles[azCap.y][azCap.x + 1].elevation = 1;
    world.tiles[azCap.y][azCap.x + 1].structure = 'dock';
    world.tiles[azCap.y][azCap.x + 1].ownerCivId = azurea.id;
    world.tiles[azCap.y][azCap.x + 1].buildProgress = 100;
    world.tiles[azCap.y][azCap.x + 2].elevation = 0;
    world.tiles[azCap.y][azCap.x + 2].terrain = 'water';
    world.tiles[azCap.y][azCap.x + 2].structure = 'none';

    world.rebuildTradeRoutes();
    const seaRoute = world.tradeRoutes.find((r) => r.id === `ext-${solaris.id}-${azurea.id}`)!;
    expect(seaRoute).toBeDefined();
    expect(seaRoute.mode).toBe('sea');
    expect(seaRoute.active).toBe(true);

    // Hostile Sylvan Warship parks outside Solaris's Dock -> triggers Naval Blockade & suspends Sea Trade!
    const enemyShip = world.spawnUnit({
      role: 'warship',
      civId: sylvan.id,
      x: 23.5,
      y: 22.5,
      tx: 23.5,
      ty: 22.5,
      state: 'combat',
      homeX: 23,
      homeY: 22,
      carryType: 'none',
      carryAmount: 0,
      hp: 90,
      maxHp: 190,
      attack: 20,
      cooldown: 10,
      era: 2,
      animPhase: 0,
      stateTimer: 1,
    });
    world.rebuildTradeRoutes();
    expect(world.tiles[22][21].blockaded).toBe(true);
    expect(world.tradeRoutes.find((r) => r.id === `ext-${solaris.id}-${azurea.id}`)?.active).toBe(false);

    // Decree a Coastal Sea Fort on water at (22, 21) -> bombards & sinks enemy blockader and repairs friendly ship!
    const fortRes = world.applyToolToTiles('civ_sea_fort', [{ x: 22, y: 21 }]);
    expect(fortRes.appliedCount).toBe(1);
    expect(world.tiles[21][22].structure).toBe('sea_fort');

    const friendlyShip = world.spawnUnit({
      role: 'warship',
      civId: solaris.id,
      x: 22.5,
      y: 23.5,
      tx: 22.5,
      ty: 23.5,
      state: 'idle',
      homeX: 21,
      homeY: 22,
      carryType: 'none',
      carryAmount: 0,
      hp: 100,
      maxHp: 190,
      attack: 26,
      cooldown: 10,
      era: 2,
      animPhase: 0,
      stateTimer: 2,
    });

    for (let i = 0; i < 14; i++) world.stepRealtime(0.25);
    expect(enemyShip.hp).toBeLessThanOrEqual(0);
    expect(friendlyShip.hp).toBeGreaterThan(100);
    world.rebuildTradeRoutes();
    expect(world.tiles[22][21].blockaded).toBe(false);
    expect(world.tradeRoutes.find((r) => r.id === `ext-${solaris.id}-${azurea.id}`)?.active).toBe(true);

    // Overextended expedition far from any friendly territory/hub/road loses supply after 3.0s
    world.tiles[5][5].elevation = 1;
    world.tiles[5][5].terrain = 'grass';
    world.tiles[5][5].structure = 'none';
    world.tiles[5][5].ownerCivId = null;
    world.tiles[5][5].roadConnected = false;
    const scout = world.spawnUnit({
      role: 'soldier',
      civId: solaris.id,
      x: 5.5,
      y: 5.5,
      tx: 5.5,
      ty: 5.5,
      state: 'idle',
      homeX: 5,
      homeY: 5,
      carryType: 'none',
      carryAmount: 0,
      hp: 120,
      maxHp: 120,
      attack: 16,
      cooldown: 0,
      era: 2,
      animPhase: 0,
      stateTimer: 10,
    });
    world.issueTacticalOrder([scout.id], { x: 5, y: 5 }, 'hold');
    for (let i = 0; i < 14; i++) world.stepRealtime(0.25);
    expect(scout.inSupply).toBe(false);
  });

  it('Phase 4: walks Rangers/Archers along connected Wall ramparts, carves Sapper wall breaches, and seals breaches', () => {
    const world = new WorldState('archipelago_realms', 404);
    const solaris = world.getChosenCiv();
    const azurea = world.getCiv(2)!;
    solaris.relations[azurea.id] = 'war';
    azurea.relations[solaris.id] = 'war';
    world.units = [];

    for (let y = 38; y <= 46; y++) {
      for (let x = 38; x <= 48; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.ownerCivId = solaris.id;
      }
    }
    // Build a 4-tile connected City Wall from (40, 42) to (43, 42)
    for (let x = 40; x <= 43; x++) {
      const wt = world.tiles[42][x];
      wt.structure = x === 41 ? 'gate' : 'wall';
      wt.ownerCivId = solaris.id;
      wt.hp = 260;
      wt.maxHp = 260;
      wt.buildProgress = 100;
    }

    const r1 = world.spawnUnit({
      role: 'ranger',
      civId: solaris.id,
      x: 40.5,
      y: 42.5,
      tx: 40.5,
      ty: 42.5,
      state: 'idle',
      homeX: 40,
      homeY: 42,
      carryType: 'none',
      carryAmount: 0,
      hp: 100,
      maxHp: 100,
      attack: 18,
      cooldown: 0,
      era: 2,
      animPhase: 0,
      stateTimer: 1,
    });
    const r2 = world.spawnUnit({ ...r1, x: 40.5, y: 43.5, tx: 40.5, ty: 43.5 });

    // Ordering Rangers onto a connected Wall assigns connected rampart slots & walks along the wall top
    const garRes = world.issueTacticalOrder([r1.id, r2.id], { x: 43, y: 42 }, 'auto');
    expect(garRes.orderKind).toBe('garrison');
    for (let i = 0; i < 8; i++) world.stepRealtime(0.25);
    expect(r1.x).toBeGreaterThan(42.0);
    expect(Math.floor(r1.y)).toBe(42);

    // Hostile Azurea Sapper breaches wall at (40, 42) -> creates t.breached = true gap!
    world.tiles[42][40].hp = 45;
    const enemySapper = world.spawnUnit({
      role: 'sapper',
      civId: azurea.id,
      x: 40.5,
      y: 41.2,
      tx: 40.5,
      ty: 42.5,
      state: 'combat',
      homeX: 40,
      homeY: 40,
      carryType: 'none',
      carryAmount: 0,
      hp: 120,
      maxHp: 120,
      attack: 22,
      cooldown: 0,
      era: 2,
      animPhase: 0,
      stateTimer: 1,
      orderType: 'attack_tile',
      orderX: 40.5,
      orderY: 42.5,
    });
    world.stepRealtime(0.25);
    expect(world.tiles[42][40].structure).toBe('ruins');
    expect(world.tiles[42][40].breached).toBe(true);

    // Remove enemy sapper & deploy friendly Solaris Sapper -> seals breached wall back into intact Wall!
    enemySapper.hp = 0;
    world.spawnUnit({
      role: 'sapper',
      civId: solaris.id,
      x: 40.5,
      y: 42.8,
      tx: 40.5,
      ty: 42.5,
      state: 'idle',
      homeX: 40,
      homeY: 43,
      carryType: 'none',
      carryAmount: 0,
      hp: 110,
      maxHp: 110,
      attack: 18,
      cooldown: 0,
      era: 2,
      animPhase: 0,
      stateTimer: 0.5,
    });
    for (let i = 0; i < 8; i++) world.stepRealtime(0.25);
    expect(world.tiles[42][40].breached).toBe(false);
    expect(world.tiles[42][40].structure).toBe('wall');
  });

  it('Phase 5: spawns Timed Invasions, drops & slots Champion War Relics (max 3), and round-trips across serialize/deserialize', () => {
    const world = new WorldState('living_pantheon', 505);
    const solaris = world.getChosenCiv();
    solaris.era = 2;
    world.infiniteMana = true;

    const inv = world.triggerInvasion('warband');
    expect(inv).not.toBeNull();
    expect(world.getActiveInvasionEvent()?.id).toBe(inv!.id);
    expect(inv!.unitIds.length).toBeGreaterThanOrEqual(4);

    const warlord = world.units.find((u) => u.id === inv!.leaderUnitId)!;
    expect(warlord).toBeDefined();
    expect(warlord.isRaider).toBe(true);
    expect(warlord.isInvasionLeader).toBe(true);

    // Solaris Avatar slays the Invasion Warlord -> claims & auto-equips first Champion War Relic!
    warlord.hp = 20;
    const avatar = world.spawnUnit({
      role: 'avatar',
      civId: solaris.id,
      x: warlord.x + 0.4,
      y: warlord.y,
      tx: warlord.x,
      ty: warlord.y,
      state: 'combat',
      homeX: solaris.capital!.x,
      homeY: solaris.capital!.y,
      carryType: 'none',
      carryAmount: 0,
      hp: 600,
      maxHp: 600,
      attack: 80,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 1,
    });
    world.issueTacticalOrder([avatar.id], { x: Math.floor(warlord.x), y: Math.floor(warlord.y) }, 'auto');
    for (let i = 0; i < 4; i++) world.stepRealtime(0.2);

    expect(warlord.hp).toBeLessThanOrEqual(0);
    expect(world.relics[0].unlocked).toBe(true);
    expect(world.relics[0].equipped).toBe(true);

    // Unlock remaining relics and verify 3-slot cap + Titan Heartstone ★ Veteran muster
    for (const r of world.relics) r.unlocked = true;
    world.relics.forEach((r, idx) => {
      r.equipped = idx < 3;
    });
    const overCap = world.toggleWarRelic('titan_heartstone');
    expect(overCap.ok).toBe(false);

    expect(world.toggleWarRelic('sunforged_banner').ok).toBe(true);
    expect(world.toggleWarRelic('titan_heartstone').equipped).toBe(true);

    const cap = solaris.capital!;
    world.setMusterRole('paladin');
    world.applyToolToTiles('civ_muster', [{ x: cap.x + 1, y: cap.y }]);
    const musteredPaladin = world.units.filter((u) => u.civId === solaris.id && u.role === 'paladin').pop()!;
    expect(musteredPaladin.xp).toBeGreaterThanOrEqual(40);

    // Wipe remaining invasion raiders -> stepWorldTick marks invasion repelled
    for (const uid of inv!.unitIds) {
      const ru = world.units.find((u) => u.id === uid);
      if (ru) ru.hp = 0;
    }
    world.stepWorldTick();
    expect(world.getActiveInvasionEvent()).toBeNull();

    // Verify full serialize/deserialize round-trip
    const restored = WorldState.deserialize(world.serialize());
    expect(restored.relics.filter((r) => r.unlocked).length).toBe(5);
    expect(restored.relics.find((r) => r.id === 'titan_heartstone')?.equipped).toBe(true);
    expect(restored.invasions.length).toBeGreaterThanOrEqual(1);
  });
});

describe('Transportation Overhaul, 4x4 Mega-Buildings, 90° Rotation & Direct Overwrite', () => {
  it('connects all 16 sections of a 4x4 mega-building when touching a road on only ONE perimeter side', () => {
    const world = cachedWorldFromKey('sim:living_pantheon:777', () => new WorldState('living_pantheon', 777));
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 3;

    const ox = 24;
    const oy = 24;
    for (let y = oy - 3; y <= oy + 7; y++) {
      for (let x = ox - 3; x <= ox + 7; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 10;
        t.structure = 'none';
        t.waterPipe = undefined;
        t.multiTileOrigin = null;
        t.multiTileSize = undefined;
        t.ownerCivId = solaris.id;
      }
    }

    // Anchor: Town Hall + Power Plant + Water Pipe ONLY along the North road (oy - 1), touching ONLY 1 side of the 4x4!
    world.tiles[oy - 1][ox - 1].structure = 'town_hall';
    world.tiles[oy - 1][ox - 1].buildProgress = 100;
    world.tiles[oy - 2][ox].structure = 'power_plant';
    world.tiles[oy - 2][ox].buildProgress = 100;
    world.tiles[oy - 1][ox].structure = 'road';
    world.tiles[oy - 1][ox].waterPipe = true;
    world.tiles[oy - 1][ox].buildProgress = 100;

    // Drag a 4x4 Commercial Grand Emporium from (ox, oy) -> (ox + 3, oy + 3)
    const drag4x4 = world.computeDragTiles('civ_emporium', { x: ox, y: oy }, { x: ox + 3, y: oy + 3 });
    expect(drag4x4.length).toBe(16);
    const placeRes = world.applyToolToTiles('civ_emporium', drag4x4);
    expect(placeRes.appliedCount).toBe(1);
    expect(world.tiles[oy][ox].multiTileSize).toEqual({ w: 4, h: 4 });

    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        world.tiles[oy + dy][ox + dx].buildProgress = 100;
      }
    }

    evaluateCitySystems(world);

    // Every single cell — even the far back row (oy + 3, ox + 3) 4 tiles away from the North road — is fully connected!
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const cell = world.tiles[oy + dy][ox + dx];
        expect(cell.roadConnected).toBe(true);
        expect(cell.watered).toBe(true);
        expect(cell.powered).toBe(true);
        expect(cell.missingUtility).toBe('none');
      }
    }
  });

  it('subdivides 4x4 zoned blocks into SimCity 3000 collectable parcels with one-side road access and scales manual 4x4 builds', () => {
    const world = new WorldState('living_pantheon', 778);
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.era = 3;
    solaris.food = 900;
    solaris.wood = 900;
    solaris.stone = 900;
    solaris.gold = 900;
    solaris.knowledge = 900;

    const ox = 40;
    const oy = 40;
    for (let y = oy - 3; y <= oy + 6; y++) {
      for (let x = ox - 3; x <= ox + 6; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 80;
        t.structure = 'none';
        t.zone = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = undefined;
        t.ownerCivId = solaris.id;
      }
    }

    world.tiles[oy - 1][ox - 1].structure = 'town_hall';
    world.tiles[oy - 1][ox - 1].buildProgress = 100;
    world.tiles[oy - 2][ox].structure = 'power_plant';
    world.tiles[oy - 2][ox].buildProgress = 100;
    world.tiles[oy - 2][ox + 1].structure = 'university';
    world.tiles[oy - 2][ox + 1].buildProgress = 100;
    world.tiles[oy - 2][ox + 2].structure = 'park';
    world.tiles[oy - 2][ox + 2].buildProgress = 100;
    for (let dx = 0; dx < 4; dx++) {
      world.tiles[oy - 1][ox + dx].structure = 'road';
      world.tiles[oy - 1][ox + dx].waterPipe = true;
      world.tiles[oy - 1][ox + dx].buildProgress = 100;
    }

    // Seed 16 completed Townhouses inside the 4x4 pure block touching ONLY the North road, with strong residential demand
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const t = world.tiles[oy + dy][ox + dx];
        t.zone = 'residential';
        t.zoneDensity = 3;
        t.structure = 'townhouse';
        t.level = 2;
        t.buildProgress = 100;
        t.builtYear = 0;
      }
    }
    // Add nearby commercial/industrial jobs so residential demand is high
    world.tiles[oy - 2][ox + 3].structure = 'office_tower';
    world.tiles[oy - 2][ox + 3].level = 3;
    world.tiles[oy - 2][ox + 3].buildProgress = 100;
    world.tiles[oy - 2][ox + 4].structure = 'office_tower';
    world.tiles[oy - 2][ox + 4].level = 3;
    world.tiles[oy - 2][ox + 4].buildProgress = 100;
    solaris.population = 320;

    for (let i = 0; i < 8; i++) {
      world.stepWorldTick();
    }

    evaluateCitySystems(world);

    // Every cell across the 4x4 block stays connected via one-side block propagation,
    // and the block subdivides into multiple SimCity 3000 parcels instead of one 4x4 megaslab!
    let primaries = 0;
    let promoted = 0;
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const cell = world.tiles[oy + dy][ox + dx];
        expect(cell.roadConnected).toBe(true);
        expect(cell.watered).toBe(true);
        expect(cell.powered).toBe(true);
        if (cell.structure === 'apartment') promoted++;
        const isPrimary =
          !cell.multiTileOrigin || (cell.multiTileOrigin.x === cell.x && cell.multiTileOrigin.y === cell.y);
        if (isPrimary) {
          primaries++;
          const sz = cell.multiTileSize ?? { w: 1, h: 1 };
          expect(sz.w * sz.h).toBeLessThanOrEqual(9);
          expect(sz.w === 4 && sz.h === 4).toBe(false);
        }
      }
    }
    expect(promoted).toBeGreaterThan(0);
    expect(primaries).toBeGreaterThanOrEqual(4);

    // Also verify a 4x4 Factory provides >10x the jobs of a 1x1 Factory
    const fx = 54;
    const fy = 40;
    for (let dy = -1; dy <= 4; dy++) {
      for (let dx = -1; dx <= 4; dx++) {
        const t = world.tiles[fy + dy][fx + dx];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = undefined;
        t.ownerCivId = solaris.id;
      }
    }
    world.tiles[fy - 1][fx].structure = 'town_hall';
    world.tiles[fy - 1][fx].buildProgress = 100;
    const jobsBefore = evaluateCitySystems(world).get(solaris.id)!.jobsAvailable;

    const dragInd = world.computeDragTiles('civ_factory', { x: fx, y: fy }, { x: fx + 3, y: fy + 3 });
    expect(world.applyToolToTiles('civ_factory', dragInd).appliedCount).toBe(1);
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        world.tiles[fy + dy][fx + dx].buildProgress = 100;
      }
    }
    const jobsAfter = evaluateCitySystems(world).get(solaris.id)!.jobsAvailable;
    expect(jobsAfter - jobsBefore).toBeGreaterThanOrEqual(200);
  });

  it('builds roads and buildings directly over existing structures without deleting first while protecting Capitol & Historic locks', () => {
    const world = new WorldState('living_pantheon', 779);
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 3;

    const bx = 30;
    const by = 70;
    for (let y = by - 1; y <= by + 5; y++) {
      for (let x = bx - 1; x <= bx + 6; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = undefined;
        t.historic = false;
        t.ownerCivId = solaris.id;
      }
    }

    // Place houses, farms, and a 2x2 villa in the way
    expect(world.applyToolToTiles('civ_house', [{ x: bx, y: by }]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_farm', [{ x: bx + 1, y: by }]).appliedCount).toBe(1);
    const villaTiles = world.computeDragTiles('civ_villa', { x: bx + 2, y: by }, { x: bx + 3, y: by + 1 });
    expect(world.applyToolToTiles('civ_villa', villaTiles).appliedCount).toBe(1);
    expect(world.tiles[by][bx + 2].multiTileSize).toEqual({ w: 2, h: 2 });

    // Dragging a road straight across (bx, by) -> (bx + 4, by) overwrites the house, farm, and 2x2 villa cleanly!
    const roadDrag = world.computeDragTiles('civ_road', { x: bx, y: by }, { x: bx + 4, y: by });
    expect(world.applyToolToTiles('civ_road', roadDrag).appliedCount).toBe(5);
    for (let x = bx; x <= bx + 4; x++) {
      expect(world.tiles[by][x].structure).toBe('road');
    }
    // Overwriting half of the 2x2 villa cleanly cleared the entire 2x2 footprint so no orphan multiTile pointers remain
    expect(world.tiles[by + 1][bx + 2].structure).toBe('none');
    expect(world.tiles[by + 1][bx + 2].multiTileOrigin).toBeNull();

    // Dragging a 2x2 Bank directly over roads & houses also succeeds without deleting first
    const bankDrag = world.computeDragTiles('civ_bank', { x: bx, y: by }, { x: bx + 1, y: by + 1 });
    expect(world.applyToolToTiles('civ_bank', bankDrag).appliedCount).toBe(1);
    expect(world.tiles[by][bx].structure).toBe('bank');
    expect(world.tiles[by][bx].multiTileSize).toEqual({ w: 2, h: 2 });

    // Protected structures: Historic-locked buildings and Town Hall cannot be overwritten
    world.toggleTileHistoric(bx, by);
    expect(world.tiles[by][bx].historic).toBe(true);
    expect(world.applyToolToTiles('civ_road', [{ x: bx, y: by }]).appliedCount).toBe(0);
    expect(world.tiles[by][bx].structure).toBe('bank');

    const cap = solaris.capital!;
    expect(world.applyToolToTiles('civ_road', [cap]).appliedCount).toBe(0);
    expect(world.tiles[cap.y][cap.x].structure).toBe('town_hall');
  });

  it('supports Road x Rail Grade Crossings, Highway Overpasses, Mountain Tunnels, Shift+Drag Block Rings, Bend Flip & Roadside Auto-Zone', () => {
    const world = new WorldState('living_pantheon', 780);
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 3;

    const rx = 60;
    const ry = 60;
    for (let y = ry - 4; y <= ry + 6; y++) {
      for (let x = rx - 4; x <= rx + 8; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.zone = 'none';
        t.hasRailCrossing = undefined;
        t.hasOverpass = undefined;
        t.isTunnel = undefined;
        t.ownerCivId = solaris.id;
      }
    }

    // 1) Train stations at (rx, ry - 3) and (rx, ry + 3) connected by N-S rail track
    world.tiles[ry - 3][rx].structure = 'train_station';
    world.tiles[ry - 3][rx].buildProgress = 100;
    world.tiles[ry + 3][rx].structure = 'train_station';
    world.tiles[ry + 3][rx].buildProgress = 100;
    for (let y = ry - 2; y <= ry + 2; y++) {
      expect(world.applyToolToTiles('civ_rail', [{ x: rx, y }]).appliedCount).toBe(1);
    }

    // 2) Town Hall at (rx - 3, ry), road dragged E-W across the rail at (rx, ry) with Roadside Auto-Zone = commercial!
    world.tiles[ry][rx - 3].structure = 'town_hall';
    world.tiles[ry][rx - 3].buildProgress = 100;
    world.setRoadStyle('street');
    world.roadAutoZone = 'commercial';
    const ewRoad = world.computeDragTiles('civ_road', { x: rx - 2, y: ry }, { x: rx + 2, y: ry });
    expect(world.applyToolToTiles('civ_road', ewRoad).appliedCount).toBe(5);
    world.roadAutoZone = 'none';

    const crossing = world.tiles[ry][rx];
    expect(crossing.structure).toBe('road');
    expect(crossing.hasRailCrossing).toBe(true);
    expect(isRailTile(crossing)).toBe(true);

    // Roadside Auto-Zone painted adjacent open tiles commercial!
    expect(world.tiles[ry - 1][rx - 1].zone).toBe('commercial');
    expect(world.tiles[ry + 1][rx - 1].zone).toBe('commercial');

    // Both the E-W Road network AND the N-S Rail line stay unbroken across the Grade Crossing!
    evaluateCitySystems(world);
    expect(world.tiles[ry][rx + 2].roadConnected).toBe(true);
    expect(world.transitLines.some((l) => l.civId === solaris.id && l.mode === 'rail')).toBe(true);

    // 3) Highway dragged across an existing street carries over it on a grade-separated Overpass
    world.setRoadStyle('highway');
    const across = [-1, 0, 1].map((dy) => ({ x: rx + 1, y: ry + dy }));
    expect(world.applyToolToTiles('civ_road', across).appliedCount).toBe(3);
    expect(world.tiles[ry][rx + 1].hasOverpass).toBe(true);

    // 4) A single road tile on an elevation-3 mountain is a visible surface mountain road. Tunnels are only ever
    //    portal-to-portal bores laid by the corridor planner (see "Mountain tunnels" in roadPlanner.test.ts); a lone
    //    isTunnel tile had no portals and rendered as nothing.
    world.setRoadStyle('street');
    world.tiles[ry][rx + 4].elevation = 3;
    world.tiles[ry][rx + 4].terrain = 'mountain';
    expect(world.applyToolToTiles('civ_road', [{ x: rx + 4, y: ry }]).appliedCount).toBe(1);
    expect(world.tiles[ry][rx + 4].structure).toBe('road');
    expect(world.tiles[ry][rx + 4].isTunnel).toBeFalsy();
    expect(world.tiles[ry][rx + 4].tunnelTube).toBeUndefined();

    // 5) Bend Flip & Shift+Drag Block Ring
    const bendA = world.computeDragTiles('civ_road', { x: 10, y: 10 }, { x: 13, y: 12 }, { flipBend: false });
    const bendB = world.computeDragTiles('civ_road', { x: 10, y: 10 }, { x: 13, y: 12 }, { flipBend: true });
    expect(bendA).not.toEqual(bendB);

    const ring = world.computeDragTiles('civ_road', { x: 10, y: 10 }, { x: 14, y: 14 }, { blockGrid: true });
    expect(ring.length).toBe(16); // Perimeter of 5x5 block (25 - 9 interior = 16)
    expect(ring.some((c) => c.x === 12 && c.y === 12)).toBe(false);
  });

  it('maintains exact 90° isometric camera rotation bijections, multi-tile front corners, and street facing across all 4 headings', () => {
    const vw = 1000;
    const vh = 700;

    for (const rot of [0, 1, 2, 3] as CameraRotation[]) {
      const cam: CameraState = { x: 0, y: 0, zoom: 1.1, rotation: rot };
      centerCameraOnTile(cam, 64, 64);

      for (const [tx, ty] of [
        [0, 0],
        [0, MAP_SIZE - 1],
        [MAP_SIZE - 1, 0],
        [MAP_SIZE - 1, MAP_SIZE - 1],
        [37, 82],
        [64, 64],
      ] as const) {
        const sp = tileToScreen(tx, ty, cam, vw, vh);
        // Sample center of the isometric diamond (sp.x, sp.y + TILE_H * zoom * 0.5)
        const back = screenToTile(sp.x, sp.y + TILE_H * cam.zoom * 0.5, cam, vw, vh);
        expect(back).toEqual({ tx, ty });
      }
    }

    // Verify rotateCameraBy preserves the focused center tile across 4 x 90° steps back to rotation 0
    const flatWorld = new WorldState('living_pantheon', 782);
    for (let y = 45; y <= 55; y++) {
      for (let x = 45; x <= 55; x++) {
        flatWorld.tiles[y][x].elevation = 2;
      }
    }
    const camRot: CameraState = { x: 0, y: 0, zoom: 1.0, rotation: 0 };
    centerCameraOnTile(camRot, 50, 50);
    camRot.y -= 2 * 10;
    for (let step = 0; step < 4; step++) {
      rotateCameraBy(camRot, 1, flatWorld.tiles, vw, vh);
      const picked = screenToTileElevated(vw / 2, vh / 2, flatWorld.tiles, camRot, vw, vh);
      expect(Math.abs(picked.tx - 50)).toBeLessThanOrEqual(1);
      expect(Math.abs(picked.ty - 50)).toBeLessThanOrEqual(1);
    }
    expect(camRot.rotation).toBe(0);

    // Verify exactly ONE cell of a 3x2 multi-tile building is the front corner under each of the 4 rotations
    const ox = 50;
    const oy = 50;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        const t = flatWorld.tiles[oy + dy][ox + dx];
        t.structure = 'emporium';
        t.multiTileOrigin = { x: ox, y: oy };
        t.multiTileSize = { w: 3, h: 2 };
      }
    }
    flatWorld.tiles[oy + 2][ox + 1].structure = 'road'; // South world road

    for (const rot of [0, 1, 2, 3] as CameraRotation[]) {
      let frontCorners = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          if (isMultiTileFrontCorner(flatWorld.tiles[oy + dy][ox + dx], rot)) {
            frontCorners++;
          }
        }
      }
      expect(frontCorners).toBe(1);
      const dims = getRotatedMultiTileDims(flatWorld.tiles[oy][ox], rot);
      if (rot % 2 === 0) expect(dims).toEqual({ mw: 3, mh: 2 });
      else expect(dims).toEqual({ mw: 2, mh: 3 });
    }

  });

  it('routes Bus corridors with Curbside Bus Shelters, detects Multi-Modal Transfer Hubs, and flows O->D Corridor Traffic', () => {
    const world = new WorldState('living_pantheon', 783);
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 3;

    const bx = 20;
    const by = 90;
    for (let y = by - 3; y <= by + 3; y++) {
      for (let x = bx - 2; x <= bx + 18; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.ownerCivId = solaris.id;
      }
    }

    // Build a 16-tile avenue connecting Residential West end -> mid-corridor -> Commercial/Industrial East end
    world.tiles[by][bx].structure = 'town_hall';
    world.tiles[by][bx].buildProgress = 100;
    for (let x = bx + 1; x <= bx + 15; x++) {
      world.tiles[by][x].structure = 'road';
      world.tiles[by][x].buildProgress = 100;
    }
    // Residential origin on West end, Factory/Emporium destinations on East end, empty middle at bx + 8
    world.tiles[by - 1][bx + 2].structure = 'apartment';
    world.tiles[by - 1][bx + 2].level = 3;
    world.tiles[by - 1][bx + 2].buildProgress = 100;
    world.tiles[by + 1][bx + 14].structure = 'factory';
    world.tiles[by + 1][bx + 14].level = 3;
    world.tiles[by + 1][bx + 14].buildProgress = 100;

    evaluateCitySystems(world);
    // Middle corridor tile (bx + 8) has NO adjacent buildings, yet carries O->D commuter flow!
    expect(world.tiles[by][bx + 8].trafficLoad ?? 0).toBeGreaterThan(8);

    // Add Bus Depot at West end + Train Station & Subway Station co-located at East end -> Routed Bus Line + Bus Shelter + Transfer Hub!
    world.tiles[by + 1][bx + 1].structure = 'transit_depot';
    world.tiles[by + 1][bx + 1].buildProgress = 100;
    world.tiles[by - 1][bx + 14].structure = 'train_station';
    world.tiles[by - 1][bx + 14].buildProgress = 100;
    world.tiles[by - 1][bx + 3].structure = 'metro_station';
    world.tiles[by - 1][bx + 3].subwayTunnel = true;
    world.tiles[by - 1][bx + 3].buildProgress = 100;
    world.tiles[by][bx + 14].hasSubwayStation = true;
    world.tiles[by][bx + 14].subwayTunnel = true;
    // The two metro stations must really be tunnel-connected to form a metro line (unconnected stations no longer
    // create a pathless "ghost" metro line), so lay the tunnel between them.
    for (let x = bx + 3; x <= bx + 14; x++) world.tiles[by - 1][x].subwayTunnel = true;

    evaluateCitySystems(world);

    const busLine = world.transitLines.find((l) => l.civId === solaris.id && l.mode === 'bus');
    expect(busLine).toBeDefined();
    expect((busLine!.path?.length ?? 0)).toBeGreaterThanOrEqual(10);
    expect((busLine!.stops?.length ?? 0)).toBeGreaterThanOrEqual(1);
    expect(busLine!.isTransferHub).toBe(true);

    // Verify at least one Curbside Bus Shelter and Transfer Hub flag on the corridor
    let shelters = 0;
    let hubs = 0;
    for (let x = bx + 1; x <= bx + 15; x++) {
      if (world.tiles[by][x].hasBusStop) shelters++;
      if (world.tiles[by][x].transferHub || world.tiles[by - 1][x].transferHub) hubs++;
    }
    expect(shelters).toBeGreaterThanOrEqual(1);
    expect(hubs).toBeGreaterThanOrEqual(1);
  });
});

describe('Economic, Desirability & Rapid Population Simulator Overhaul', () => {
  it('shifts R/C/I demand dynamically with jobs, goods, and housing instead of saturating at 98/98/98', () => {
    const world = new WorldState('living_pantheon', 901);
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 3;
    solaris.food = 400;
    solaris.health = 85;

    const ox = 24;
    const oy = 24;
    for (let y = oy - 3; y <= oy + 12; y++) {
      for (let x = ox - 3; x <= ox + 14; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 75;
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = undefined;
        t.ownerCivId = solaris.id;
      }
    }
    world.tiles[oy][ox].structure = 'town_hall';
    world.tiles[oy][ox].buildProgress = 100;
    for (let x = ox + 1; x <= ox + 12; x++) {
      world.tiles[oy][x].structure = 'road';
      world.tiles[oy][x].waterPipe = true;
      world.tiles[oy][x].buildProgress = 100;
    }
    world.tiles[oy - 1][ox + 1].structure = 'power_plant';
    world.tiles[oy - 1][ox + 1].buildProgress = 100;

    // Build a 3x3 Factory -> creates many jobs & goods surplus: Industrial cools while Residential surges!
    const facDrag = world.computeDragTiles('civ_factory', { x: ox + 2, y: oy + 1 }, { x: ox + 4, y: oy + 3 });
    expect(world.applyToolToTiles('civ_factory', facDrag).appliedCount).toBe(1);
    evaluateCitySystems(world);

    const afterFactory = computeDetailedRciDemand(world, solaris);
    expect(afterFactory.openJobs).toBeGreaterThan(25);
    expect(afterFactory.residential).toBeGreaterThan(afterFactory.industrial + 15);

    // Now build two 4x4 Apartments without adding jobs, and bump residents -> empty beds + job demand shift C & I above R!
    const aptDrag = world.computeDragTiles('civ_apartment', { x: ox + 6, y: oy + 1 }, { x: ox + 9, y: oy + 4 });
    expect(world.applyToolToTiles('civ_apartment', aptDrag).appliedCount).toBe(1);
    solaris.residents = solaris.housingCap - 10;
    world.recalculatePopAndCap();
    evaluateCitySystems(world);

    const afterPopBoom = computeDetailedRciDemand(world, solaris);
    // All 3 bars do NOT sit identically pegged at 98/98/98 — Commercial & Industrial respond to consumer/job demand!
    expect(
      afterPopBoom.residential === 98 && afterPopBoom.commercial === 98 && afterPopBoom.industrial === 98
    ).toBe(false);
    expect(afterPopBoom.commercial).toBeGreaterThanOrEqual(55);
  });

  it('rapidly populates desirable cities, welcomes immediate pioneers on housing placement, and completes civic blueprints quickly', () => {
    const world = new WorldState('living_pantheon', 902);
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 3;
    solaris.food = 500;
    solaris.wood = 500;
    solaris.stone = 500;
    solaris.gold = 500;
    solaris.health = 88;
    solaris.taxRate = 6; // Low-tax magnet

    const cap = solaris.capital!;
    for (let y = cap.y - 2; y <= cap.y + 8; y++) {
      for (let x = cap.x + 1; x <= cap.x + 12; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 80;
        t.structure = 'none';
        t.zone = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = undefined;
        t.ownerCivId = solaris.id;
      }
    }
    for (let x = cap.x + 1; x <= cap.x + 10; x++) {
      world.tiles[cap.y][x].structure = 'road';
      world.tiles[cap.y][x].waterPipe = true;
      world.tiles[cap.y][x].buildProgress = 100;
    }

    // Place a manual non-zoned Power Works (medium tier) with infiniteMana = false -> rises gradually and completes
    expect(world.applyToolToTiles('civ_power', [{ x: cap.x + 1, y: cap.y - 1 }]).appliedCount).toBe(1);
    expect(world.tiles[cap.y - 1][cap.x + 1].buildProgress).toBeLessThan(100);
    world.stepWorldTick();
    world.stepWorldTick();
    expect(world.tiles[cap.y - 1][cap.x + 1].buildProgress).toBeGreaterThan(30);
    expect(world.tiles[cap.y - 1][cap.x + 1].buildProgress).toBeLessThan(100);
    for (let i = 0; i < 6; i++) world.stepWorldTick();
    expect(world.tiles[cap.y - 1][cap.x + 1].buildProgress).toBe(100);

    // Add strong job & food anchors (Farms + 3x3 Office) and turn on infiniteMana to place a 3x3 Apartment
    world.infiniteMana = true;
    world.applyToolToTiles('civ_farm', [
      { x: cap.x + 2, y: cap.y - 1 },
      { x: cap.x + 3, y: cap.y - 1 },
      { x: cap.x + 4, y: cap.y - 1 },
    ]);
    for (let x = cap.x + 2; x <= cap.x + 4; x++) world.tiles[cap.y - 1][x].buildProgress = 100;
    const offDrag = world.computeDragTiles('civ_office', { x: cap.x + 2, y: cap.y + 1 }, { x: cap.x + 4, y: cap.y + 3 });
    expect(world.applyToolToTiles('civ_office', offDrag).appliedCount).toBe(1);

    const popBeforeTower = solaris.population;
    const aptDrag = world.computeDragTiles('civ_apartment', { x: cap.x + 6, y: cap.y + 1 }, { x: cap.x + 8, y: cap.y + 3 });
    expect(world.applyToolToTiles('civ_apartment', aptDrag).appliedCount).toBe(1);

    // 1) Immediate pioneer wave moved in right on placement!
    expect(solaris.population).toBeGreaterThan(popBeforeTower + 25);

    // 2) Desirability is high (>= 75) and 4 ticks rapidly fill the remaining housing capacity!
    const attract = computeCityAttractiveness(world, solaris);
    expect(attract.score).toBeGreaterThanOrEqual(72);
    expect(attract.projectedGrowthPerTick).toBeGreaterThanOrEqual(15);

    const popAfterPlace = solaris.population;
    for (let i = 0; i < 4; i++) world.stepWorldTick();
    expect(solaris.population).toBeGreaterThan(popAfterPlace + 40);
  });

  it('surfaces exact actionable BuildRecommendations for missing Power, full Housing, and low Food', () => {
    const world = new WorldState('living_pantheon', 903);
    world.infiniteMana = true;
    const solaris = world.getChosenCiv();
    solaris.autoBuild = false;
    solaris.era = 3;

    // 1) Starving food -> #1 recommendation is 'civ_farm'
    solaris.food = 6;
    let attract = computeCityAttractiveness(world, solaris);
    expect(attract.recommendations[0].toolId).toBe('civ_farm');

    // 2) Plenty of food, Housing Cap full, Age IV unpowered buildings -> recommends High-Rise ('civ_apartment') & Power ('civ_power')
    solaris.food = 400;
    solaris.residents = solaris.housingCap;
    world.recalculatePopAndCap();
    const cap = solaris.capital!;
    world.tiles[cap.y][cap.x + 1].structure = 'road';
    world.tiles[cap.y][cap.x + 1].buildProgress = 100;
    world.tiles[cap.y + 1][cap.x + 1].structure = 'apartment';
    world.tiles[cap.y + 1][cap.x + 1].ownerCivId = solaris.id;
    world.tiles[cap.y + 1][cap.x + 1].buildProgress = 100;
    evaluateCitySystems(world);

    attract = computeCityAttractiveness(world, solaris);
    const recTools = attract.recommendations.map((r) => r.toolId);
    expect(recTools).toContain('civ_power');
  });
});
