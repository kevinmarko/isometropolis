import { describe, expect, it } from 'vitest';
import { computeCityAttractiveness, computeEconomyBreakdown } from '../sim/civAi.ts';
import { WorldState } from '../sim/engine.ts';
import { problemTileKeys, worstProblemSpot } from '../sim/problemSpots.ts';
import type { Tile } from '../types.ts';

const blank = (): Tile => ({ ownerCivId: 1, plagueTimer: 0, wasteLoad: 0 }) as Tile;
const grid = (): Tile[][] => Array.from({ length: 64 }, () => Array.from({ length: 64 }, blank));

describe('advisor problem pins', () => {
  it('has no spot when there are no problem tiles', () => {
    expect(worstProblemSpot([])).toBeUndefined();
  });

  it('jumps to a problem tile in the biggest cluster, not to the middle of the map', () => {
    const cluster = [{ x: 40, y: 40 }, { x: 41, y: 40 }, { x: 42, y: 41 }];
    const spot = worstProblemSpot([{ x: 2, y: 2 }, ...cluster]);
    expect(cluster).toContainEqual(spot);
  });

  it("outlines only the civ's problem tiles near the landing spot", () => {
    const tiles = grid();
    tiles[20][20].plagueTimer = 4;
    tiles[20][21].plagueTimer = 4;
    tiles[20][22] = { ...blank(), plagueTimer: 4, ownerCivId: 2 };
    tiles[60][60].plagueTimer = 4;
    tiles[21][20].wasteLoad = 90;
    expect([...problemTileKeys(tiles, 1, 'plague', { x: 20, y: 20 })].sort()).toEqual(['20,20', '21,20']);
    expect([...problemTileKeys(tiles, 1, 'trash', { x: 20, y: 20 })]).toEqual(['20,21']);
  });

  it('pins the sickness and trash cards to the tiles that have them', () => {
    const world = new WorldState();
    const civ = world.getChosenCiv();
    const sick = world.tiles[70][70];
    sick.ownerCivId = civ.id;
    sick.plagueTimer = 4;
    // The economy pass rebuilds the utility ledger, so take it first and then report trash with nowhere to go.
    const econ = computeEconomyBreakdown(world, civ);
    civ.utilityLedger!.waste.generatedPerTick = 100;
    civ.utilityLedger!.waste.disposalCapPerTick = 0;
    const dirty = world.tiles[90][90];
    dirty.ownerCivId = civ.id;
    dirty.wasteLoad = 90;
    const recs = computeCityAttractiveness(world, civ, econ, undefined, undefined, { serviceGaps: true }).recommendations;
    expect(recs.find((r) => r.id === 'health')).toMatchObject({ focus: { x: 70, y: 70 }, problem: 'plague' });
    expect(recs.find((r) => r.id === 'util_trash_capacity')).toMatchObject({ focus: { x: 90, y: 90 }, problem: 'trash' });
  });
});
