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
    dockTile.powered = true;
    dockTile.watered = true;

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
    for (let y = 0; y < w.tiles.length; y++) {
      for (let x = 0; x < w.tiles[y].length; x++) {
        const t = w.tiles[y][x];
        if (t.ownerCivId === civ.id) {
          t.powered = true;
          t.watered = true;
          t.missingUtility = undefined;
        }
      }
    }
    walkTile.ownerCivId = civ.id;
    walkTile.powered = true;
    walkTile.watered = true;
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
    expect(pedStory.name).not.toContain('undefined');
    for (let s = -20; s < 120; s++) {
      const n = buildProceduralCitizenLifeStory(w, {
        kind: 'sedan',
        x: walkTile.x + 0.5,
        z: walkTile.y + 0.5,
        speed: 2,
        ageSec: 1,
        storySeed: s,
      }).name;
      expect(n).not.toContain('undefined');
    }
    expect(pedStory.routeSummary).toContain('Walking');

    // Citizens react to active telegraphed disasters and refined fuel boosts
    // (landfall given: this town stands by a pond, and ponds draw no hurricanes)
    w.startTelegraphedDisaster('hurricane', cap);
    const warnStory = buildProceduralCitizenLifeStory(w, {
      kind: 'pedestrian',
      x: walkTile.x + 0.5,
      z: walkTile.y + 0.5,
      speed: 1.4,
      ageSec: 5,
    });
    expect(warnStory.topFeedbackKind).toBe('complaint');
    expect(warnStory.topFeedbackTitle).toContain('No Plan Set');

    civ.businessEcosystem = {
      civId: civ.id,
      diversityScore: 40,
      distinctCommoditiesProduced: 2,
      commodityVarietyMult: 1,
      b2bMatchedProcessors: 1,
      b2bProcessorCount: 1,
      anchorStoreHalos: 0,
      hospitalityFootfallBonusPct: 0,
      sectors: { hospitalityCount: 0, retailCount: 0, financeCount: 0, specialtyIndustryCount: 0 },
      commodityFlows: [{ commodity: 'refined_fuel', supplierCount: 1, buyerCount: 1, linkedBuyers: 1, b2bSynergyActive: true }],
      buildingNotes: {},
    };
    const truck = w.spawnUnit({
      role: 'freight_truck',
      civId: civ.id,
      x: walkTile.x + 0.5,
      y: walkTile.y + 0.5,
      tx: walkTile.x + 0.5,
      ty: walkTile.y + 0.5,
      state: 'move',
      homeX: walkTile.x,
      homeY: walkTile.y,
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
    expect(buildUnitLifeStory(w, truck).activityLine).toContain('Refined Fuel');

    // Age I unpowered building (no missingUtility) must NOT trigger a fake Power Outage
    w.activeDisaster = null;
    walkTile.powered = false;
    walkTile.missingUtility = undefined;
    const age1Story = buildProceduralCitizenLifeStory(w, {
      kind: 'pedestrian',
      x: walkTile.x + 0.5,
      z: walkTile.y + 0.5,
      speed: 1.4,
      ageSec: 5,
      storySeed: 12345,
      originX: walkTile.x + 0.5,
      originZ: walkTile.y + 0.5,
    });
    expect(age1Story.topFeedbackTitle).not.toContain('Power Outage');

    // Passing fixed storySeed/origin keeps procedural citizen name & home stable across moving coords
    const movedStory = buildProceduralCitizenLifeStory(w, {
      kind: 'pedestrian',
      x: walkTile.x + 4.5,
      z: walkTile.y + 3.5,
      speed: 1.4,
      ageSec: 12,
      storySeed: 12345,
      originX: walkTile.x + 0.5,
      originZ: walkTile.y + 0.5,
    });
    expect(movedStory.name).toBe(age1Story.name);
    expect(movedStory.homeCoord).toEqual(age1Story.homeCoord);

    // emergency_drainage during hurricane impact counts as mitigated praise
    w.startTelegraphedDisaster('hurricane', cap);
    expect(w.chooseDisasterResponse('emergency_drainage').ok).toBe(true);
    w.activeDisaster!.stage = 'impact';
    const sheltered = buildProceduralCitizenLifeStory(w, {
      kind: 'pedestrian',
      x: walkTile.x + 0.5,
      z: walkTile.y + 0.5,
      speed: 1.4,
      ageSec: 5,
    });
    expect(sheltered.topFeedbackKind).toBe('praise');
    expect(sheltered.topFeedbackTitle).toContain('Sheltered Through');

    // Wildlife unit receives wild-fauna story instead of fake city Home/Work
    const deer = w.spawnUnit({
      role: 'wildlife',
      civId: null,
      x: walkTile.x + 1.5,
      y: walkTile.y + 1.5,
      tx: walkTile.x + 2.5,
      ty: walkTile.y + 2.5,
      state: 'idle',
      homeX: walkTile.x + 1,
      homeY: walkTile.y + 1,
      carryType: 'none',
      carryAmount: 0,
      hp: 20,
      maxHp: 20,
      attack: 0,
      cooldown: 0,
      era: 1,
      animPhase: 0,
      stateTimer: 2,
    });
    expect(buildUnitLifeStory(w, deer).roleLabel).toBe('Wild Fauna');
  });
});
