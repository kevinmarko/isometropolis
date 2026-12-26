/**
 * Seasonal hydro output multipliers, grid causality diagnostics, and utility report seasonal notes.
 */
import { describe, expect, it } from 'vitest';
import { diagnoseMetric } from '../sim/causality/whyEngine.ts';
import { WorldState } from '../sim/engine.ts';
import { applyHydroImpoundment, computeHydroDamPowerMW } from '../sim/hydro.ts';
import { HYDRO_SEASON_MULT, formatSeasonalUtilityNote, hydroSeasonFactor } from '../sim/seasons.ts';
import { powerSourceCapacityMw } from '../sim/utilities/power.ts';
import { renderUtilityPanelHtml } from '../ui/utilityReport.ts';
import type { Season, Tile, UtilityLedger } from '../types.ts';

function createHydroWorld(season: Season): WorldState {
  const world = new WorldState('archipelago_realms', 4242);
  world.season = season;
  const civ = world.getChosenCiv();
  civ.era = 3;
  civ.gold = 10_000;
  for (let y = 0; y < world.tiles.length; y++) {
    const row = world.tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      t.terrain = 'grass';
      t.elevation = 2;
      t.structure = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.buildingRot = undefined;
      t.zone = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.hp = 100;
      t.maxHp = 100;
      t.onFire = 0;
      t.plagueTimer = 0;
      t.reservoirDepth = undefined;
      t.reservoirWaterY = undefined;
      t.reservoirDamKey = undefined;
      t.hasWaterfall = undefined;
    }
  }
  return world;
}

function placeHydroDamWithValley(world: WorldState, ox: number, oy: number): void {
  // Carve downstream drop for hydraulic head and ridges framing a compact 2×3 upstream basin
  // (keeps Spring 1.22× output comfortably below HYDRO_DAM_MAX_MW = 1600).
  for (let y = oy + 2; y <= oy + 4; y++) {
    for (let x = ox - 1; x <= ox + 2; x++) {
      world.tiles[y][x].elevation = 1;
    }
  }
  for (let y = oy - 4; y <= oy - 1; y++) {
    world.tiles[y][ox - 1].elevation = 3;
    world.tiles[y][ox + 2].elevation = 3;
  }
  for (let x = ox - 1; x <= ox + 2; x++) {
    world.tiles[oy - 4][x].elevation = 3;
  }
  const civ = world.getChosenCiv();
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.structure = 'hydro_dam';
      t.elevation = 2;
      t.multiTileOrigin = { x: ox, y: oy };
      t.multiTileSize = { w: 2, h: 2 };
      t.buildingRot = 0;
      t.buildProgress = 100;
      t.ownerCivId = civ.id;
    }
  }
  applyHydroImpoundment(world, ox, oy);
}

function placeFloodDamWithWater(world: WorldState, x: number, y: number): Tile {
  const civ = world.getChosenCiv();
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const nt = world.tiles[y + dy][x + dx];
    nt.terrain = 'water';
    nt.elevation = 0;
  }
  const dam = world.tiles[y][x];
  dam.terrain = 'water';
  dam.elevation = 0;
  dam.structure = 'flood_dam';
  dam.buildProgress = 100;
  dam.hp = 100;
  dam.maxHp = 100;
  dam.ownerCivId = civ.id;
  return dam;
}

const SAMPLE_LEDGER: UtilityLedger = {
  power: {
    sources: [{ structure: 'hydro_dam', count: 1, output: 600 }],
    supplyMw: 600,
    demandMw: 300,
    fuelGoldPerTick: 0,
  },
  water: {
    sources: [{ structure: 'water_pump', count: 1, output: 2000 }],
    supplyResidents: 2000,
    demandResidents: 1200,
    towerCount: 1,
    contaminatedPumps: 0,
  },
  sewage: {
    sources: [{ structure: 'sewage_plant', count: 1, output: 3000 }],
    capacityResidents: 3000,
    demandResidents: 1200,
    untreatedPct: 0,
  },
  waste: {
    sources: [{ structure: 'recycling_center', count: 1, output: 40 }],
    generatedPerTick: 10,
    disposalCapPerTick: 40,
    backlog: 0,
    landfills: [],
  },
};

describe('seasonal hydro power & grid transparency', () => {
  it('returns expected hydroSeasonFactor across all 4 seasons and undefined', () => {
    expect(hydroSeasonFactor(undefined)).toBe(1);
    expect(hydroSeasonFactor('Spring')).toBe(HYDRO_SEASON_MULT.Spring);
    expect(hydroSeasonFactor('Autumn')).toBe(HYDRO_SEASON_MULT.Autumn);
    expect(hydroSeasonFactor('Winter')).toBe(HYDRO_SEASON_MULT.Winter);
    expect(hydroSeasonFactor('Summer')).toBe(HYDRO_SEASON_MULT.Summer);
    expect(hydroSeasonFactor('Spring')).toBe(1.22);
    expect(hydroSeasonFactor('Autumn')).toBe(1.0);
    expect(hydroSeasonFactor('Winter')).toBe(0.9);
    expect(hydroSeasonFactor('Summer')).toBe(0.85);
  });

  it('orders computeHydroDamPowerMW as Spring > Autumn > Winter > Summer with 3-arg compatibility', () => {
    const world = createHydroWorld('Autumn');
    placeHydroDamWithValley(world, 30, 30);

    const baseMw = computeHydroDamPowerMW(world.tiles, 30, 30);
    const springMw = computeHydroDamPowerMW(world.tiles, 30, 30, 'Spring');
    const autumnMw = computeHydroDamPowerMW(world.tiles, 30, 30, 'Autumn');
    const winterMw = computeHydroDamPowerMW(world.tiles, 30, 30, 'Winter');
    const summerMw = computeHydroDamPowerMW(world.tiles, 30, 30, 'Summer');

    expect(autumnMw).toBe(baseMw);
    expect(springMw).toBeGreaterThan(autumnMw);
    expect(autumnMw).toBeGreaterThan(winterMw);
    expect(winterMw).toBeGreaterThan(summerMw);
  });

  it('scales powerSourceCapacityMw for both hydro_dam and flood_dam by world.season', () => {
    const world = createHydroWorld('Spring');
    const civ = world.getChosenCiv();
    placeHydroDamWithValley(world, 30, 30);
    const floodDam = placeFloodDamWithWater(world, 20, 20);

    const seasons: readonly Season[] = ['Spring', 'Autumn', 'Winter', 'Summer'];
    const hydroOut: Record<Season, number> = { Spring: 0, Autumn: 0, Winter: 0, Summer: 0 };
    const floodOut: Record<Season, number> = { Spring: 0, Autumn: 0, Winter: 0, Summer: 0 };

    for (const s of seasons) {
      world.season = s;
      hydroOut[s] = powerSourceCapacityMw(world, civ, world.tiles[30][30]);
      floodOut[s] = powerSourceCapacityMw(world, civ, floodDam);
      expect(hydroOut[s]).toBe(computeHydroDamPowerMW(world.tiles, 30, 30, s));
      expect(floodOut[s]).toBe(Number((22 * hydroSeasonFactor(s)).toFixed(2)));
    }

    expect(hydroOut.Spring).toBeGreaterThan(hydroOut.Autumn);
    expect(hydroOut.Autumn).toBeGreaterThan(hydroOut.Winter);
    expect(hydroOut.Winter).toBeGreaterThan(hydroOut.Summer);
    expect(floodOut.Spring).toBeGreaterThan(floodOut.Autumn);
    expect(floodOut.Autumn).toBeGreaterThan(floodOut.Winter);
    expect(floodOut.Winter).toBeGreaterThan(floodOut.Summer);
  });

  it('surfaces seasonal winter strain and spring snowmelt context in diagnoseMetric without breaking healthy status', () => {
    const world = createHydroWorld('Spring');
    const civ = world.getChosenCiv();
    civ.utilityLedger = {
      ...SAMPLE_LEDGER,
      power: { ...SAMPLE_LEDGER.power, supplyMw: 600, demandMw: 300 },
    };

    const springHealthy = diagnoseMetric(world, 'power');
    expect(springHealthy.status).toBe('healthy');
    const springContext = springHealthy.steps.find((s) => s.id === 'power-seasonal-context');
    expect(springContext).toBeDefined();
    expect(springContext?.severity).toBe('ok');
    expect(springContext?.detail).toBe(formatSeasonalUtilityNote('Spring', 'power'));

    // Winter surplus remains healthy with seasonal context
    world.season = 'Winter';
    const winterHealthy = diagnoseMetric(world, 'power');
    expect(winterHealthy.status).toBe('healthy');
    expect(winterHealthy.steps.find((s) => s.id === 'power-seasonal-context')?.detail).toBe(
      formatSeasonalUtilityNote('Winter', 'power')
    );

    // Winter deficit surfaces seasonal strain step
    civ.utilityLedger = {
      ...SAMPLE_LEDGER,
      power: { ...SAMPLE_LEDGER.power, supplyMw: 240, demandMw: 320 },
    };
    const winterDeficit = diagnoseMetric(world, 'power');
    expect(winterDeficit.status).toBe('critical');
    const winterFactor = winterDeficit.steps.find((s) => s.id === 'power-seasonal-factor');
    expect(winterFactor).toBeDefined();
    expect(winterFactor?.severity).toBe('warn');
    expect(winterFactor?.metricDelta).toBe('+32% demand');
    expect(winterFactor?.detail).toContain('Solar drops -35%');

    // Spring deficit highlights +22% hydro boost
    world.season = 'Spring';
    const springDeficit = diagnoseMetric(world, 'power');
    const springFactor = springDeficit.steps.find((s) => s.id === 'power-seasonal-factor');
    expect(springFactor).toBeDefined();
    expect(springFactor?.severity).toBe('warn');
    expect(springFactor?.metricDelta).toBe('+22% hydro');
  });

  it('renders seasonal notes in utility report for power and water only when season is supplied', () => {
    const powerWinter = renderUtilityPanelHtml('power', SAMPLE_LEDGER, 'Winter');
    expect(powerWinter).toContain('class="util-season-note"');
    expect(powerWinter).toContain(formatSeasonalUtilityNote('Winter', 'power'));

    const waterSummer = renderUtilityPanelHtml('water', SAMPLE_LEDGER, 'Summer');
    expect(waterSummer).toContain('class="util-season-note"');
    expect(waterSummer).toContain(formatSeasonalUtilityNote('Summer', 'water').replace(/&/g, '&amp;'));

    expect(renderUtilityPanelHtml('sewage', SAMPLE_LEDGER, 'Winter')).not.toContain('util-season-note');
    expect(renderUtilityPanelHtml('trash', SAMPLE_LEDGER, 'Summer')).not.toContain('util-season-note');
    expect(renderUtilityPanelHtml('power', SAMPLE_LEDGER)).not.toContain('util-season-note');
    expect(renderUtilityPanelHtml('water', SAMPLE_LEDGER)).not.toContain('util-season-note');
  });
});
