import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE } from '../types.ts';
import { evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import { evaluateCitySystems, jobsProvidedBy } from '../sim/citySystems.ts';
import {
  STRUCTURE_DEFS,
  canMergeMultiTileBuilding,
  getStructureDensityTier,
} from '../sim/constants.ts';
import {
  computeEconomyBreakdown,
  diagnoseTileUpgrade,
  isArchetypeValidForZoneTier,
  pickArchetypeForZone,
} from '../sim/civAi.ts';
import {
  densityHeadline,
  explainTierDemand,
  tallyTierMix,
  tierNets,
} from '../sim/densityDemand.ts';
import { isStructureNativeToZone } from '../sim/nightlife.ts';
import { isResidentialServiceTarget } from '../sim/serviceCapacity.ts';
import {
  computeDesirability,
  getVenueSites,
  invalidateDesirabilityCache,
  type DesirabilityInputs,
} from '../sim/desirability.ts';
import { setPortImportEnabled } from '../sim/exportContracts.ts';
import { generateOracleReports } from '../sim/advisors.ts';
import { createDefaultDistrictPolicies } from '../sim/districts.ts';
import { isClosableBusiness, setVacancy } from '../sim/vacancy.ts';
import { evaluateNavalBlockades } from '../sim/warfare.ts';
import type {
  DistrictSpecialization,
  EraId,
  StructureType,
  Tile,
  ZoneCategory,
  ZoneDensity,
} from '../types.ts';

function flatTestWorld(seed = 5101): WorldState {
  const w = new WorldState('living_pantheon', seed);
  w.infiniteMana = true;
  w.crisisSettings = {
    enabled: true,
    powerGrid: false,
    waterPressure: false,
    supplyChain: true,
    raids: false,
    aiWars: false,
    disasters: false,
  };
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.population = 400;
  civ.residents = 400;
  civ.educationLevel = 72;
  civ.food = civ.wood = civ.stone = civ.gold = civ.knowledge = 8000;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      if (t.ownerCivId === civ.id) {
        t.structure = 'none';
        t.zone = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.roadConnected = false;
        t.roadWithin4 = false;
        t.watered = false;
        t.powered = false;
        t.vacantSince = undefined;
      }
    }
  }
  for (let y = 14; y < 58; y++) {
    for (let x = 14; x < 58; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.moisture = 75;
      t.fertility = 55;
      t.structure = 'none';
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = civ.id;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.districtId = null;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.roadConnected = true;
      t.roadWithin4 = true;
      t.watered = true;
      t.powered = true;
      t.buildProgress = 100;
      t.vacantSince = undefined;
      t.blockaded = false;
      t.historic = false;
    }
  }
  return w;
}

function put(
  w: WorldState,
  x: number,
  y: number,
  st: StructureType,
  opts: Partial<Tile> = {}
): Tile {
  const t = w.tiles[y][x];
  t.structure = st;
  t.ownerCivId = opts.ownerCivId ?? w.getChosenCiv().id;
  t.buildProgress = opts.buildProgress ?? 100;
  t.level = opts.level ?? 1;
  t.roadConnected = opts.roadConnected ?? true;
  t.roadWithin4 = opts.roadWithin4 ?? true;
  t.watered = opts.watered ?? true;
  t.powered = opts.powered ?? true;
  t.vacantSince = opts.vacantSince;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  Object.assign(t, opts);
  return t;
}

function putMulti(w: WorldState, ox: number, oy: number, st: StructureType, mw: number, mh: number): Tile {
  for (let dy = 0; dy < mh; dy++) {
    for (let dx = 0; dx < mw; dx++) {
      put(w, ox + dx, oy + dy, st, {
        multiTileOrigin: { x: ox, y: oy },
        multiTileSize: { w: mw, h: mh },
      });
    }
  }
  return w.tiles[oy][ox];
}

const NEUTRAL_INPUTS: DesirabilityInputs = {
  landValue: 50,
  pollution: 5,
  noise: 5,
  crime: 5,
  blight: 0,
  transit: 30,
  education: 20,
  health: 40,
  police: 40,
  fire: 40,
  jobAccess: 50,
  customerAccess: 50,
  workerAccess: 50,
  freightAccess: 30,
  demand: 50,
};

describe('Economy, Zoning Tiers & Industrial Balance Regressions', () => {
  it('pickArchetypeForZone agrees with isArchetypeValidForZoneTier, respects minEra, and honours tier ceilings across zones/eras/specs', () => {
    const w = flatTestWorld(5102);
    const civ = w.getChosenCiv();
    const specs: readonly DistrictSpecialization[] = [
      'general',
      'tourism_leisure',
      'nightlife_quarter',
      'tech_office',
      'financial_district',
      'mining',
      'forestry',
      'agri_food',
    ];
    const zones: readonly Exclude<ZoneCategory, 'none'>[] = ['residential', 'commercial', 'industrial'];
    const tiers: readonly ZoneDensity[] = [1, 2, 3];
    const eras: readonly EraId[] = [1, 2, 3];
    const rolls = [0, 0.01, 0.19, 0.35, 0.65, 0.99, 1 - 1e-12];

    for (const spec of specs) {
      w.districts = [
        {
          id: 1,
          civId: civ.id,
          name: `Test-${spec}`,
          color: '#38bdf8',
          specialization: spec,
          policies: createDefaultDistrictPolicies(),
        },
      ];
      for (const era of eras) {
        civ.era = era;
        civ.educationLevel = era >= 2 ? 70 : 25;
        for (const zone of zones) {
          for (const tier of tiers) {
            const tile = w.tiles[30][30];
            tile.structure = 'none';
            tile.zone = zone;
            tile.zoneDensity = tier;
            tile.districtId = 1;
            tile.landValue = 72;
            tile.powered = true;
            tile.watered = true;
            tile.roadConnected = true;
            for (const roll of rolls) {
              const picked = pickArchetypeForZone(w, tile, zone, tier, undefined, undefined, () => roll);
              expect(
                isArchetypeValidForZoneTier(w, tile, picked, zone, tier),
                `spec=${spec} era=${era} zone=${zone} tier=${tier} roll=${roll} picked=${picked}`
              ).toBe(true);
              expect(
                STRUCTURE_DEFS[picked].minEra,
                `minEra check: spec=${spec} era=${era} zone=${zone} tier=${tier} picked=${picked}`
              ).toBeLessThanOrEqual(era);
              if (!(zone === 'residential' && tier === 1 && picked === 'villa')) {
                expect(
                  getStructureDensityTier(picked),
                  `tier ceiling: spec=${spec} era=${era} zone=${zone} tier=${tier} picked=${picked}`
                ).toBeLessThanOrEqual(tier);
              }
            }
          }
        }
      }
    }

    // Karaoke Tower is reachable in Era 3 Tier-3 nightlife commercial zones
    w.districts[0].specialization = 'nightlife_quarter';
    civ.era = 3;
    const nlTile = w.tiles[30][30];
    nlTile.zone = 'commercial';
    nlTile.zoneDensity = 3;
    nlTile.districtId = 1;
    nlTile.landValue = 65;
    const nlPicks = new Set<StructureType>();
    for (let i = 0; i < 60; i++) {
      nlPicks.add(pickArchetypeForZone(w, nlTile, 'commercial', 3, undefined, undefined, () => (i + 0.5) / 60));
    }
    expect(nlPicks.has('karaoke_tower')).toBe(true);
  });

  it('industrial Tier 3 prefers cheap polluted freight-linked lots and emits industrial-specific headline advice', () => {
    const nets = tierNets(
      'industrial',
      {
        ...NEUTRAL_INPUTS,
        landValue: 30,
        pollution: 80,
        noise: 75,
        crime: 10,
        blight: 0,
        freightAccess: 95,
        workerAccess: 90,
        fire: 80,
        demand: 75,
      },
      [0, 0, 0],
      [0, 0, 0],
      3,
      68
    );
    expect(nets[2]).toBeGreaterThan(nets[0]);
    expect(nets[2]).toBeGreaterThan(nets[1]);

    const w = flatTestWorld(5103);
    const t = w.tiles[32][32];
    t.zone = 'industrial';
    t.zoneDensity = 3;
    t.landValue = 30;
    t.pollution = 75;
    put(w, 32, 31, 'road');
    const des = computeDesirability(w, t, 'industrial');
    const tiers = explainTierDemand(w, t, des, 3, undefined);
    const head = densityHeadline(tiers, 3, 3, 'industrial');
    expect(head.toLowerCase()).not.toContain('clinic');
    expect(head.toLowerCase()).not.toContain('parks');
    expect(head.toLowerCase()).not.toContain('smog');
    expect(head.toLowerCase()).not.toContain('valuable, well-connected land');
    expect(/industrial|plant|workshop|freight|factory/i.test(head)).toBe(true);
  });

  it('preserves industrial tech-district buildings (office_tower/data_center/business_park) and granaries without instant rezone churn', () => {
    const w = flatTestWorld(5104);
    const civ = w.getChosenCiv();
    put(w, 25, 22, 'town_hall');
    put(w, 27, 22, 'power_plant');
    for (let x = 22; x <= 38; x++) put(w, x, 24, 'road', { roadStyle: 'street', waterPipe: true });
    w.districts = [
      {
        id: 1,
        civId: civ.id,
        name: 'Tech Ind',
        color: '#38bdf8',
        specialization: 'tech_office',
        policies: createDefaultDistrictPolicies(),
      },
    ];
    const ot = put(w, 25, 25, 'office_tower', { zone: 'industrial', zoneDensity: 3, districtId: 1, builtYear: 1 });
    const dc = put(w, 27, 25, 'data_center', { zone: 'industrial', zoneDensity: 3, districtId: 1, builtYear: 1 });
    const bp = put(w, 29, 25, 'business_park', { zone: 'industrial', zoneDensity: 2, districtId: 1, builtYear: 1 });
    const gr = put(w, 31, 25, 'granary', { zone: 'industrial', zoneDensity: 2, builtYear: 1 });

    for (let i = 0; i < 12; i++) w.stepWorldTick();
    expect(ot.structure).toBe('office_tower');
    expect(dc.structure).toBe('data_center');
    expect(bp.structure).toBe('business_park');
    expect(gr.structure).toBe('granary');
  });

  it('blocks B2B self-supply loops on processors and stops port import-to-export arbitrage', () => {
    for (const [idx, st] of (['electronics_plant', 'auto_plant', 'semiconductor_fab', 'logistics_hub'] as const).entries()) {
      const w = flatTestWorld(5120 + idx);
      const civ = w.getChosenCiv();
      for (let x = 20; x <= 30; x++) put(w, x, 25, 'road', { roadStyle: 'street', waterPipe: true });
      put(w, 24, 24, st);
      const eco = evaluateBusinessEcosystem(w.tiles, civ);
      expect(eco.report.b2bMatchedProcessors, st).toBe(0);
    }

    // Port Import domestic boost without synthetic export gold arbitrage
    const portW = flatTestWorld(5106);
    const pCiv = portW.getChosenCiv();
    pCiv.population = 350;
    pCiv.residents = 350;
    pCiv.gold = 5000;
    for (let x = 20; x <= 34; x++) {
      portW.tiles[32][x].terrain = 'water';
      portW.tiles[32][x].elevation = 0;
      put(portW, x, 29, 'road', { roadStyle: 'street', waterPipe: true });
    }
    put(portW, 20, 27, 'town_hall');
    put(portW, 22, 27, 'power_plant');
    expect(portW.applyToolToTiles('civ_cargo_seaport', [{ x: 24, y: 30 }]).appliedCount).toBe(1);
    for (let y = 30; y <= 31; y++) {
      for (let x = 24; x <= 25; x++) {
        portW.tiles[y][x].buildProgress = 100;
        portW.tiles[y][x].powered = true;
        portW.tiles[y][x].watered = true;
        portW.tiles[y][x].roadConnected = true;
      }
    }
    for (let i = 0; i < 6; i++) {
      put(portW, 26 + i, 28, 'emporium');
      put(portW, 26 + i, 27, 'department_store');
    }

    const before = evaluateCitySystems(portW).get(pCiv.id)!;
    for (const ch of ['grain', 'timber', 'ore', 'silicon', 'coal', 'oil'] as const) {
      setPortImportEnabled(pCiv, ch, true);
    }
    const after = evaluateCitySystems(portW).get(pCiv.id)!;
    expect(after.goodsProduced).toBeGreaterThan(before.goodsProduced + 60);
    expect(after.supplyChainPct).toBeGreaterThan(before.supplyChainPct);
    expect(after.seaportExport?.surplusGoods ?? 0).toBe(0);
    expect(after.seaportExport?.goldPerTick ?? 0).toBe(0);
  });

  it('wires steel_mill & semiconductor_fab scaling/staffing, prevents phantom jobs, vacant yields, and unblocked cargo_quays, and reports venues + Steward Vera supply advice', () => {
    // 1. steel_mill & semiconductor_fab checks
    expect(getStructureDensityTier('steel_mill')).toBe(3);
    expect(getStructureDensityTier('semiconductor_fab')).toBe(3);
    expect(canMergeMultiTileBuilding('steel_mill')).toBe(false);
    expect(canMergeMultiTileBuilding('semiconductor_fab')).toBe(false);
    expect(isClosableBusiness('steel_mill')).toBe(true);
    expect(isClosableBusiness('semiconductor_fab')).toBe(true);
    expect(jobsProvidedBy('steel_mill', 1)).toBeGreaterThan(jobsProvidedBy('auto_plant', 1));
    expect(jobsProvidedBy('semiconductor_fab', 1)).toBeGreaterThan(jobsProvidedBy('electronics_plant', 1));

    const w = flatTestWorld(5107);
    const civ = w.getChosenCiv();
    put(w, 20, 22, 'town_hall');
    put(w, 22, 22, 'power_plant');
    for (let x = 20; x <= 38; x++) put(w, x, 24, 'road', { roadStyle: 'street', waterPipe: true });
    w.applyToolToTiles('civ_steel_mill', [{ x: 24, y: 25 }]);
    w.applyToolToTiles('civ_semiconductor_fab', [{ x: 27, y: 25 }]);
    for (const [bx, by] of [[24, 25], [27, 25]] as const) {
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const cell = w.tiles[by + dy][bx + dx];
          cell.buildProgress = 100;
          cell.powered = true;
          cell.watered = true;
          cell.roadConnected = true;
        }
      }
    }
    expect(diagnoseTileUpgrade(w, w.tiles[25][24])).not.toBeNull();
    expect(diagnoseTileUpgrade(w, w.tiles[25][27])).not.toBeNull();
    const sys1 = evaluateCitySystems(w).get(civ.id)!;
    const fabBottleneck = sys1.workforceTiers?.staffingBottlenecks?.find((b) => b.structure === 'electronics_plant');
    expect(fabBottleneck?.buildingCount ?? 0).toBeGreaterThanOrEqual(1);

    // 2. Phantom jobs + non-building props (delta check so starter capital outside 14..58 does not skew)
    const jobsW = flatTestWorld(5108);
    const jobsCivId = jobsW.getChosenCiv().id;
    const beforeJobsSys = evaluateCitySystems(jobsW).get(jobsCivId)!;
    put(jobsW, 20, 20, 'house', { roadConnected: false, roadWithin4: false });
    put(jobsW, 22, 20, 'solar_farm', { roadConnected: false, roadWithin4: false });
    const midJobsSys = evaluateCitySystems(jobsW).get(jobsCivId)!;
    expect(midJobsSys.jobsAvailable).toBe(beforeJobsSys.jobsAvailable);

    put(jobsW, 24, 20, 'seawall', { roadConnected: true, powered: false, watered: false });
    put(jobsW, 25, 20, 'shore_boardwalk', { roadConnected: true, powered: false, watered: false });
    put(jobsW, 26, 20, 'ruins', { roadConnected: true, powered: false, watered: false });
    const jobsSys = evaluateCitySystems(jobsW).get(jobsCivId)!;
    expect(jobsSys.jobsAvailable).toBe(midJobsSys.jobsAvailable);
    expect(jobsSys.poweredPct).toBe(midJobsSys.poweredPct);

    // 3. Vacant business raw yields & goods/jobs drop
    const vacW = flatTestWorld(5109);
    const vCiv = vacW.getChosenCiv();
    const baseVacSys = evaluateCitySystems(vacW).get(vCiv.id)!;
    const market = put(vacW, 25, 25, 'market', { zone: 'commercial', level: 2 });
    const factory = put(vacW, 27, 25, 'factory', { zone: 'industrial', level: 2 });
    const openSys = evaluateCitySystems(vacW).get(vCiv.id)!;
    const openEcon = computeEconomyBreakdown(vacW, vCiv, openSys);
    expect(openSys.jobsAvailable).toBeGreaterThan(baseVacSys.jobsAvailable);
    setVacancy(vacW, market, 1);
    setVacancy(vacW, factory, 1);
    const vacSys = evaluateCitySystems(vacW).get(vCiv.id)!;
    const vacEcon = computeEconomyBreakdown(vacW, vCiv, vacSys);
    expect(vacSys.jobsAvailable).toBe(baseVacSys.jobsAvailable);
    expect(vacSys.goodsProduced).toBe(baseVacSys.goodsProduced);
    expect(vacEcon.goldPerTick).toBeLessThan(openEcon.goldPerTick);
    expect(vacEcon.woodPerTick).toBeLessThanOrEqual(openEcon.woodPerTick);
    expect(vacEcon.stonePerTick).toBeLessThanOrEqual(openEcon.stonePerTick);

    // 4. cargo_quay naval blockade + taproom/cocktail_bar/bistro venue tracking
    const navW = flatTestWorld(5110);
    navW.tiles[31][24].terrain = 'water';
    navW.tiles[31][24].elevation = 0;
    navW.tiles[31][25].terrain = 'water';
    navW.tiles[31][25].elevation = 0;
    navW.applyToolToTiles('civ_cargo_quay', [{ x: 24, y: 30 }]);
    navW.tiles[30][24].buildProgress = 100;
    navW.tiles[30][25].buildProgress = 100;
    navW.spawnUnit({
      role: 'warship',
      civId: null,
      isRaider: true,
      x: 24.5,
      y: 31.5,
      tx: 24.5,
      ty: 31.5,
      state: 'combat',
      homeX: 24,
      homeY: 31,
      carryType: 'none',
      carryAmount: 0,
      hp: 200,
      maxHp: 200,
      attack: 20,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });
    evaluateNavalBlockades(navW);
    expect(navW.tiles[30][24].blockaded).toBe(true);

    put(navW, 20, 20, 'taproom');
    put(navW, 21, 20, 'cocktail_bar');
    put(navW, 22, 20, 'bistro');
    invalidateDesirabilityCache();
    const venueKinds = new Set(getVenueSites(navW).map((v) => v.structure));
    expect(venueKinds.has('taproom')).toBe(true);
    expect(venueKinds.has('cocktail_bar')).toBe(true);
    expect(venueKinds.has('bistro')).toBe(true);

    // 5. Steward Vera supply shortage reporting
    const advW = flatTestWorld(5111);
    const aCiv = advW.getChosenCiv();
    aCiv.population = 180;
    aCiv.residents = 180;
    put(advW, 20, 20, 'town_hall');
    put(advW, 22, 20, 'power_plant');
    for (let x = 18; x <= 30; x++) put(advW, x, 21, 'road', { roadStyle: 'street', waterPipe: true });
    for (let x = 23; x <= 28; x++) put(advW, x, 22, 'emporium');
    const aSys = evaluateCitySystems(advW).get(aCiv.id)!;
    expect(aSys.supplyChainPct).toBeLessThan(60);
    const vera = generateOracleReports(advW).find((r) => r.id === 'treasury')!;
    expect(vera.status).toBe('urgent');
    expect(vera.details.some((d) => /supply|port imports|industrial/i.test(d))).toBe(true);
  });

  it('grows Tier-2/3 industry organically from zoning alone with healthy supplyChainPct and lower night output', () => {
    const w = flatTestWorld(5112);
    const civ = w.getChosenCiv();
    civ.population = 400;
    civ.residents = 400;
    civ.era = 3;
    civ.educationLevel = 70;

    put(w, 20, 20, 'town_hall');
    put(w, 22, 20, 'power_plant');
    put(w, 24, 20, 'fire_station');
    put(w, 26, 20, 'police_station');
    put(w, 28, 20, 'hospital');
    put(w, 30, 20, 'university');

    // Clean north avenues (Res + Com) and deep south industrial blocks (allows 2x2 factories) beside rail & freight depots
    for (const ry of [22, 27, 32, 38]) {
      for (let x = 18; x <= 44; x++) {
        put(w, x, ry, 'road', { roadStyle: 'avenue_4lane', waterPipe: true });
      }
    }
    for (let x = 18; x <= 44; x++) {
      if (w.tiles[21][x].structure === 'none') {
        w.tiles[21][x].zone = 'residential';
        w.tiles[21][x].zoneDensity = 3;
        w.tiles[21][x].landValue = 75;
      }
      if (x <= 27) {
        w.tiles[23][x].zone = 'commercial';
        w.tiles[23][x].zoneDensity = 2;
        w.tiles[23][x].landValue = 75;
      }
      for (const iy of [33, 34, 36, 37]) {
        w.tiles[iy][x].zone = 'industrial';
        w.tiles[iy][x].zoneDensity = 3;
        w.tiles[iy][x].landValue = 45;
      }
    }
    // Rail + freight depots dividing the two deep industrial blocks
    for (let x = 18; x <= 44; x++) {
      put(w, x, 35, x === 24 || x === 38 ? 'freight_depot' : 'rail_track');
    }
    put(w, 17, 35, 'fire_station');

    for (let i = 0; i < 64; i++) w.stepWorldTick();

    let indT2Plus = 0;
    for (const iy of [33, 34, 36, 37]) {
      for (let x = 18; x <= 44; x++) {
        const t = w.tiles[iy][x];
        if (t.zone === 'industrial' && t.structure !== 'none' && getStructureDensityTier(t.structure) >= 2) {
          indT2Plus++;
        }
      }
    }
    expect(indT2Plus).toBeGreaterThan(4);

    w.dayTime = 0.5;
    invalidateDesirabilityCache();
    const daySys = evaluateCitySystems(w).get(civ.id)!;
    expect(daySys.supplyChainPct).toBeGreaterThanOrEqual(85);

    w.dayTime = 0.05;
    const nightSys = evaluateCitySystems(w).get(civ.id)!;
    expect(nightSys.goodsProduced).toBeLessThan(daySys.goodsProduced);
  }, 60_000);

  it('scales Stage 2 B2B processor outputMult into real goodsProduced and weightedProcessorMult', () => {
    const w = flatTestWorld(5190);
    const civ = w.getChosenCiv();
    w.dayTime = 0.5;
    for (let x = 20; x <= 32; x++) put(w, x, 24, 'road');
    put(w, 20, 23, 'town_hall');
    putMulti(w, 21, 22, 'steel_mill', 2, 2);

    const bareSys = evaluateCitySystems(w).get(civ.id)!;
    const bareEco = evaluateBusinessEcosystem(w.tiles, civ).report;
    expect(bareEco.b2bMatchedProcessors).toBe(0);

    // Connect upstream iron mine + coal mine so steel_mill receives both inputs (+28% + 6% tech bonus -> >= +28%)
    const mine = put(w, 25, 23, 'mine');
    mine.resourceNode = 'gold_ore';
    mine.resourceAmount = 200;
    const coal = put(w, 26, 23, 'coal_mine');
    coal.resourceNode = 'coal';
    coal.resourceAmount = 200;

    const linkedSys = evaluateCitySystems(w).get(civ.id)!;
    const linkedEco = evaluateBusinessEcosystem(w.tiles, civ).report;
    expect(linkedEco.b2bMatchedProcessors).toBe(1);
    expect(linkedEco.weightedProcessorMult ?? 1).toBeGreaterThan(1.2);
    // Steel mill gains proportional B2B goods (far more than the old flat +4 cap), plus mines produce raw goods
    expect(linkedSys.goodsProduced - bareSys.goodsProduced).toBeGreaterThan(40);
  });

  it('handles native cross-category zone structures, tech_office LV waiver, and fixed multi-tile rules consistently', () => {
    expect(isStructureNativeToZone('farm', 'industrial')).toBe(true);
    expect(isStructureNativeToZone('granary', 'industrial')).toBe(true);
    expect(isStructureNativeToZone('loft_apartments', 'residential')).toBe(true);
    expect(isStructureNativeToZone('craft_market', 'commercial')).toBe(true);
    expect(isStructureNativeToZone('grand_hotel', 'commercial')).toBe(true);

    // Fixed multi-tile buildings never allow drag-merging while 2x1 sizable freight_depot still does
    for (const st of ['museum', 'cathedral', 'eco_arcology', 'solar_farm', 'neon_casino', 'grand_central_hall'] as StructureType[]) {
      expect(canMergeMultiTileBuilding(st), st).toBe(false);
    }
    expect(canMergeMultiTileBuilding('freight_depot')).toBe(true);

    const w = flatTestWorld(5191);
    const civ = w.getChosenCiv();
    for (let x = 20; x <= 28; x++) put(w, x, 24, 'road');
    const techDist = w.createDistrict(civ.id, 'Silicon Ward');
    w.setDistrictSpecialization(techDist.id, 'tech_office');
    const lot = w.tiles[23][24];
    lot.districtId = techDist.id;
    lot.zone = 'industrial';
    lot.zoneDensity = 3;
    lot.landValue = 90;
    const techDes = computeDesirability(w, lot, 'industrial');
    expect(techDes.factors.some((f) => f.key === 'landCost')).toBe(false);

    // tallyTierMix counts farm/granary under industrial & loft_apartments under residential
    const farmTile = put(w, 22, 23, 'farm');
    farmTile.zone = 'industrial';
    const loftTile = put(w, 23, 23, 'loft_apartments');
    loftTile.zone = 'residential';
    const mix = tallyTierMix([farmTile, loftTile]);
    expect(mix.industrial[0]).toBe(1);
    expect(mix.residential[2]).toBe(1);
  });

  it('wires craft_market, loft_apartments, eco_arcology jobs/services, historic diagnose hint, and Mayor growth perk', () => {
    const w = flatTestWorld(5192);
    const civ = w.getChosenCiv();
    for (let x = 18; x <= 32; x++) put(w, x, 24, 'road');
    put(w, 18, 23, 'town_hall');
    const cm = put(w, 20, 23, 'craft_market');
    const loft = put(w, 21, 23, 'loft_apartments');
    const arcology = putMulti(w, 24, 20, 'eco_arcology', 4, 4);

    expect(jobsProvidedBy('eco_arcology', 1)).toBe(300);
    expect(isResidentialServiceTarget(loft)).toBe(true);
    expect(isResidentialServiceTarget(arcology)).toBe(true);

    const house = put(w, 22, 23, 'house');
    house.historic = true;
    const diag = diagnoseTileUpgrade(w, house);
    expect(diag?.nextHint).toContain('Historic');

    const eco = evaluateBusinessEcosystem(w.tiles, civ).report;
    expect(eco.sectors.retailCount).toBeGreaterThanOrEqual(1);
    expect(eco.buildingNotes[`${cm.x},${cm.y}`]).toBeDefined();

    // Mayor +8% growth perk increases actual tick resident growth compared to tax_dividend
    const compareGrowth = (perk: 'tax_dividend' | 'transit_charter'): number => {
      const tw = flatTestWorld(5193);
      const tc = tw.getChosenCiv();
      for (let x = 20; x <= 28; x++) put(tw, x, 24, 'road');
      put(tw, 20, 23, 'town_hall');
      put(tw, 21, 23, 'house');
      put(tw, 22, 23, 'apartment');
      put(tw, 23, 23, 'market');
      tc.residents = 10;
      tc.population = 10;
      tc.mayorTermStatus = 'mandate';
      tc.mayorMandatePerk = perk;
      tw.recalculatePopAndCap();
      tw.stepWorldTick();
      return tc.lastPopGrowth ?? 0;
    };
    expect(compareGrowth('transit_charter')).toBeGreaterThan(compareGrowth('tax_dividend'));
  });
});
