import { beforeAll, describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  WHY_METRIC_IDS,
  diagnoseBuilding,
  diagnoseMetric,
  type CausalChain,
  type WhyMetricId,
} from '../sim/causality/index.ts';
import {
  WhyPanelController,
  escapeHtml,
  renderCausalChainHtml,
} from '../ui/whyPanel.ts';
import type { Coord, OverlayMode, StructureType, Tile, ToolId } from '../types.ts';

function setTileStructure(
  state: WorldState,
  x: number,
  y: number,
  structure: StructureType,
  opts: Partial<Tile> = {}
): Tile {
  const t = state.tiles[y][x];
  t.terrain = opts.terrain ?? 'grass';
  t.elevation = opts.elevation ?? 1;
  t.ownerCivId = opts.ownerCivId !== undefined ? opts.ownerCivId : state.chosenCivId;
  t.structure = structure;
  t.buildProgress = opts.buildProgress ?? 100;
  t.hp = opts.hp ?? 100;
  t.maxHp = opts.maxHp ?? 100;
  t.roadConnected = opts.roadConnected ?? true;
  t.powered = opts.powered ?? true;
  t.watered = opts.watered ?? true;
  t.missingUtility = opts.missingUtility;
  t.pollution = opts.pollution ?? 0;
  t.crimeRisk = opts.crimeRisk ?? 0;
  t.wasteLoad = opts.wasteLoad ?? 0;
  t.trafficLoad = opts.trafficLoad ?? 0;
  t.onFire = opts.onFire ?? 0;
  t.plagueTimer = opts.plagueTimer ?? 0;
  t.vacantSince = opts.vacantSince;
  t.stockout = opts.stockout;
  t.landValue = opts.landValue ?? 60;
  t.fireCoverage = opts.fireCoverage ?? true;
  t.safetyCoverage = opts.safetyCoverage ?? true;
  t.sanitationCoverage = opts.sanitationCoverage ?? true;
  t.transitCoverage = opts.transitCoverage ?? 40;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  if (opts.resourceNode !== undefined) t.resourceNode = opts.resourceNode;
  if (opts.resourceAmount !== undefined) t.resourceAmount = opts.resourceAmount;
  if (opts.landfillFill !== undefined) t.landfillFill = opts.landfillFill;
  if (opts.districtId !== undefined) t.districtId = opts.districtId;
  return t;
}

let sharedWorld: WorldState;

function resetCleanCityWorld(): WorldState {
  const state = sharedWorld;
  const civ = state.getChosenCiv();
  civ.era = 2;
  civ.population = 120;
  civ.housingCap = 180;
  civ.food = 150;
  civ.wood = 120;
  civ.stone = 110;
  civ.gold = 250;
  civ.health = 88;
  civ.coal = 40;
  civ.oil = 30;
  civ.taxRate = 8;
  civ.homelessCount = 0;
  civ.sewageStress = 0;
  civ.pendingDeceased = 0;
  civ.supplyChainReport = undefined;
  civ.utilityPeakReport = undefined;
  state.faith = 360;
  state.maxFaith = 500;
  state.season = 'Spring';
  state.dayTime = 0.35;

  // Reset only the active sandbox bounding box (fast O(1) vs full 256x256 snapshot restore)
  for (let y = 14; y <= 26; y++) {
    for (let x = 34; x <= 54; x++) {
      const t = state.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.zone = 'none';
      t.buildProgress = 100;
      t.hp = 100;
      t.maxHp = 100;
      t.roadConnected = true;
      t.powered = true;
      t.watered = true;
      t.missingUtility = undefined;
      t.onFire = 0;
      t.plagueTimer = 0;
      t.pollution = 0;
      t.crimeRisk = 5;
      t.wasteLoad = 5;
      t.trafficLoad = 10;
      t.waterContam = undefined;
      t.vacantSince = undefined;
      t.stockout = false;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }

  // Main street along y = 20 from x = 36..48
  for (let x = 36; x <= 48; x++) {
    setTileStructure(state, x, 20, 'road', { roadConnected: true, trafficLoad: 15 });
  }
  civ.capital = { x: 40, y: 19 };
  setTileStructure(state, 40, 19, 'town_hall');
  setTileStructure(state, 37, 19, 'farm');
  setTileStructure(state, 38, 19, 'farm');
  setTileStructure(state, 39, 19, 'farm');
  setTileStructure(state, 41, 19, 'lumber_camp');
  setTileStructure(state, 42, 19, 'mine');
  setTileStructure(state, 43, 19, 'shrine');
  setTileStructure(state, 44, 19, 'market');
  setTileStructure(state, 45, 19, 'park');
  setTileStructure(state, 46, 19, 'hospital');
  setTileStructure(state, 47, 19, 'police_station');
  setTileStructure(state, 48, 19, 'fire_station');

  setTileStructure(state, 38, 21, 'house');
  setTileStructure(state, 39, 21, 'house');
  setTileStructure(state, 40, 21, 'townhouse');
  setTileStructure(state, 41, 21, 'power_plant');
  setTileStructure(state, 42, 21, 'coal_mine', { resourceNode: 'coal', resourceAmount: 100 });
  setTileStructure(state, 43, 21, 'water_well');
  setTileStructure(state, 44, 21, 'recycling_center');
  setTileStructure(state, 45, 21, 'library');
  setTileStructure(state, 46, 21, 'amphitheater');

  civ.utilityLedger = {
    power: {
      sources: [{ structure: 'power_plant', count: 1, output: 207.2 }],
      supplyMw: 207.2,
      demandMw: 110,
      fuelGoldPerTick: 0,
    },
    water: {
      sources: [{ structure: 'water_well', count: 1, output: 350 }],
      supplyResidents: 350,
      demandResidents: 120,
      towerCount: 1,
      contaminatedPumps: 0,
    },
    sewage: {
      sources: [{ structure: 'sewage_plant', count: 1, output: 9000 }],
      capacityResidents: 9000,
      demandResidents: 120,
      untreatedPct: 0,
    },
    waste: {
      sources: [{ structure: 'recycling_center', count: 1, output: 30 }],
      generatedPerTick: 8,
      disposalCapPerTick: 30,
      backlog: 10,
      landfills: [],
    },
  };

  return state;
}

describe('Interactive Why? Causal Drill-Down Engine', () => {
  beforeAll(() => {
    sharedWorld = new WorldState('living_pantheon', 42);
    const civ = sharedWorld.getChosenCiv();
    for (let y = 0; y < sharedWorld.tiles.length; y++) {
      for (let x = 0; x < sharedWorld.tiles[y].length; x++) {
        const t = sharedWorld.tiles[y][x];
        if (t.ownerCivId === civ.id) {
          t.structure = 'none';
          t.zone = 'none';
          t.missingUtility = undefined;
          t.onFire = 0;
          t.plagueTimer = 0;
          t.pollution = 0;
          t.crimeRisk = 5;
          t.wasteLoad = 5;
          t.trafficLoad = 10;
          t.vacantSince = undefined;
          t.stockout = false;
          t.multiTileOrigin = null;
          t.multiTileSize = null;
        }
      }
    }
  });

  it('diagnoses all key metrics cleanly on a healthy city with positive drivers', () => {
    const state = resetCleanCityWorld();
    const coreMetrics: WhyMetricId[] = [
      'power',
      'water',
      'food',
      'gold',
      'faith',
      'population',
      'housing',
      'happiness',
    ];

    for (const metric of coreMetrics) {
      const chain = diagnoseMetric(state, metric);
      expect(chain.subject.length).toBeGreaterThan(0);
      expect(chain.summary.length).toBeGreaterThan(0);
      expect(chain.steps.length).toBeGreaterThan(0);
      if (metric !== 'happiness') {
        expect(chain.status, `expected healthy status for ${metric}`).toBe('healthy');
      }
      expect(chain.steps.some((s) => s.severity === 'ok')).toBe(true);
    }

    // Verify all 16 metric IDs execute cleanly
    for (const metric of WHY_METRIC_IDS) {
      const chain = diagnoseMetric(state, metric);
      expect(chain.steps.length).toBeGreaterThan(0);
    }
  });

  it('detects exact root cause when a Coal Power Plant has no road link to a Coal Mine and power is short', () => {
    const state = resetCleanCityWorld();
    const civ = state.getChosenCiv();

    // Remove the connected plant & mine from y = 21 and create an isolated plant at (42, 18) and coal mine at (50, 15)
    setTileStructure(state, 41, 21, 'none', { ownerCivId: civ.id });
    setTileStructure(state, 42, 21, 'none', { ownerCivId: civ.id });

    // Clear roads around (42, 18) so the Coal Power Plant has no road link
    setTileStructure(state, 42, 19, 'none', { ownerCivId: civ.id });
    setTileStructure(state, 42, 18, 'power_plant', { roadConnected: false, missingUtility: 'road' });
    setTileStructure(state, 50, 15, 'coal_mine', {
      roadConnected: false,
      missingUtility: 'road',
      resourceNode: 'coal',
      resourceAmount: 80,
    });

    // Simulate an 18% power deficit in the ledger
    civ.utilityLedger!.power.supplyMw = 82;
    civ.utilityLedger!.power.demandMw = 100;

    const chain = diagnoseMetric(state, 'power');
    expect(chain.status).toBe('critical');
    expect(chain.steps[0].headline).toContain('Power short -18%');

    const plantStep = chain.steps.find(
      (s) => s.headline.includes('Coal Power Plant') && s.headline.includes('(42, 18)') && s.headline.includes('Coal Mine')
    );
    expect(plantStep).toBeDefined();
    expect(plantStep?.focusCoord).toEqual({ x: 42, y: 18 });
    expect(plantStep?.fixTool).toBe('civ_road');
    expect(plantStep?.fixLabel).toBe('Link Road');
  });

  it('detects unpowered and unwatered housing with concrete focus coordinates and fix tools', () => {
    const state = resetCleanCityWorld();
    setTileStructure(state, 38, 21, 'house', { powered: false, missingUtility: 'power' });
    setTileStructure(state, 39, 21, 'house', { watered: false, missingUtility: 'water' });

    const housing = diagnoseMetric(state, 'housing');
    expect(housing.status).not.toBe('healthy');
    const powerStep = housing.steps.find((s) => s.id === 'housing-unpowered');
    const waterStep = housing.steps.find((s) => s.id === 'housing-unwatered');
    expect(powerStep?.focusCoord).toEqual({ x: 38, y: 21 });
    expect(powerStep?.fixTool).toBe('civ_power');
    expect(waterStep?.focusCoord).toEqual({ x: 39, y: 21 });
    expect(waterStep?.fixTool).toBe('civ_aqueduct');

    const water = diagnoseMetric(state, 'water');
    expect(water.status).not.toBe('healthy');
    expect(water.steps.some((s) => s.focusCoord?.x === 39 && s.focusCoord?.y === 21 && s.fixTool === 'civ_aqueduct')).toBe(
      true
    );
  });

  it('traces contaminated Water Pump intake directly to the offending Sewage Outfall', () => {
    const state = resetCleanCityWorld();
    // Adjacent water tile with sewage contamination + outfall nearby
    setTileStructure(state, 48, 22, 'none', { terrain: 'water', elevation: 0, waterContam: 65 });
    state.tiles[22][48].waterContam = 65;
    setTileStructure(state, 48, 21, 'water_pump');
    setTileStructure(state, 50, 22, 'sewage_outfall');

    const waterChain = diagnoseMetric(state, 'water');
    expect(waterChain.status).toBe('critical');
    const contamStep = waterChain.steps.find((s) => s.id === 'water-contam-48-21');
    expect(contamStep).toBeDefined();
    expect(contamStep?.headline).toContain('65% contaminated');
    expect(contamStep?.focusCoord).toEqual({ x: 50, y: 22 });
    expect(contamStep?.fixTool).toBe('civ_water_treatment');

    const pumpDiag = diagnoseBuilding(state, 48, 21);
    expect(pumpDiag.status).toBe('critical');
    expect(pumpDiag.steps.some((s) => s.id === 'bldg-pump-contam' && s.focusCoord?.x === 50 && s.focusCoord?.y === 22)).toBe(
      true
    );
  });

  it('diagnoses deficits across food, gold (with stockouts), faith, population, and happiness', () => {
    const state = resetCleanCityWorld();
    const civ = state.getChosenCiv();

    // Force deficits
    civ.food = 8;
    civ.population = 450;
    civ.housingCap = 450;
    civ.gold = 5;
    civ.health = 35;
    civ.homelessCount = 15;
    state.faith = 40;
    state.maxFaith = 500;
    setTileStructure(state, 44, 19, 'market', { stockout: true });
    setTileStructure(state, 46, 19, 'none', { ownerCivId: civ.id }); // remove hospital
    setTileStructure(state, 47, 19, 'none', { ownerCivId: civ.id }); // remove police
    setTileStructure(state, 38, 21, 'house', { crimeRisk: 75, pollution: 70 });

    const foodChain = diagnoseMetric(state, 'food');
    expect(foodChain.status).not.toBe('healthy');
    expect(foodChain.steps.some((s) => s.fixTool === 'civ_farm')).toBe(true);

    const goldChain = diagnoseMetric(state, 'gold');
    expect(goldChain.status).not.toBe('healthy');
    expect(goldChain.steps.some((s) => s.id === 'gold-stockouts' && s.focusCoord?.x === 44 && s.focusCoord?.y === 19)).toBe(
      true
    );

    const faithChain = diagnoseMetric(state, 'faith');
    expect(faithChain.status).not.toBe('healthy');
    expect(faithChain.steps.some((s) => s.fixTool === 'civ_shrine')).toBe(true);

    const popChain = diagnoseMetric(state, 'population');
    expect(popChain.status).toBe('critical');
    expect(popChain.steps.some((s) => s.id === 'pop-housing-cap' && s.fixTool === 'zone_res')).toBe(true);

    const happyChain = diagnoseMetric(state, 'happiness');
    expect(happyChain.status).not.toBe('healthy');
    expect(happyChain.steps.some((s) => s.fixTool !== undefined)).toBe(true);
  });

  it('diagnoseBuilding pinpoints root causes for disconnected, unpowered, vacant, polluted vs thriving buildings', () => {
    const state = resetCleanCityWorld();

    // 1. Thriving building
    const thriving = diagnoseBuilding(state, 40, 21);
    expect(thriving.status).toBe('healthy');
    expect(thriving.steps[0].severity).toBe('ok');
    expect(thriving.steps[0].headline).toContain('thriving');

    // 2. Road-disconnected building
    setTileStructure(state, 40, 17, 'market', { roadConnected: false, missingUtility: 'road' });
    const disconnected = diagnoseBuilding(state, 40, 17);
    expect(disconnected.status).toBe('critical');
    const roadStep = disconnected.steps.find((s) => s.id === 'bldg-no-road');
    expect(roadStep).toBeDefined();
    expect(roadStep?.fixTool).toBe('civ_road');
    expect(roadStep?.focusCoord).toBeDefined();

    // 3. Unpowered building (grid-reach gap while city has power surplus)
    setTileStructure(state, 38, 21, 'house', { powered: false, missingUtility: 'power' });
    const unpowered = diagnoseBuilding(state, 38, 21);
    expect(unpowered.status).toBe('critical');
    const pwrStep = unpowered.steps.find((s) => s.id === 'bldg-no-power');
    expect(pwrStep).toBeDefined();
    expect(pwrStep?.fixTool).toBe('civ_substation');
    expect(pwrStep?.focusCoord).toBeDefined();

    // 4. Vacant business
    setTileStructure(state, 44, 19, 'market', { vacantSince: 10 });
    const vacant = diagnoseBuilding(state, 44, 19);
    expect(vacant.status).toBe('critical');
    expect(vacant.steps.some((s) => s.id === 'bldg-vacant')).toBe(true);

    // 5. Polluted house next to a polluting factory — identifies exact factory coord (distance 1 < coal plant distance 2)
    setTileStructure(state, 39, 22, 'factory');
    setTileStructure(state, 39, 21, 'house', { pollution: 68 });
    const polluted = diagnoseBuilding(state, 39, 21);
    expect(polluted.status).toBe('critical');
    const smogStep = polluted.steps.find((s) => s.id === 'bldg-pollution');
    expect(smogStep).toBeDefined();
    expect(smogStep?.detail).toContain('(39, 22)');
    expect(smogStep?.focusCoord).toEqual({ x: 39, y: 22 });
    expect(smogStep?.fixTool).toBe('civ_park');
  });

  it('is strictly deterministic and causes zero WorldState mutation', () => {
    const state = resetCleanCityWorld();
    const beforeSnapshot = state.serialize();

    const firstPass: Record<string, CausalChain> = {};
    for (const metric of WHY_METRIC_IDS) {
      firstPass[metric] = diagnoseMetric(state, metric);
    }
    const bldgFirst = diagnoseBuilding(state, 40, 21);
    const emptyFirst = diagnoseBuilding(state, 10, 10);

    const afterFirstSnapshot = state.serialize();
    expect(afterFirstSnapshot).toBe(beforeSnapshot);

    // Second pass must be deep-equal (deterministic, zero Math.random)
    for (const metric of WHY_METRIC_IDS) {
      expect(diagnoseMetric(state, metric)).toEqual(firstPass[metric]);
    }
    expect(diagnoseBuilding(state, 40, 21)).toEqual(bldgFirst);
    expect(diagnoseBuilding(state, 10, 10)).toEqual(emptyFirst);
    expect(state.serialize()).toBe(beforeSnapshot);
  });

  it('safely escapes HTML and renders causal breadcrumbs and action controls in WhyPanel', () => {
    const xss = `<img src=x onerror="alert('xss')"> & "District"`;
    expect(escapeHtml(xss)).toBe('&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt; &amp; &quot;District&quot;');

    const chain: CausalChain = {
      subject: `Market at (42, 18) · ${xss}`,
      summary: `Summary with <script>evil()</script>`,
      status: 'critical',
      steps: [
        {
          id: 's1',
          severity: 'critical',
          headline: 'Power short -18%',
          detail: 'Grid deficit',
          metricDelta: '-18 MW',
          focusCoord: { x: 42, y: 18 },
          fixTool: 'civ_road',
          fixLabel: 'Link Road',
          overlay: 'network_gaps',
        },
        {
          id: 's2',
          severity: 'warn',
          headline: 'Coal Plant isolated',
          detail: `Affected: ${xss}`,
        },
      ],
    };

    const html = renderCausalChainHtml(chain);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;evil()&lt;/script&gt;');
    expect(html).toContain('class="why-arrow"');
    expect(html).toContain('data-why-focus="42,18"');
    expect(html).toContain('data-why-fix="civ_road"');
    expect(html).toContain('data-why-overlay-toggle="network_gaps"');

    // Controller works safely in headless Node (no document) as well
    const focused: Coord[] = [];
    const fixed: Array<{ tool: ToolId; coord?: Coord; overlay?: OverlayMode }> = [];
    const ctrl = new WhyPanelController({
      focusTile: (c) => focused.push(c),
      applyFix: (tool, coord, overlay) => fixed.push({ tool, coord, overlay }),
    });
    const state = resetCleanCityWorld();
    ctrl.openForMetric(state, 'power');
    expect(ctrl.isOpen()).toBe(true);
    expect(ctrl.getLastChain()?.subject).toBe('Power Grid');
    ctrl.close();
    expect(ctrl.isOpen()).toBe(false);
  });
});
