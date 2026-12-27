import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { startCityEvent, stepEventsTick } from '../sim/events.ts';
import { stepRivalNews } from '../sim/rivalNews.ts';
import { renderEvents } from '../ui/eventsView.ts';
import { pendingSpectacleRefunds } from '../sim/spectacles.ts';

function buildParadeRoad(world: WorldState, civId: number, x0 = 44, y = 50, len = 20): void {
  for (let i = 0; i < len; i++) {
    const t = world.tiles[y][x0 + i];
    t.terrain = 'grass';
    t.elevation = 1;
    t.ownerCivId = civId;
    t.structure = 'road';
    t.roadStyle = 'avenue_4lane';
    t.buildProgress = 100;
    t.roadConnected = true;
    t.powered = true;
    t.watered = true;
    t.hp = 100;
    t.maxHp = 100;
  }
}

describe('parade persistence & visible rival festivals', () => {
  it('persists active parades across compact and snapshot saves with deterministic progress and clean surge clearing', () => {
    const world = new WorldState('archipelago_realms', 97);
    const civ = world.getChosenCiv();
    civ.era = 2;
    civ.population = 120;
    buildParadeRoad(world, civ.id, 44, 50, 32);

    const ev = startCityEvent(world, 'parade', world.tiles[50][44]);
    expect(ev).not.toBeNull();
    ev!.trigger = 'player';
    ev!.paidGold = 150;
    expect(pendingSpectacleRefunds(world)).toEqual([]);

    // Advance into live phase so eventSurgeLoad is active on the route.
    let guard = 0;
    while (ev!.phase !== 'live' && guard++ < 80) world.stepWorldTick();
    world.stepWorldTick();
    const route = ev!.route!;
    expect(route.some((c) => (world.tiles[c.y][c.x].eventSurgeLoad ?? 0) > 0)).toBe(true);

    // Compact save/load preserves parade and keeps progression aligned with live world.
    const compact = WorldState.deserialize(world.serialize());
    const cEv = compact.events.find((e) => e.id === ev!.id);
    expect(cEv).toBeDefined();
    expect(cEv!.phase).toBe(ev!.phase);
    expect(cEv!.phaseTicksLeft).toBe(ev!.phaseTicksLeft);
    expect(cEv!.route).toEqual(route);

    // Advance both 3 ticks and confirm matching parade state.
    for (let i = 0; i < 3; i++) {
      world.stepWorldTick();
      compact.stepWorldTick();
    }
    const cEvAfter = compact.events.find((e) => e.id === ev!.id);
    expect(cEvAfter?.phase).toBe(ev!.phase);
    expect(cEvAfter?.phaseTicksLeft).toBe(ev!.phaseTicksLeft);

    // Advance to the end of the restored parade and verify zero stale eventSurgeLoad remains on its route.
    if (cEvAfter) {
      cEvAfter.phase = 'egress';
      cEvAfter.phaseTicksLeft = 1;
    }
    compact.stepWorldTick();
    compact.stepWorldTick();
    for (const c of route) {
      expect(compact.tiles[c.y][c.x].eventSurgeLoad ?? 0).toBe(0);
    }

    // Legacy save lacking savedParades loads with an empty events list.
    const parsed = JSON.parse(world.serialize());
    delete parsed.savedParades;
    const legacy = WorldState.deserialize(JSON.stringify(parsed));
    expect(legacy.events).toEqual([]);
  });

  it('hosts visible rival festivals, announces once in rivalNews, spawns zero rival crime, and hides from player renderEvents', () => {
    const world = new WorldState('archipelago_realms', 101);
    const civ = world.getChosenCiv();
    const rival = world.civs.find((c) => c.id !== civ.id)!;
    rival.isAlive = true;
    rival.population = 120;
    rival.capital = { x: 80, y: 80 };
    world.tiles[80][80].ownerCivId = rival.id;
    world.tiles[80][80].structure = 'town_hall';
    world.tiles[80][80].buildProgress = 100;
    buildParadeRoad(world, rival.id, 80, 81, 32);

    // First call seeds rivalNews bookkeeping.
    stepRivalNews(world);
    const rivalEv = startCityEvent(world, 'parade', world.tiles[81][80], rival.id);
    expect(rivalEv).not.toBeNull();
    expect(rivalEv!.civId).toBe(rival.id);
    expect(rivalEv!.issues).toEqual([]);
    rivalEv!.phase = 'live';

    const countFest = () =>
      world.chronicle.filter((c) => c.text.includes(rival.name) && c.text.includes('celebrating'));
    expect(countFest().length).toBe(0);
    stepRivalNews(world);
    const festLines = countFest();
    expect(festLines.length).toBe(1);
    expect(festLines[0].focusTile).toBeDefined();

    // Calling again does not re-announce the same rival festival.
    stepRivalNews(world);
    expect(countFest().length).toBe(1);

    // Player City Hall Events view excludes rival festivals.
    const html = renderEvents(world.events, civ.tourism?.activeEventSurges, civ.id, world);
    expect(html).not.toContain(rivalEv!.title);

    // Stepping rival events spawns zero rival crime incidents.
    stepEventsTick(world);
    expect((world.incidents ?? []).filter((i) => i.civId === rival.id)).toEqual([]);
  });
});
