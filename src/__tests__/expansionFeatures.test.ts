import { describe, expect, it } from 'vitest';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { TOOL_DEFS } from '../sim/constants.ts';
import { computeActiveDealsEffects, generateAdvisorPetition } from '../sim/deals.ts';
import { WorldState } from '../sim/engine.ts';
import { computeCreditRating, getTotalBondDebt } from '../sim/finance.ts';
import { generateCityHeadlines } from '../sim/newsTicker.ts';
import { SCENARIO_ORDER, evaluateScenarioProgress } from '../sim/scenarios.ts';
import { SHOWCASE_OFFSET, createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

describe('Milestone 5 — News Ticker, Business Deals, Terraforming, District Themes, Bonds & Scenarios', () => {
  it('generates actionable NewsHeadlines reflecting bottlenecks, potholes, petitions, and transit', () => {
    const world = new WorldState();
    const civ = world.getChosenCiv();
    civ.era = 3;
    civ.commuteStats = {
      civId: civ.id,
      totalDailyTrips: 120,
      avgCommuteMin: 11,
      modeSplitPct: {
        walk: 10,
        bike: 0,
        car: 40,
        highway: 15,
        park_and_ride: 5,
        bus: 15,
        tram: 5,
        subway: 5,
        rail: 5,
        ferry: 0,
        water_taxi: 0,
        hsr: 0,
        gondola: 0,
      },
      freightRailSharePct: 30,
      parkAndRideTransfers: 18,
      transitRidership: 45,
      transitFareGold: 12,
      transitUpkeepGold: 8,
      fareboxRecoveryPct: 150,
      totalTollGold: 6,
      avgRoadCondition: 78,
      potholedRoadCount: 3,
      avgNoise: 58,
      topBottlenecks: [{ x: 30, y: 30, delaySec: 22, vcRatio: 1.4 }],
    };
    world.pendingPetition = generateAdvisorPetition(world);
    const headlines = generateCityHeadlines(world);
    expect(headlines.length).toBeGreaterThanOrEqual(4);
    expect(headlines.some((h) => h.actionKind === 'petition')).toBe(true);
    expect(headlines.some((h) => h.actionKind === 'route_query' && h.focusTile?.x === 30)).toBe(true);
    expect(headlines.some((h) => h.text.includes('Potholes'))).toBe(true);
  });

  it('supports signing and repealing all 6 Business Deals with upfront grants & ongoing gold effects', () => {
    const world = new WorldState();
    const civ = world.getChosenCiv();
    civ.era = 3;
    const goldBefore = civ.gold;

    expect(world.acceptDeal('toll_bridge_charter')).toBe(true);
    expect(world.acceptDeal('grand_casino_strip')).toBe(true);
    expect(civ.gold).toBeGreaterThanOrEqual(goldBefore + 210 + 320);

    const eff = computeActiveDealsEffects(civ);
    expect(eff.activeIds).toContain('toll_bridge_charter');
    expect(eff.activeIds).toContain('grand_casino_strip');
    expect(eff.goldPerTick).toBeGreaterThan(10);

    expect(world.cancelDeal('grand_casino_strip')).toBe(true);
    expect(computeActiveDealsEffects(civ).activeIds).not.toContain('grand_casino_strip');
  });

  it('implements level_terrain, smooth_slope, carve_river with cliff waterfalls, and 1x1/3x3/5x5 brushes', () => {
    const world = new WorldState();
    world.infiniteMana = true;

    world.setBrushSize(3);
    expect(world.getBrushSize()).toBe(3);
    const dragged = world.computeDragTiles('level_terrain', { x: 40, y: 40 }, { x: 40, y: 40 });
    expect(dragged.length).toBe(9);

    // Prepare mixed heights around (40,40) -> level to anchor height 2
    world.tiles[40][40].elevation = 2;
    world.tiles[40][40].terrain = 'hill';
    world.tiles[40][41].elevation = 1;
    world.tiles[40][41].terrain = 'grass';
    world.applyToolToTiles('level_terrain', [
      { x: 40, y: 40 },
      { x: 41, y: 40 },
    ]);
    expect(world.tiles[40][41].elevation).toBe(2);

    // Smooth slope between elev 3 and elev 1 neighbors
    world.tiles[45][45].elevation = 3;
    world.tiles[45][45].terrain = 'mountain';
    world.tiles[45][44].elevation = 1;
    world.tiles[45][46].elevation = 1;
    world.tiles[44][45].elevation = 1;
    world.tiles[46][45].elevation = 1;
    world.applyToolToTiles('smooth_slope', [{ x: 45, y: 45 }]);
    expect(world.tiles[45][45].elevation).toBeLessThan(3);

    // Carve river beside an elevation >= 2 cliff triggers waterfall
    world.tiles[50][50].elevation = 2;
    world.tiles[50][50].terrain = 'hill';
    world.tiles[50][51].elevation = 1;
    world.tiles[50][51].terrain = 'grass';
    world.applyToolToTiles('carve_river', [{ x: 51, y: 50 }]);
    expect(world.tiles[50][51].elevation).toBe(0);
    expect(world.tiles[50][51].terrain).toBe('water');
    expect(world.tiles[50][50].hasWaterfall).toBe(true);
  });

  it('persists District Architectural Themes across serialize/deserialize', () => {
    const world = new WorldState();
    const d = world.createDistrict(world.chosenCivId);
    expect(world.setDistrictTheme(d.id, 'living_pantheon')).toBe(true);
    const snap = world.serialize();
    const restored = WorldState.deserialize(snap);
    expect(restored.districts.find((dist) => dist.id === d.id)?.archTheme).toBe('living_pantheon');
  });

  it('issues, amortizes, pays off Municipal Bonds and updates Credit Rating', () => {
    const world = new WorldState();
    const civ = world.getChosenCiv();
    civ.era = 2;
    civ.health = 90;
    const gold0 = civ.gold;
    expect(computeCreditRating(civ)).not.toBe('Junk');

    const res = world.issueMunicipalBond('civic');
    expect(res.ok).toBe(true);
    expect(civ.gold).toBeCloseTo(gold0 + 300, 1);
    expect(getTotalBondDebt(civ)).toBeGreaterThan(280);

    world.stepWorldTick();
    expect(civ.bonds![0].remainingTicks).toBe(39);

    const payRes = world.retireMunicipalBond(civ.bonds![0].id);
    expect(payRes.ok).toBe(true);
    expect(civ.bonds!.length).toBe(0);
  });

  it('launches every curated Scenario and evaluates completion medals', () => {
    // One world for all of them, as a player launches from whatever city is running: startScenario replaces it whole,
    // so building a new one each time only added 12 discarded maps.
    const world = new WorldState();
    for (const sid of SCENARIO_ORDER) {
      const sc = world.startScenario(sid);
      expect(sc.id).toBe(sid);
      expect(sc.objectives.length).toBeGreaterThanOrEqual(3);
      expect(world.activeScenario?.completed).toBe(false);
    }

    const w = new WorldState();
    w.startScenario('caldera_recovery');
    const c = w.getChosenCiv();
    c.health = 92;
    c.population = 70;
    for (const row of w.tiles) {
      for (const t of row) {
        if (t.ownerCivId === c.id) t.pollution = 5;
      }
    }
    const evaluated = evaluateScenarioProgress(w);
    expect(evaluated?.completed).toBe(true);
    expect(evaluated?.medal).toBe('gold');
  }, SIM_TEST_TIMEOUT_MS);

  it('builds the handcrafted SimCity 3000 coastal showcase metropolis with full multi-modal infrastructure', () => {
    const world = createShowcaseMetropolis();
    const civ = world.getChosenCiv();
    expect(civ.era).toBe(3);
    expect(world.worldName).toBe('New Simtropolis Bay');
    expect(world.transitLines.length).toBeGreaterThanOrEqual(4);

    let urbanStructures = 0;
    let hasSuspension = false;
    let hasSteelTruss = false;
    let hasInterchange = false;
    let hasTunnel = false;
    let hasSubway = false;
    let hasSeaport = false;
    let hasGrandCentral = false;
    for (const row of world.tiles) {
      for (const t of row) {
        if (t.ownerCivId === civ.id && t.structure !== 'none' && t.structure !== 'road') {
          urbanStructures++;
          expect(t.powered).toBe(true);
          expect(t.watered).toBe(true);
        }
        if (t.bridgeKind === 'suspension') hasSuspension = true;
        if (t.bridgeKind === 'steel_truss') hasSteelTruss = true;
        if (t.structure === 'highway_interchange') hasInterchange = true;
        if (t.tunnelTube) hasTunnel = true;
        if (t.subwayTunnel) hasSubway = true;
        if (t.structure === 'cargo_seaport') hasSeaport = true;
        if (t.structure === 'grand_central') hasGrandCentral = true;
      }
    }
    expect(urbanStructures).toBeGreaterThan(30);
    expect(hasSuspension).toBe(true);
    expect(hasSteelTruss).toBe(true);
    expect(hasInterchange).toBe(true);
    expect(hasTunnel).toBe(true);
    expect(hasSubway).toBe(true);
    expect(hasSeaport).toBe(true);
    expect(hasGrandCentral).toBe(true);
  });

  it('zones Residential/Commercial/Industrial for free and immediately counts built houses & jobs', () => {
    expect(TOOL_DEFS.zone_res.goldCost).toBe(0);
    expect(TOOL_DEFS.zone_com.goldCost).toBe(0);
    expect(TOOL_DEFS.zone_ind.goldCost).toBe(0);

    const world = createShowcaseMetropolis();
    const civ = world.getChosenCiv();
    civ.autoBuild = false;
    world.infiniteMana = false;
    civ.gold = 0;

    // Carve an empty road-connected development tract on the far shore beside the bayside street (x=85+O, y=52+O..61+O)
    const roadX = 85 + SHOWCASE_OFFSET;
    const lotX = 86 + SHOWCASE_OFFSET;
    for (let y = 52 + SHOWCASE_OFFSET; y <= 61 + SHOWCASE_OFFSET; y++) {
      const roadTile = world.tiles[y][roadX];
      roadTile.terrain = 'grass';
      roadTile.elevation = 1;
      roadTile.ownerCivId = civ.id;
      roadTile.structure = 'road';
      roadTile.roadStyle = 'street';
      roadTile.buildProgress = 100;
      roadTile.waterPipe = true;

      const lotTile = world.tiles[y][lotX];
      lotTile.terrain = 'grass';
      lotTile.elevation = 1;
      lotTile.ownerCivId = civ.id;
      lotTile.structure = 'none';
      lotTile.zone = 'none';
      lotTile.multiTileOrigin = null;
      lotTile.multiTileSize = null;
      lotTile.powered = true;
      lotTile.watered = true;

      // Ensure neighboring east tile is dry land so inland civ_market stays 'market' (not coastal 'dock')
      const bufTile = world.tiles[y]?.[lotX + 1];
      if (bufTile && bufTile.elevation === 0) {
        bufTile.terrain = 'grass';
        bufTile.elevation = 1;
      }
    }

    const resLots = [
      { x: lotX, y: 52 + SHOWCASE_OFFSET },
      { x: lotX, y: 53 + SHOWCASE_OFFSET },
    ];
    const comLots = [
      { x: lotX, y: 55 + SHOWCASE_OFFSET },
      { x: lotX, y: 56 + SHOWCASE_OFFSET },
    ];
    const indLots = [
      { x: lotX, y: 58 + SHOWCASE_OFFSET },
      { x: lotX, y: 59 + SHOWCASE_OFFSET },
    ];

    world.setZoneDensity(2);
    const resPrev = world.previewToolDetails('zone_res', resLots);
    expect(resPrev.goldCost).toBe(0);
    expect(resPrev.label).toContain('(Free)');
    expect(resPrev.housingDelta).toBeGreaterThan(0);

    const comPrev = world.previewToolDetails('zone_com', comLots);
    expect(comPrev.goldCost).toBe(0);
    expect(comPrev.label).toContain('(Free)');
    expect(comPrev.jobsDelta).toBeGreaterThan(0);

    const indPrev = world.previewToolDetails('zone_ind', indLots);
    expect(indPrev.goldCost).toBe(0);
    expect(indPrev.label).toContain('(Free)');
    expect(indPrev.jobsDelta).toBeGreaterThan(0);

    expect(world.applyToolToTiles('zone_res', resLots).appliedCount).toBe(2);
    expect(world.applyToolToTiles('zone_com', comLots).appliedCount).toBe(2);
    expect(world.applyToolToTiles('zone_ind', indLots).appliedCount).toBe(2);
    expect(civ.gold).toBe(0);

    world.recalculatePopAndCap();
    const beforeEcon = computeEconomyBreakdown(world, civ);
    const capBeforeZones = civ.housingCap;
    const popBeforeZones = civ.population;
    const jobsBeforeZones = beforeEcon.systems.jobsAvailable;

    // Tick 1 spawns zoned buildings under construction (< 100); subsequent ticks build them up to 100%
    world.stepWorldTick();
    for (const c of [...resLots, ...comLots, ...indLots]) {
      expect(world.tiles[c.y][c.x].structure).not.toBe('none');
      expect(world.tiles[c.y][c.x].buildProgress).toBeGreaterThan(0);
      expect(world.tiles[c.y][c.x].buildProgress).toBeLessThan(100);
    }
    for (let i = 0; i < 10; i++) world.stepWorldTick();

    for (const c of resLots) {
      expect(world.tiles[c.y][c.x].structure).not.toBe('none');
      expect(world.tiles[c.y][c.x].buildProgress).toBe(100);
    }
    for (const c of comLots) {
      expect(world.tiles[c.y][c.x].structure).not.toBe('none');
      expect(world.tiles[c.y][c.x].buildProgress).toBe(100);
    }
    for (const c of indLots) {
      expect(world.tiles[c.y][c.x].structure).not.toBe('none');
      expect(world.tiles[c.y][c.x].buildProgress).toBe(100);
    }

    const afterZoneEcon = computeEconomyBreakdown(world, civ);
    expect(civ.housingCap).toBeGreaterThan(capBeforeZones);
    expect(civ.population).toBeGreaterThan(popBeforeZones);
    expect(afterZoneEcon.counts.residential).toBeGreaterThan(beforeEcon.counts.residential);
    expect(afterZoneEcon.counts.commercial).toBeGreaterThan(beforeEcon.counts.commercial);
    expect(afterZoneEcon.counts.industrial).toBeGreaterThan(beforeEcon.counts.industrial);
    expect(afterZoneEcon.systems.jobsAvailable).toBeGreaterThan(jobsBeforeZones);

    // Direct placement with infiniteMana = false counts housingCap, jobsAvailable, and Res/Com immediately
    civ.wood = 400;
    civ.stone = 400;
    civ.gold = 400;
    const houseLot = { x: 86 + SHOWCASE_OFFSET, y: 61 + SHOWCASE_OFFSET };
    const marketLot = { x: 86 + SHOWCASE_OFFSET, y: 60 + SHOWCASE_OFFSET };
    for (const lot of [houseLot, marketLot]) {
      world.tiles[lot.y][lot.x].structure = 'none';
      world.tiles[lot.y][lot.x].zone = 'none';
    }
    const beforeDirect = computeEconomyBreakdown(world, civ);
    const capBeforeDirect = civ.housingCap;

    expect(world.applyToolToTiles('civ_house', [houseLot]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_market', [marketLot]).appliedCount).toBe(1);
    const afterDirect = computeEconomyBreakdown(world, civ);

    expect(civ.housingCap).toBeGreaterThan(capBeforeDirect);
    expect(afterDirect.counts.residential).toBeGreaterThan(beforeDirect.counts.residential);
    expect(afterDirect.counts.commercial).toBeGreaterThan(beforeDirect.counts.commercial);
    expect(afterDirect.systems.jobsAvailable).toBeGreaterThan(beforeDirect.systems.jobsAvailable);
  }, SIM_TEST_TIMEOUT_MS);
});
