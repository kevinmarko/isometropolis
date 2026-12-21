import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { buildProceduralCitizenLifeStory, buildUnitLifeStory } from '../sim/citizenLifeStory.ts';

describe('Citizen Follow & Life Story inspector', () => {
  it('builds a full life story with Home, Workplace, and congestion complaint for a commuter/truck', () => {
    const w = new WorldState('living_pantheon', 7101);
    const civ = w.getChosenCiv();
    const cap = civ.capital!;

    const homeTile = w.tiles[cap.y][cap.x];
    homeTile.ownerCivId = civ.id;
    homeTile.structure = 'apartment';
    homeTile.buildProgress = 100;
    homeTile.powered = true;
    homeTile.watered = true;

    const workTile = w.tiles[cap.y + 2][cap.x + 3];
    workTile.ownerCivId = civ.id;
    workTile.structure = 'office_tower';
    workTile.buildProgress = 100;
    workTile.powered = true;
    workTile.watered = true;

    const roadTile = w.tiles[cap.y + 1][cap.x + 1];
    roadTile.ownerCivId = civ.id;
    roadTile.structure = 'road';
    roadTile.roadStyle = 'street';
    roadTile.trafficLoad = 88; // Gridlock complaint trigger

    const unit = w.spawnUnit({
      role: 'freight_truck',
      civId: civ.id,
      x: roadTile.x + 0.5,
      y: roadTile.y + 0.5,
      tx: workTile.x + 0.5,
      ty: workTile.y + 0.5,
      state: 'move',
      homeX: homeTile.x,
      homeY: homeTile.y,
      carryType: 'none',
      carryAmount: 0,
      hp: 40,
      maxHp: 40,
      attack: 0,
      cooldown: 0,
      era: civ.era,
      animPhase: 0,
      stateTimer: 4,
    });

    const story = buildUnitLifeStory(w, unit);
    expect(story.name.length).toBeGreaterThan(3);
    expect(story.homeCoord).toEqual({ x: homeTile.x, y: homeTile.y });
    expect(story.workCoord).toEqual({ x: workTile.x, y: workTile.y });
    expect(story.topFeedbackKind).toBe('complaint');
    expect(story.topFeedbackTitle).toMatch(/Traffic|Gridlock|Bottleneck/i);
  });

  it('builds a skipper life story for a fishing boat and procedural story for a pedestrian walker', () => {
    const w = new WorldState('living_pantheon', 7102);
    const civ = w.getChosenCiv();
    const cap = civ.capital!;

    const dockTile = w.tiles[cap.y][cap.x + 2];
    dockTile.ownerCivId = civ.id;
    dockTile.terrain = 'sand';
    dockTile.structure = 'dock';
    dockTile.buildProgress = 100;

    const shoalTile = w.tiles[cap.y][cap.x + 4];
    shoalTile.terrain = 'water';
    shoalTile.elevation = 0;
    shoalTile.resourceNode = 'fish';
    shoalTile.resourceAmount = 50;

    const boat = w.spawnUnit({
      role: 'boat',
      civId: civ.id,
      x: shoalTile.x + 0.5,
      y: shoalTile.y + 0.5,
      tx: shoalTile.x + 0.5,
      ty: shoalTile.y + 0.5,
      state: 'work',
      homeX: dockTile.x,
      homeY: dockTile.y,
      carryType: 'food',
      carryAmount: 6,
      hp: 40,
      maxHp: 40,
      attack: 0,
      cooldown: 0,
      era: civ.era,
      animPhase: 0,
      stateTimer: 4,
    });

    const boatStory = buildUnitLifeStory(w, boat);
    expect(boatStory.roleLabel).toContain('Fishing');
    expect(boatStory.workCoord).toEqual({ x: shoalTile.x, y: shoalTile.y });

    const walkTile = w.tiles[cap.y][cap.x];
    walkTile.ownerCivId = civ.id;
    walkTile.trafficLoad = 5;
    walkTile.pollution = 0;
    const pedStory = buildProceduralCitizenLifeStory(w, {
      kind: 'pedestrian',
      x: walkTile.x + 0.5,
      z: walkTile.y + 0.5,
      speed: 1.4,
      ageSec: 5,
    });
    expect(pedStory.name.length).toBeGreaterThan(3);
    expect(pedStory.routeSummary).toContain('Walking');
  });
});
