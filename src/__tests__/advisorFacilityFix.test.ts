/**
 * The advisor's Fix button for deathcare and homelessness: when a cemetery, crematorium or shelter the city already
 * has lacks a road, power or water, offer that, not another building.
 */
import { describe, expect, it } from 'vitest';
import { computeCityAttractiveness, computeEconomyBreakdown } from '../sim/civAi.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { CEMETERY_CAPACITY_PER_LOT, stepDeathcareTick } from '../sim/deathcare.ts';
import { WorldState } from '../sim/engine.ts';
import { stepHomelessnessTick } from '../sim/homelessness.ts';
import type { StructureType, Tile } from '../types.ts';

/** A city with one facility on clear ground, with every utility it could need. */
function cityWith(structure: StructureType) {
  const w = new WorldState();
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.population = 400;
  for (let y = 17; y <= 23; y++) {
    for (let x = 17; x <= 23; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
    }
  }
  const facility = w.tiles[20][20];
  facility.structure = structure;
  facility.buildProgress = 100;
  const road = w.tiles[20][21];
  road.structure = 'road';
  road.buildProgress = 100;
  // Evaluate the city once, so the flags and reports set below are not overwritten by another pass.
  const econ = computeEconomyBreakdown(w, civ);
  facility.roadConnected = true;
  facility.powered = true;
  facility.watered = true;
  return { w, civ, facility, road, econ };
}

type City = ReturnType<typeof cityWith>;

function cutRoad(city: City): void {
  city.road.structure = 'none';
  city.facility.roadConnected = false;
}

function deathcareTip(city: City) {
  stepDeathcareTick(city.w, city.civ, [city.facility], false);
  return computeCityAttractiveness(city.w, city.civ, city.econ).recommendations.find((r) => r.id === 'deathcare');
}

function housingTip(city: City, unhoused = 60) {
  city.civ.homelessCount = unhoused;
  stepHomelessnessTick(city.w, city.civ, [city.facility] as Tile[], false);
  return computeCityAttractiveness(city.w, city.civ, city.econ).recommendations.find((r) => r.id === 'homelessness');
}

describe('advisor Fix for a facility that lacks a utility', () => {
  it('roadless cemetery suggests a road', () => {
    const city = cityWith('cemetery');
    cutRoad(city);
    const tip = deathcareTip(city);
    expect(tip?.toolId).toBe('civ_road');
    expect(tip?.focus).toEqual({ x: 20, y: 20 });
    expect(tip?.headline).toBe(`${STRUCTURE_DEFS.cemetery.label} Needs a Road`);
  });

  it('unpowered crematorium suggests power', () => {
    const city = cityWith('crematorium');
    city.facility.powered = false;
    const tip = deathcareTip(city);
    expect(tip?.toolId).toBe('civ_power');
    expect(tip?.headline).toBe('Crematorium Needs Power');
  });

  it('dry crematorium suggests water', () => {
    const city = cityWith('crematorium');
    city.facility.watered = false;
    expect(deathcareTip(city)?.toolId).toBe('civ_aqueduct');
  });

  it('asks for the road first when the crematorium has nothing', () => {
    const city = cityWith('crematorium');
    cutRoad(city);
    city.facility.powered = false;
    city.facility.watered = false;
    expect(deathcareTip(city)?.toolId).toBe('civ_road');
  });

  it('still suggests another cemetery when the ones there are full', () => {
    const city = cityWith('cemetery');
    city.civ.era = 1;
    city.civ.pendingDeceased = 40;
    city.facility.cemeteryUsed = CEMETERY_CAPACITY_PER_LOT;
    expect(deathcareTip(city)?.toolId).toBe('civ_cemetery');
  });

  it('dry shelter suggests water, unpowered shelter suggests power', () => {
    const dry = cityWith('homeless_shelter');
    dry.facility.watered = false;
    expect(housingTip(dry)?.toolId).toBe('civ_aqueduct');

    const dark = cityWith('homeless_shelter');
    dark.facility.powered = false;
    expect(housingTip(dark)?.toolId).toBe('civ_power');
  });

  it('roadless shelter suggests a road', () => {
    const city = cityWith('homeless_shelter');
    cutRoad(city);
    const tip = housingTip(city);
    expect(tip?.toolId).toBe('civ_road');
    expect(tip?.focus).toEqual({ x: 20, y: 20 });
  });

  it('a town too early for shelters is not offered one', () => {
    const city = cityWith('park');
    city.civ.era = 1;
    city.w.districts = [];
    const tip = housingTip(city);
    expect(tip?.toolId).toBe('paint_district');
  });

  it('offers a shelter once the city can build one', () => {
    const city = cityWith('park');
    expect(housingTip(city)?.toolId).toBe('civ_homeless_shelter');
  });
});
