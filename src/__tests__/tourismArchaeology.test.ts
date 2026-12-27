import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  computeEconomyBreakdown,
  recalculateTerritories,
  stepCivilizationsTick,
} from '../sim/civAi.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import { computeRegionalCompetition } from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { createWorldMap } from '../sim/mapGen.ts';
import { excavateRuinsTile, maybeDiscoverTunnelArtifact } from '../sim/tourism.ts';
import { handleStructureDefeatedInCombat } from '../sim/warfare.ts';
import { EraId, MAP_SIZE, StructureType, Tile } from '../types.ts';
import { assertTourismInvariants, requireWave4R2 } from './support/e2eWave4Harness.ts';

function clearArena(world: WorldState, civId: number | null = null, elev: 0 | 1 | 2 = 1): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.elevation = elev;
      t.terrain = elev === 0 ? 'water' : 'grass';
      t.moisture = 40;
      t.fertility = 65;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = civId;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
      t.structureEra = 1;
      t.level = 1;
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.waterPipe = false;
      t.subwayTunnel = false;
      t.hasSubwayStation = false;
      t.hasRailCrossing = false;
      t.hasOverpass = false;
      t.isTunnel = false;
      t.historic = false;
      t.blockaded = false;
      t.drawbridgeOpen = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.districtId = null;
      t.pollution = 0;
      t.crimeRisk = 0;
      t.wasteLoad = 0;
      t.plagueTimer = 0;
      t.transitCoverage = 0;
      t.landValue = 45;
      t.builtYear = world.paceYear;
      t.ruinArtifactSeed = undefined;
      t.excavated = undefined;
      t.eventSurgeLoad = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.roadStyle = undefined;
      t.blightLevel = undefined;
    }
  }
  world.units = [];
  world.transitLines = [];
  world.tradeRoutes = [];
  world.districts = [];
}

function setStruct(
  world: WorldState,
  ox: number,
  oy: number,
  st: StructureType,
  civId: number,
  era: EraId = 3,
  opts?: {
    buildProgress?: number;
    powered?: boolean;
    watered?: boolean;
    roadConnected?: boolean;
    districtId?: number | null;
    historic?: boolean;
  }
): Tile {
  const fixed = getFixedMultiTileDims(st);
  const is2x2 = st === 'stadium' || st === 'opera_house' || st === 'botanical_dome';
  const w = fixed ? fixed.w : is2x2 ? 2 : 1;
  const h = fixed ? fixed.h : is2x2 ? 2 : 1;
  const def = STRUCTURE_DEFS[st];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.ownerCivId = civId;
      t.structure = st;
      t.structureEra = era;
      t.level = 1;
      t.maxHp = def.maxHp;
      t.hp = def.maxHp;
      t.buildProgress = opts?.buildProgress ?? 100;
      t.powered = opts?.powered ?? true;
      t.watered = opts?.watered ?? true;
      t.roadConnected = opts?.roadConnected ?? true;
      t.waterPipe = st === 'aqueduct' ? true : t.waterPipe;
      t.missingUtility = 'none';
      t.builtYear = world.paceYear;
      t.historic = opts?.historic ?? false;
      if (opts?.districtId !== undefined) t.districtId = opts.districtId;
      if (w > 1 || h > 1) {
        t.multiTileOrigin = { x: ox, y: oy };
        t.multiTileSize = { w, h };
      } else {
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      }
    }
  }
  return world.tiles[oy][ox];
}

function setupSoloArena(era: EraId = 3): { world: WorldState; civId: number } {
  const world = cachedWorldFromKey('tourismArch:living_pantheon:4242', () => new WorldState('living_pantheon', 4242));
  world.infiniteMana = true;
  clearArena(world, null, 1);
  for (const c of world.civs) {
    if (c.id !== world.chosenCivId) c.isAlive = false;
  }
  const civ = world.getChosenCiv();
  civ.isAlive = true;
  civ.era = era;
  civ.gold = 2000;
  civ.wood = 1000;
  civ.stone = 1000;
  civ.food = 1000;
  civ.knowledge = 500;
  civ.residents = 180;
  civ.capital = { x: 60, y: 60 };
  civ.cities = [{ x: 60, y: 60 }];
  civ.archaeology = undefined;
  civ.tourism = undefined;

  setStruct(world, 60, 60, 'town_hall', civ.id, era);
  setStruct(world, 62, 60, 'power_plant', civ.id, era);
  setStruct(world, 62, 61, 'aqueduct', civ.id, era);
  for (let x = 56; x <= 68; x++) {
    setStruct(world, x, 59, 'road', civ.id, era);
  }
  for (let y = 55; y <= 65; y++) {
    setStruct(world, 59, y, 'road', civ.id, era);
  }
  world.recalculatePopAndCap();
  return { world, civId: civ.id };
}

/** A stadium beside a road of bus stops with its own transit line, plus one unowned road tile inside the surge radius. */
function setupStadiumSurge() {
  const { world, civId } = setupSoloArena(3);
  world.getCiv(civId)!.autoBuild = false;
  world.autoCycleDay = false;
  world.dayTime = 0.88;

  setStruct(world, 60, 56, 'stadium', civId, 3);
  for (let x = 57; x <= 65; x++) {
    setStruct(world, x, 58, 'road', civId, 3);
    world.tiles[58][x].hasBusStop = true;
  }
  // Unowned road tile within 5 tiles of 2x2 stadium at (60, 56): (60, 51) is dist 5.0
  const unownedRoad = world.tiles[51][60];
  unownedRoad.structure = 'road';
  unownedRoad.ownerCivId = null;
  unownedRoad.buildProgress = 100;

  const customLine = world.createTransitLine({
    civId,
    mode: 'bus',
    from: { x: 57, y: 58 },
    to: { x: 65, y: 58 },
  })!;
  expect(customLine).not.toBeNull();
  return { world, civId, unownedRoad, customLine };
}

describe('Wave 4 R2 — Tourism, Archaeology & Nightlife Economy (F6–F10)', () => {
  it('F6: seeds deterministic ancient ruins far from spawns and uncovers relics via tunnels and ruins excavation (never combat rubble)', () => {
    const mapA = createWorldMap('living_pantheon', 2026);
    const mapB = createWorldMap('living_pantheon', 2026);
    const seededRuinsA: Tile[] = [];
    const seededRuinsB: Tile[] = [];
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        if (mapA.tiles[y][x].structure === 'ruins') seededRuinsA.push(mapA.tiles[y][x]);
        if (mapB.tiles[y][x].structure === 'ruins') seededRuinsB.push(mapB.tiles[y][x]);
      }
    }
    expect(seededRuinsA.length).toBeGreaterThanOrEqual(6);
    expect(seededRuinsA.map((t) => `${t.x},${t.y}:${t.ruinArtifactSeed}`)).toEqual(
      seededRuinsB.map((t) => `${t.x},${t.y}:${t.ruinArtifactSeed}`)
    );
    for (const r of seededRuinsA) {
      expect(r.ruinArtifactSeed).toBeGreaterThan(0);
      for (const s of mapA.spawns) {
        expect(Math.hypot(r.x - s.x, r.y - s.y)).toBeGreaterThanOrEqual(12);
      }
    }

    const { world, civId } = setupSoloArena(3);
    const civ = world.getCiv(civId)!;

    // 1) Subway tunnel excavation (3 tiles guarantees first tunnel relic)
    const subRes = world.applyToolToTiles('civ_subway', [
      { x: 56, y: 58 },
      { x: 57, y: 58 },
      { x: 58, y: 58 },
    ]);
    expect(subRes.appliedCount).toBe(3);
    expect(civ.archaeology?.artifacts.some((a) => a.source === 'tunnel')).toBe(true);

    // 2) Mountain tunnel bore uncovers relic
    for (let x = 70; x <= 72; x++) {
      world.tiles[58][x].elevation = 3;
      world.tiles[58][x].terrain = 'mountain';
    }
    world.applyTunnelBore(
      {
        entry: { x: 70, y: 58 },
        interior: [{ x: 71, y: 58 }],
        exit: { x: 72, y: 58 },
        axis: 'EW',
      },
      'road',
      'cobble',
      civId
    );
    expect(world.tiles[58][71].excavated).toBe(true);

    // 3) Territory expansion onto unowned ancient ruins brings them under player stewardship (Fund Dig vs Preserve Park)
    const ruinTile = world.tiles[60][68];
    ruinTile.structure = 'ruins';
    ruinTile.ownerCivId = null;
    ruinTile.ruinArtifactSeed = 98765;
    ruinTile.excavated = undefined;
    recalculateTerritories(world);
    expect(ruinTile.ownerCivId).toBe(civId);
    expect(ruinTile.excavated).toBeUndefined();
    civ.gold = Math.max(civ.gold, 100);
    expect(world.fundRuinsDig(68, 60).ok).toBe(true);
    expect(ruinTile.excavated).toBe(true);
    expect(civ.archaeology?.artifacts.some((a) => a.source === 'ruins')).toBe(true);

    // 4) Zoning onto an unexplored ruin leaves it for the player to choose about; after a dig the town builds on it
    const zoneRuin = world.tiles[58][60];
    zoneRuin.structure = 'ruins';
    zoneRuin.ownerCivId = civId;
    zoneRuin.ruinArtifactSeed = 54321;
    zoneRuin.excavated = undefined;
    zoneRuin.watered = true;
    zoneRuin.powered = true;
    zoneRuin.roadConnected = true;
    const countBeforeZone = civ.archaeology?.artifacts.length ?? 0;
    const zRes = world.applyToolToTiles('zone_res', [{ x: 60, y: 58 }]);
    expect(zRes.appliedCount).toBeGreaterThanOrEqual(1);
    expect(zoneRuin.excavated).toBeUndefined();
    expect(civ.archaeology?.artifacts.length ?? 0).toBe(countBeforeZone);

    zoneRuin.zone = 'residential';
    zoneRuin.zoneDensity = 1;
    stepCivilizationsTick(world);
    expect(zoneRuin.structure).toBe('ruins');
    civ.gold = Math.max(civ.gold, 100);
    expect(world.fundRuinsDig(60, 58).ok).toBe(true);
    expect(civ.archaeology?.artifacts.length ?? 0).toBe(countBeforeZone + 1);

    stepCivilizationsTick(world);
    expect(zoneRuin.structure).not.toBe('ruins');
    expect(zoneRuin.structure).not.toBe('none');

    // 5) Anti-exploit: combat/disaster rubble CANNOT be farmed for relics
    setStruct(world, 64, 60, 'house', civId, 3);
    world.destroyStructureAt(64, 60, true);
    expect(world.tiles[60][64].structure).toBe('ruins');
    expect(world.tiles[60][64].excavated).toBe(true);
    const beforeDemolishClear = civ.archaeology?.artifacts.length ?? 0;
    expect(excavateRuinsTile(world, civ, world.tiles[60][64])).toBeNull();
    world.applyToolToTiles('smite_clear', [{ x: 64, y: 60 }]);
    expect(civ.archaeology?.artifacts.length ?? 0).toBe(beforeDemolishClear);

    // Wall breach rubble also marked excavated
    setStruct(world, 65, 60, 'wall', civId, 3);
    handleStructureDefeatedInCombat(world, 65, 60, null, true);
    expect(world.tiles[60][65].structure).toBe('ruins');
    expect(world.tiles[60][65].excavated).toBe(true);
    expect(excavateRuinsTile(world, civ, world.tiles[60][65])).toBeNull();
  });

  it('F7: supports museum/cathedral curations, themed set bonuses, heritage synergy, demolition cleanup, and snapshot/packed round-trip', () => {
    const { world, civId } = setupSoloArena(3);
    const civ = world.getCiv(civId)!;

    // Create a Heritage Quarter district around (60, 56) -> 2x2 museum at (60, 56), 2x2 cathedral at (63, 56)
    const dist = world.createDistrict(civId, 'Old Quarter');
    for (let y = 55; y <= 58; y++) {
      for (let x = 59; x <= 66; x++) {
        world.tiles[y][x].districtId = dist.id;
        world.tiles[y][x].historic = true;
        world.tiles[y][x].builtYear = Math.max(1, world.paceYear - 35);
      }
    }
    // Unfinished museum (< 80% progress) must reject slotting
    setStruct(world, 60, 56, 'museum', civId, 3, { buildProgress: 50, districtId: dist.id, historic: true });
    setStruct(world, 63, 56, 'cathedral', civId, 3, { buildProgress: 100, districtId: dist.id, historic: true });
    for (let x = 60; x <= 65; x++) {
      setStruct(world, x, 55, 'house', civId, 3, { districtId: dist.id, historic: true });
    }

    // Seed 4 artifacts (3 matching ancient_solar + 1 arcane_astral)
    civ.archaeology = {
      artifacts: [
        { id: 'sol-1', name: 'Solar Sundial Disc', theme: 'ancient_solar', source: 'ruins', discoveredTick: 1 },
        { id: 'sol-2', name: 'Aureate Astrolabe', theme: 'ancient_solar', source: 'ruins', discoveredTick: 2 },
        { id: 'sol-3', name: 'Helios Diadem', theme: 'ancient_solar', source: 'tunnel', discoveredTick: 3 },
        { id: 'arc-1', name: 'Astral Tablet', theme: 'arcane_astral', source: 'tunnel', discoveredTick: 4 },
      ],
      slots: [],
      activeSetCount: 0,
      totalTourismBonus: 0,
      totalLoreBonus: 0,
      totalFaithBonus: 0,
    };

    expect(world.slotArtifact(civId, 'sol-1', 60, 56)).toBe(false); // buildProgress 50 < 80
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        world.tiles[56 + dy][60 + dx].buildProgress = 100;
      }
    }

    // Wrong civ rejected
    expect(world.slotArtifact(99, 'sol-1', 60, 56)).toBe(false);

    // Non-landmark tile rejected
    expect(world.slotArtifact(civId, 'sol-1', 60, 60)).toBe(false);

    // Establish Heritage Quarter before evaluating baseline
    evaluateCitySystems(world, { advanceNeighborhoodTick: true });
    const lvBeforeCuration = world.tiles[57][60].landValue ?? 0;
    const econBefore = computeEconomyBreakdown(world, civ);

    // Slot using non-anchor cell (61, 57) of 2x2 museum -> normalizes to (60, 56)
    expect(world.slotArtifact(civId, 'sol-1', 61, 57)).toBe(true);
    expect(civ.archaeology.artifacts[0].slottedAt).toEqual({ x: 60, y: 56, structure: 'museum' });

    expect(world.slotArtifact(civId, 'sol-2', 60, 56)).toBe(true);
    expect(world.slotArtifact(civId, 'sol-3', 60, 56)).toBe(true);
    // Capacity is 3 -> 4th artifact rejected at museum, accepted at cathedral
    expect(world.slotArtifact(civId, 'arc-1', 60, 56)).toBe(false);
    expect(world.slotArtifact(civId, 'arc-1', 63, 56)).toBe(true);

    evaluateCitySystems(world);
    const museumSlot = civ.archaeology.slots.find((s) => s.x === 60 && s.y === 56)!;
    expect(museumSlot.setBonusActive).toBe(true);
    expect(museumSlot.activeThemeSet).toBe('ancient_solar');
    expect(museumSlot.slottedArtifactIds).toHaveLength(3);
    expect(museumSlot.tourismBonus).toBeGreaterThan(20);
    expect(civ.archaeology.activeSetCount).toBe(1);
    expect(civ.archaeology.totalLoreBonus).toBeGreaterThan(0);
    expect(civ.archaeology.totalFaithBonus).toBeGreaterThan(0);

    const lvAfterCuration = world.tiles[57][60].landValue ?? 0;
    expect(lvAfterCuration).toBeGreaterThanOrEqual(lvBeforeCuration);

    const econAfter = computeEconomyBreakdown(world, civ);
    expect(econAfter.lorePerTick).toBeGreaterThan(econBefore.lorePerTick);
    expect(econAfter.goldPerTick).toBeGreaterThan(econBefore.goldPerTick);

    // Snapshot & packed serialization round-trip preserves R2 Tile + Civ fields
    world.tiles[59][60].eventSurgeLoad = 35;
    world.tiles[58][61].ruinArtifactSeed = 777111;
    world.tiles[58][61].excavated = true;

    const rawSnap = world.toSnapshot();
    expect(rawSnap.tiles[59][60].eventSurgeLoad).toBe(35);
    const snapRestored = new WorldState();
    snapRestored.restoreFromSnapshot(rawSnap, true);
    expect(snapRestored.tiles[59][60].eventSurgeLoad).toBe(35);
    expect(snapRestored.tiles[58][61].ruinArtifactSeed).toBe(777111);
    expect(snapRestored.tiles[58][61].excavated).toBe(true);
    expect(snapRestored.getCiv(civId)?.archaeology?.activeSetCount).toBe(1);

    const packedJson = world.serialize();
    const packedParsed = JSON.parse(packedJson) as { tileExtras: Array<[number, Record<string, unknown>]> };
    const eslPair = packedParsed.tileExtras.find(([idx]) => idx === 59 * MAP_SIZE + 60);
    expect(eslPair?.[1].esl).toBe(35);
    const packedRestored = WorldState.deserialize(packedJson);
    expect(packedRestored.tiles[58][61].ruinArtifactSeed).toBe(777111);
    expect(packedRestored.tiles[58][61].excavated).toBe(true);
    expect(packedRestored.getCiv(civId)?.archaeology?.slots.length).toBeGreaterThanOrEqual(2);

    // Unslot & demolition cleanup
    expect(world.unslotArtifact(civId, 'arc-1')).toBe(true);
    expect(civ.archaeology.artifacts.find((a) => a.id === 'arc-1')?.slottedAt).toBeUndefined();

    world.destroyStructureAt(60, 56, false);
    expect(civ.archaeology.artifacts.every((a) => a.slottedAt === undefined)).toBe(true);
    expect(civ.archaeology.activeSetCount).toBe(0);
  });

  it('F8: arrives tourists via Ferry, Grand Central, Highway, and Airdock and feeds regional tourismSharePct', () => {
    const { world, civId } = setupSoloArena(3);
    const civ = world.getCiv(civId)!;

    // Baseline: no gateways -> all 4 gateway arrivals strictly 0
    let sys = evaluateCitySystems(world).get(civId)!;
    assertTourismInvariants(civ, sys);
    expect(sys.tourism!.visitorsTotal).toBe(0);
    expect(sys.tourism!.arrivalsByGateway).toEqual({
      ferry: 0,
      grandCentral: 0,
      highway: 0,
      airdock: 0,
    });

    // 1) Add Ferry Terminal + water channel
    for (let x = 50; x <= 55; x++) {
      world.tiles[60][x].elevation = 0;
      world.tiles[60][x].terrain = 'water';
      world.tiles[60][x].ownerCivId = civId;
    }
    setStruct(world, 56, 60, 'ferry_terminal', civId, 3);
    sys = evaluateCitySystems(world).get(civId)!;
    expect(sys.tourism!.arrivalsByGateway.ferry).toBeGreaterThan(0);
    expect(sys.tourism!.arrivalsByGateway.grandCentral).toBe(0);

    // 2) Add Grand Central + rail line
    setStruct(world, 60, 62, 'grand_central', civId, 3);
    setStruct(world, 61, 62, 'rail_track', civId, 3);
    setStruct(world, 62, 62, 'train_station', civId, 3);
    sys = evaluateCitySystems(world).get(civId)!;
    expect(sys.tourism!.arrivalsByGateway.grandCentral).toBeGreaterThan(0);

    // 3) Add Highway corridor
    setStruct(world, 64, 59, 'road', civId, 3);
    world.tiles[59][64].roadStyle = 'highway';
    setStruct(world, 65, 59, 'road', civId, 3);
    world.tiles[59][65].roadStyle = 'highway';
    sys = evaluateCitySystems(world).get(civId)!;
    expect(sys.tourism!.arrivalsByGateway.highway).toBeGreaterThan(0);

    // 4) Add Airdock
    setStruct(world, 64, 62, 'airdock', civId, 3);
    sys = evaluateCitySystems(world).get(civId)!;
    expect(sys.tourism!.arrivalsByGateway.airdock).toBeGreaterThan(0);
    const visitorsBase = sys.tourism!.visitorsTotal;
    assertTourismInvariants(civ, sys);

    // Adding Museum + Opera House scales culturalAppealScore and visitorsTotal upward
    setStruct(world, 56, 56, 'museum', civId, 3);
    setStruct(world, 60, 56, 'opera_house', civId, 3);
    sys = evaluateCitySystems(world).get(civId)!;
    expect(sys.tourism!.culturalAppealScore).toBeGreaterThan(20);
    expect(sys.tourism!.visitorsTotal).toBeGreaterThan(visitorsBase);
    assertTourismInvariants(civ, sys);

    // Solo world regional competition -> tourismSharePct === 100
    const soloComp = computeRegionalCompetition(world, new Map([[civId, sys]]));
    expect(soloComp.get(civId)!.tourismSharePct).toBe(100);

    // Multi-civ world: high tourism gateway city captures dominant tourismSharePct
    const rival = world.civs.find((c) => c.id !== civId)!;
    rival.isAlive = true;
    rival.era = 3;
    rival.residents = 180;
    rival.population = 180;
    rival.capital = { x: 180, y: 180 };
    rival.cities = [{ x: 180, y: 180 }];
    setStruct(world, 180, 180, 'town_hall', rival.id, 3);
    const multiSys = evaluateCitySystems(world);
    const multiComp = computeRegionalCompetition(world, multiSys);
    const myShare = multiComp.get(civId)!.tourismSharePct;
    const rivalShare = multiComp.get(rival.id)!.tourismSharePct;
    expect(myShare).toBeGreaterThan(rivalShare);
    expect(myShare + rivalShare).toBe(100);
  });

  it('F9: computes tourism_leisure and Nightlife gold spending with crime/blight damping and treasury yield wiring', () => {
    const { world, civId } = setupSoloArena(3);
    const civ = world.getCiv(civId)!;
    world.dayTime = 0.45; // midday: nightFactor === 0

    const dist = world.createDistrict(civId, 'Marina Strip');
    dist.specialization = 'tourism_leisure';
    setStruct(world, 57, 60, 'tavern', civId, 3, { districtId: dist.id });
    setStruct(world, 58, 60, 'emporium', civId, 3, { districtId: dist.id });
    setStruct(world, 57, 61, 'park', civId, 3, { districtId: dist.id });
    setStruct(world, 60, 56, 'opera_house', civId, 3, { districtId: dist.id });

    let sys = evaluateCitySystems(world).get(civId)!;
    expect(sys.tourism!.leisureDistrictGold).toBeGreaterThan(0);
    expect(sys.tourism!.isNightlifeActive).toBe(false);
    expect(sys.tourism!.nightlifeGold).toBe(0);
    const goldMidday = computeEconomyBreakdown(world, civ, sys).goldPerTick;

    // Adding an airdock increases visitors -> scales leisureDistrictGold higher
    setStruct(world, 64, 62, 'airdock', civId, 3);
    sys = evaluateCitySystems(world).get(civId)!;
    const leisureWithVisitors = sys.tourism!.leisureDistrictGold;
    expect(leisureWithVisitors).toBeGreaterThan(0);

    // Nighttime + night_markets ordinance + night_owl transit + grand_casino_strip activates Nightlife spending
    world.dayTime = 0.9;
    civ.ordinances.night_markets = true;
    civ.activeDeals = [{ id: 'grand_casino_strip', active: true, acceptedYear: world.paceYear }];
    world.createTransitLine({
      civId,
      mode: 'bus',
      from: { x: 56, y: 59 },
      to: { x: 66, y: 59 },
      schedule: 'night_owl',
    });

    // High crime damps nightlifeGold compared to clean policed city
    for (let i = 0; i < 4; i++) world.stepWorldTick();
    sys = evaluateCitySystems(world).get(civId)!;
    const unpolicedDamping = sys.tourism!.crimeNightlifeDamping;
    const unpolicedNightGold = sys.tourism!.nightlifeGold;
    expect(sys.tourism!.isNightlifeActive).toBe(true);
    expect(unpolicedNightGold).toBeGreaterThan(0);
    expect(unpolicedDamping).toBeLessThan(1);

    // Add police precincts to suppress crime -> damping improves and nightlifeGold rises
    setStruct(world, 58, 61, 'police_station', civId, 3);
    setStruct(world, 61, 61, 'police_station', civId, 3);
    for (let i = 0; i < 6; i++) world.stepWorldTick();
    sys = evaluateCitySystems(world).get(civId)!;
    expect(sys.tourism!.crimeNightlifeDamping).toBeGreaterThan(unpolicedDamping);
    expect(sys.tourism!.nightlifeGold).toBeGreaterThan(unpolicedNightGold);

    const goldNight = computeEconomyBreakdown(world, civ, sys).goldPerTick;
    expect(goldNight).toBeGreaterThan(goldMidday);
    requireWave4R2(civ, sys);
  });

  it('F10: cycles Stadium and Opera House through event and post_event_surge, spiking road traffic/bottlenecks and transit ridership', () => {
    const { world, civId } = setupSoloArena(3);
    const civ = world.getCiv(civId)!;
    civ.autoBuild = false;
    world.dayTime = 0.88; // evening/night event cadence

    // Create a road corridor & bus/tram transit line right next to a 2x2 stadium at (60, 56) and 2x2 opera_house at (63, 56)
    setStruct(world, 60, 56, 'stadium', civId, 3);
    setStruct(world, 63, 56, 'opera_house', civId, 3);
    for (let x = 57; x <= 65; x++) {
      setStruct(world, x, 58, 'road', civId, 3);
      world.tiles[58][x].hasBusStop = true;
    }
    world.createTransitLine({
      civId,
      mode: 'bus',
      from: { x: 57, y: 58 },
      to: { x: 65, y: 58 },
      stops: [
        { x: 60, y: 58 },
        { x: 63, y: 58 },
      ],
    });

    let idleTraffic = 0;
    let idleRidership = 0;
    let sawEvent = false;
    let sawPostEventSurge = false;
    let sawOperaSurge = false;
    let surgeTraffic = 0;
    let surgeRidership = 0;
    let surgeFare = 0;
    let maxRoadSurgeLoad = 0;
    let maxBottleneckDelay = 0;

    // Initial tick 0 evaluation -> idle
    const initSys = evaluateCitySystems(world).get(civId)!;
    idleTraffic = world.tiles[58][60].trafficLoad ?? 0;
    idleRidership = civ.commuteStats?.transitRidership ?? 0;
    expect(initSys.tourism!.activeEventSurges.length).toBe(2);

    for (let tick = 0; tick < 135; tick++) {
      world.stepWorldTick();
      const sys = evaluateCitySystems(world).get(civId)!;
      assertTourismInvariants(civ, sys);
      const stadiumVenue = sys.tourism!.activeEventSurges.find((v) => v.structure === 'stadium');
      const operaVenue = sys.tourism!.activeEventSurges.find((v) => v.structure === 'opera_house');
      if (stadiumVenue?.phase === 'event') sawEvent = true;
      if (operaVenue?.phase === 'post_event_surge') sawOperaSurge = true;
      if (stadiumVenue?.phase === 'post_event_surge') {
        sawPostEventSurge = true;
        surgeTraffic = Math.max(surgeTraffic, world.tiles[58][60].trafficLoad ?? 0);
        maxRoadSurgeLoad = Math.max(maxRoadSurgeLoad, world.tiles[58][60].eventSurgeLoad ?? 0);
        maxBottleneckDelay = Math.max(maxBottleneckDelay, world.tiles[58][60].bottleneckDelaySec ?? 0);
        surgeRidership = Math.max(surgeRidership, civ.commuteStats?.transitRidership ?? 0);
        surgeFare = Math.max(surgeFare, civ.commuteStats?.transitFareGold ?? 0);
        expect(sys.tourism!.eventTransitRidershipBoost).toBeGreaterThan(0);
        expect(sys.tourism!.eventSurgeCongestionTiles).toBeGreaterThan(0);
      }
      if (sawPostEventSurge && sawOperaSurge) break;
    }

    expect(sawEvent).toBe(true);
    expect(sawPostEventSurge).toBe(true);
    expect(sawOperaSurge).toBe(true);
    expect(maxRoadSurgeLoad).toBeGreaterThanOrEqual(20);
    expect(surgeTraffic).toBeGreaterThan(idleTraffic);
    expect(surgeRidership).toBeGreaterThan(idleRidership);
    expect(surgeFare).toBeGreaterThan(0);
    expect(maxBottleneckDelay).toBeGreaterThan(0);
  });

  it('F10 regression: custom transit line riders are idempotent per tick and return to exact baseline on idle, and unowned road eventSurgeLoad clears cleanly', () => {
    const { world, civId, unownedRoad, customLine } = setupStadiumSurge();
    const civ = world.getCiv(civId)!;
    const baselineRiders = customLine.riders;
    expect(customLine.customEdited).toBe(true);
    expect(customLine.eventSurgeRiders).toBeUndefined();

    const initSys = evaluateCitySystems(world).get(civId)!;
    const baselineRidership = civ.commuteStats?.transitRidership ?? 0;
    const baselineFare = civ.commuteStats?.transitFareGold ?? 0;
    expect(initSys.tourism!.activeEventSurges[0].phase).toBe('idle');
    expect(unownedRoad.eventSurgeLoad).toBeUndefined();

    let sawSurge = false;
    let sawReturnedIdle = false;
    let maxSurgeLineRiders = baselineRiders;
    let maxSurgeUnownedLoad = 0;

    for (let tick = 0; tick < 160; tick++) {
      world.stepWorldTick();
      // Keep unowned road unowned in case territory check runs
      unownedRoad.ownerCivId = null;

      const sys1 = evaluateCitySystems(world).get(civId)!;
      const line1 = world.transitLines.find((l) => l.id === customLine.id)!;
      const ridersAfter1 = line1.riders;
      const ridershipAfter1 = civ.commuteStats?.transitRidership ?? 0;
      const fareAfter1 = civ.commuteStats?.transitFareGold ?? 0;

      // Calling evaluateCitySystems multiple times on the same tick must be 100% idempotent
      const sys2 = evaluateCitySystems(world).get(civId)!;
      evaluateCitySystems(world);
      const line2 = world.transitLines.find((l) => l.id === customLine.id)!;
      expect(line2.riders).toBe(ridersAfter1);
      expect(civ.commuteStats?.transitRidership ?? 0).toBe(ridershipAfter1);
      expect(civ.commuteStats?.transitFareGold ?? 0).toBe(fareAfter1);
      expect(sys2.tourism!.eventTransitRidershipBoost).toBe(sys1.tourism!.eventTransitRidershipBoost);

      const phase = sys1.tourism!.activeEventSurges.find((v) => v.structure === 'stadium')?.phase;
      if (phase === 'post_event_surge') {
        sawSurge = true;
        maxSurgeLineRiders = Math.max(maxSurgeLineRiders, line2.riders);
        maxSurgeUnownedLoad = Math.max(maxSurgeUnownedLoad, unownedRoad.eventSurgeLoad ?? 0);
        expect(line2.riders).toBeGreaterThan(baselineRiders);
        expect(line2.eventSurgeRiders).toBe(line2.riders - baselineRiders);
        expect(unownedRoad.eventSurgeLoad ?? 0).toBeGreaterThan(0);
        expect(ridershipAfter1).toBeGreaterThan(baselineRidership);
        expect(fareAfter1).toBeGreaterThan(baselineFare);

        // Snapshot & restore mid-surge preserves baseline + eventSurgeRiders without compounding
        const midSnap = world.toSnapshot();
        const midRestored = new WorldState();
        midRestored.restoreFromSnapshot(midSnap, false);
        const restoredLine = midRestored.transitLines.find((l) => l.id === customLine.id)!;
        expect(restoredLine.riders).toBe(line2.riders);
        expect(restoredLine.eventSurgeRiders).toBe(line2.eventSurgeRiders);
      } else if (sawSurge && phase === 'idle') {
        sawReturnedIdle = true;
        expect(line2.riders).toBe(baselineRiders);
        expect(line2.eventSurgeRiders).toBeUndefined();
        expect(civ.commuteStats?.transitRidership ?? 0).toBe(baselineRidership);
        expect(civ.commuteStats?.transitFareGold ?? 0).toBe(baselineFare);
        expect(unownedRoad.eventSurgeLoad).toBeUndefined();
        break;
      }
    }

    expect(sawSurge).toBe(true);
    expect(sawReturnedIdle).toBe(true);
    expect(maxSurgeLineRiders).toBeGreaterThan(baselineRiders);
    expect(maxSurgeUnownedLoad).toBeGreaterThan(0);
  }, 180_000);

  // Its own world: waiting out the cooldown to a second game made one test run past the time limit on a busy machine
  it('F10 regression: demolishing a stadium mid-surge clears unowned road eventSurgeLoad and restores the custom line baseline', () => {
    const { world, civId, unownedRoad, customLine } = setupStadiumSurge();
    const baselineRiders = customLine.riders;
    for (let t = 0; t < 135; t++) {
      world.stepWorldTick();
      unownedRoad.ownerCivId = null;
      const p = evaluateCitySystems(world).get(civId)!.tourism!.activeEventSurges[0]?.phase;
      if (p === 'post_event_surge') break;
    }
    expect(unownedRoad.eventSurgeLoad ?? 0).toBeGreaterThan(0);
    world.destroyStructureAt(60, 56, false);
    evaluateCitySystems(world);
    expect(unownedRoad.eventSurgeLoad).toBeUndefined();
    const afterDemoLine = world.transitLines.find((l) => l.id === customLine.id)!;
    expect(afterDemoLine.riders).toBe(baselineRiders);
    expect(afterDemoLine.eventSurgeRiders).toBeUndefined();
  });

  it('F6/F7/F10 regression: surface demolition preserves subwayTunnel excavated state, last-city conquest clears dead-civ curations, and war cuts cross-civ ferry surge cleanly', () => {
    const { world, civId } = setupSoloArena(3);
    const civ = world.getCiv(civId)!;
    civ.doctrine = 'conquest';

    // 1) Demolishing a surface building above a subwayTunnel does NOT reset t.excavated
    const subTile = world.tiles[61][58];
    subTile.ownerCivId = civId;
    subTile.subwayTunnel = true;
    subTile.excavated = true;
    setStruct(world, 58, 61, 'house', civId, 3);
    world.destroyStructureAt(58, 61, false);
    expect(subTile.subwayTunnel).toBe(true);
    expect(subTile.excavated).toBe(true);
    expect(maybeDiscoverTunnelArtifact(world, civ, subTile, 'subway')).toBeNull();

    // 2) Capturing an enemy's final city cleans up its lost museum slottedAt curations
    const rival = world.civs.find((c) => c.id !== civId)!;
    rival.isAlive = true;
    rival.era = 3;
    rival.residents = 120;
    rival.population = 120;
    rival.capital = { x: 180, y: 180 };
    rival.cities = [{ x: 180, y: 180 }];
    setStruct(world, 180, 180, 'town_hall', rival.id, 3);
    setStruct(world, 180, 176, 'museum', rival.id, 3);
    rival.archaeology = {
      artifacts: [
        { id: 'rival-art-1', name: 'Consular Laurel Seal', theme: 'imperial_civic', source: 'ruins', discoveredTick: 1 },
      ],
      slots: [],
      activeSetCount: 0,
      totalTourismBonus: 0,
      totalLoreBonus: 0,
      totalFaithBonus: 0,
    };
    expect(world.slotArtifact(rival.id, 'rival-art-1', 180, 176)).toBe(true);
    expect(rival.archaeology.artifacts[0].slottedAt).toEqual({ x: 180, y: 176, structure: 'museum' });

    handleStructureDefeatedInCombat(world, 180, 180, civId);
    expect(rival.isAlive).toBe(false);
    expect(world.tiles[176][180].ownerCivId).toBe(civId);
    expect(rival.archaeology.artifacts[0].slottedAt).toBeUndefined();
    expect(rival.archaeology.slots).toEqual([]);

    // 3) Cross-civ ferry-x-* war declaration mid-surge tears down the ferry and leaves no stale boost
    rival.isAlive = true;
    rival.cities = [{ x: 180, y: 180 }];
    rival.capital = { x: 180, y: 180 };
    setStruct(world, 180, 180, 'town_hall', rival.id, 3);
    setStruct(world, 182, 180, 'power_plant', rival.id, 3);
    civ.relations[rival.id] = 'trade';
    rival.relations[civId] = 'trade';

    // Connect (60, 63) -> (69, 63) with an unobstructed water channel and two ferry terminals
    for (let x = 61; x <= 68; x++) {
      world.tiles[63][x].elevation = 0;
      world.tiles[63][x].terrain = 'water';
      world.tiles[63][x].structure = 'none';
    }
    setStruct(world, 60, 63, 'ferry_terminal', civId, 3);
    setStruct(world, 69, 63, 'ferry_terminal', rival.id, 3);
    setStruct(world, 60, 56, 'stadium', civId, 3);
    world.autoCycleDay = false;
    world.dayTime = 0.88;

    let sawCrossFerrySurge = false;
    for (let tick = 0; tick < 135; tick++) {
      world.stepWorldTick();
      const crossFerry = world.transitLines.find((l) => l.id.startsWith('ferry-x-'));
      const sys = evaluateCitySystems(world).get(civId)!;
      if (crossFerry && (sys.tourism?.eventTransitRidershipBoost ?? 0) > 0) {
        sawCrossFerrySurge = true;
        break;
      }
    }
    expect(sawCrossFerrySurge).toBe(true);

    // Declare war mid-surge -> cross-civ ferry torn down, boost returns cleanly to 0
    civ.relations[rival.id] = 'war';
    rival.relations[civId] = 'war';
    const postWarSys = evaluateCitySystems(world).get(civId)!;
    expect(world.transitLines.some((l) => l.id.startsWith('ferry-x-'))).toBe(false);
    expect(postWarSys.tourism!.eventTransitRidershipBoost).toBe(0);
  });

  it('F6 regression: mountain tunnel bore + smite_clear, mountain civ_road + smite_clear, and surface demolition over tunnelTube preserve excavated state and prevent artifact farming', () => {
    const { world, civId } = setupSoloArena(3);
    const civ = world.getCiv(civId)!;

    // 1) Multi-round applyTunnelBore -> smite_clear -> re-bore on the same mountain tiles
    const boreCoords: Array<{ x: number; y: number }> = [];
    for (let x = 48; x <= 56; x++) {
      world.tiles[50][x].elevation = 3;
      world.tiles[50][x].terrain = 'mountain';
      world.tiles[50][x].ownerCivId = civId;
      boreCoords.push({ x, y: 50 });
    }
    const boreSpec = {
      entry: { x: 48, y: 50 },
      interior: boreCoords.slice(1, -1),
      exit: { x: 56, y: 50 },
      axis: 'EW' as const,
    };

    world.applyTunnelBore(boreSpec, 'road', 'cobble', civId);
    const artifactsAfterRound1 = civ.archaeology?.artifacts.length ?? 0;
    const excavatedCountAfterRound1 = civ.archaeology?.tunnelTilesExcavated ?? 0;
    expect(artifactsAfterRound1).toBeGreaterThanOrEqual(1);
    expect(excavatedCountAfterRound1).toBe(boreCoords.length);
    for (const c of boreCoords) {
      expect(world.tiles[c.y][c.x].excavated).toBe(true);
    }

    for (let round = 0; round < 5; round++) {
      world.applyToolToTiles('smite_clear', boreCoords);
      for (const c of boreCoords) {
        expect(world.tiles[c.y][c.x].structure).toBe('none');
        expect(world.tiles[c.y][c.x].isTunnel).toBe(false);
        expect(world.tiles[c.y][c.x].tunnelTube).toBeUndefined();
        expect(world.tiles[c.y][c.x].excavated).toBe(true);
      }
      world.applyTunnelBore(boreSpec, 'road', 'cobble', civId);
      expect(civ.archaeology?.artifacts.length ?? 0).toBe(artifactsAfterRound1);
      expect(civ.archaeology?.tunnelTilesExcavated ?? 0).toBe(excavatedCountAfterRound1);
    }

    // 2) Repeated mountain civ_road -> smite_clear -> civ_road on the same mountain tile
    const mtTile = world.tiles[48][48];
    mtTile.elevation = 3;
    mtTile.terrain = 'mountain';
    mtTile.ownerCivId = civId;
    const roadArtifactsBefore = civ.archaeology?.artifacts.length ?? 0;
    const roadExcavatedBefore = civ.archaeology?.tunnelTilesExcavated ?? 0;

    world.applyToolToTiles('civ_road', [{ x: 48, y: 48 }]);
    expect(mtTile.excavated).toBe(true);
    const roadArtifactsAfterFirst = civ.archaeology?.artifacts.length ?? 0;
    const roadExcavatedAfterFirst = civ.archaeology?.tunnelTilesExcavated ?? 0;
    expect(roadExcavatedAfterFirst).toBe(roadExcavatedBefore + 1);

    for (let round = 0; round < 10; round++) {
      world.applyToolToTiles('smite_clear', [{ x: 48, y: 48 }]);
      expect(mtTile.structure).toBe('none');
      expect(mtTile.excavated).toBe(true);
      world.applyToolToTiles('civ_road', [{ x: 48, y: 48 }]);
      expect(mtTile.excavated).toBe(true);
      expect(civ.archaeology?.artifacts.length ?? 0).toBe(roadArtifactsAfterFirst);
      expect(civ.archaeology?.tunnelTilesExcavated ?? 0).toBe(roadExcavatedAfterFirst);
    }
    expect(roadArtifactsAfterFirst).toBeGreaterThanOrEqual(roadArtifactsBefore);

    // 3) Demolishing a surface building above a tunnelTube tile preserves t.excavated
    const tubeTile = world.tiles[61][62];
    tubeTile.ownerCivId = civId;
    tubeTile.isTunnel = true;
    tubeTile.tunnelTube = {
      groupId: 999,
      kind: 'rail',
      axis: 'EW',
      roadDir: 2,
      ownerCivId: civId,
      isPortal: false,
    };
    tubeTile.excavated = true;
    setStruct(world, 62, 61, 'house', civId, 3);
    world.destroyStructureAt(62, 61, false);
    expect(tubeTile.excavated).toBe(true);
    expect(maybeDiscoverTunnelArtifact(world, civ, tubeTile, 'mountain_tunnel')).toBeNull();
  }); // 31 applyToolToTiles calls, each ~0.35 s of whole-map undo snapshot/diff
});
