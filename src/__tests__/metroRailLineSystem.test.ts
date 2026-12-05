import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import {
  TRANSIT_MODE_SPECS,
  buildServiceProfile,
  buildStopList,
  makeServiceSample,
  planLineRoute,
  sampleServiceProfile,
} from '../render3d/dynamic/transitService.ts';
import { candidateStopsForLine } from '../render/routeQuery.ts';
import type { TransitLine } from '../types.ts';

function prepFlat(world: WorldState, x0: number, y0: number, x1: number, y1: number, civId: number): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = world.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.ownerCivId = civId;
      t.zone = 'none';
      t.pollution = 0;
      t.subwayTunnel = false;
      t.hasSubwayStation = false;
    }
  }
}

function setupWorld(): { world: WorldState; civId: number } {
  const world = new WorldState();
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.era = 3;
  prepFlat(world, 10, 10, 80, 60, civ.id);
  return { world, civId: civ.id };
}

function laySubwaySegment(world: WorldState, x0: number, y0: number, x1: number, y1: number): void {
  let x = x0;
  let y = y0;
  while (true) {
    const t = world.tiles[y][x];
    t.subwayTunnel = true;
    t.buildProgress = 100;
    if (x === x1 && y === y1) break;
    if (x !== x1) x += Math.sign(x1 - x);
    else if (y !== y1) y += Math.sign(y1 - y);
  }
}

function placeSubwayStation(world: WorldState, x: number, y: number): { x: number; y: number } {
  const t = world.tiles[y][x];
  t.subwayTunnel = true;
  t.structure = 'metro_station';
  t.hasSubwayStation = true;
  t.buildProgress = 100;
  return { x, y };
}

function placeRailStation(world: WorldState, x: number, y: number): { x: number; y: number } {
  const t = world.tiles[y][x];
  t.structure = 'train_station';
  t.buildProgress = 100;
  return { x, y };
}

const linesOf = (world: WorldState, mode: string): TransitLine[] => world.transitLines.filter((l) => l.mode === mode);

describe('Metro & Rail multi-line system, corridor chaining, and Circle Loops', () => {
  it('chains a 4-station rail corridor into 1 continuous multi-stop line instead of 3 two-station shuttles', () => {
    const { world, civId } = setupWorld();
    for (let x = 20; x <= 50; x++) {
      const t = world.tiles[25][x];
      t.structure = 'rail_track';
      t.buildProgress = 100;
      t.ownerCivId = civId;
    }
    const stations = [20, 30, 40, 50].map((x) => placeRailStation(world, x, 25));
    evaluateCitySystems(world);

    const rail = linesOf(world, 'rail');
    expect(rail.length).toBe(1);
    const line = rail[0];
    expect(line.stops?.length).toBe(2);
    const allStops = [line.from, ...(line.stops ?? []), line.to].map((s) => `${s.x},${s.y}`);
    for (const st of stations) expect(allStops).toContain(`${st.x},${st.y}`);
    expect(line.path?.length).toBeGreaterThanOrEqual(31);
  });

  it('decomposes a branching T-junction subway network into Trunk + Branch with distinct colors and an Interchange Hub', () => {
    const { world } = setupWorld();
    // Main trunk: x = 20..50 at y = 25 (stations at 20, 30, 40, 50)
    laySubwaySegment(world, 20, 25, 50, 25);
    placeSubwayStation(world, 20, 25);
    const hub = placeSubwayStation(world, 30, 25);
    placeSubwayStation(world, 40, 25);
    placeSubwayStation(world, 50, 25);

    // South branch off hub (30,25) down to (30,45) with stations at 35 and 45
    laySubwaySegment(world, 30, 25, 30, 45);
    placeSubwayStation(world, 30, 35);
    placeSubwayStation(world, 30, 45);

    evaluateCitySystems(world);
    const metro = linesOf(world, 'metro');
    expect(metro.length).toBe(2);

    // Distinct colors & names (e.g. M1 Red Line, M2 Blue Line)
    expect(metro[0].color).toBeDefined();
    expect(metro[1].color).toBeDefined();
    expect(metro[0].color).not.toBe(metro[1].color);
    expect(metro[0].name).not.toBe(metro[1].name);

    // Longest diameter trunk (east + south = 5 stops) + remaining west branch (2 stops) meeting at hub
    const stopCounts = metro.map((l) => 2 + (l.stops?.length ?? 0)).sort((a, b) => b - a);
    expect(stopCounts).toEqual([5, 2]);

    // Shared junction station is marked as a transfer hub
    expect(world.tiles[hub.y][hub.x].transferHub).toBe(true);
    expect(metro.every((l) => l.isTransferHub)).toBe(true);
  });

  it('supports custom multi-line Metro networks (e.g. Red Line + Blue Circle Loop) sharing tunnels and suppresses duplicate auto-lines', () => {
    const { world, civId } = setupWorld();
    // Build a rectangular loop of subway tunnels with 4 corner stations:
    // A(20,20) -- B(36,20) -- C(36,34) -- D(20,34) -- back to A(20,20)
    laySubwaySegment(world, 20, 20, 36, 20);
    laySubwaySegment(world, 36, 20, 36, 34);
    laySubwaySegment(world, 36, 34, 20, 34);
    laySubwaySegment(world, 20, 34, 20, 20);
    // Plus an east spur from B(36,20) to E(48,20)
    laySubwaySegment(world, 36, 20, 48, 20);

    const A = placeSubwayStation(world, 20, 20);
    const B = placeSubwayStation(world, 36, 20);
    const C = placeSubwayStation(world, 36, 34);
    const D = placeSubwayStation(world, 20, 34);
    const E = placeSubwayStation(world, 48, 20);

    // Validate live preview on the closed loop A->B->C->D->A
    const loopPreview = world.previewTransitLineRoute('metro', [A, B, C, D], true);
    expect(loopPreview.valid).toBe(true);
    expect(loopPreview.legPaths.length).toBe(4);
    expect(loopPreview.path[0]).toEqual(A);
    expect(loopPreview.path[loopPreview.path.length - 1]).toEqual(A);

    // Create custom Blue Circle Loop covering A->B->C->D->A
    const circle = world.createTransitLine({
      mode: 'metro',
      name: 'M1 Circle Line',
      color: '#2563eb',
      from: A,
      stops: [B, C],
      to: D,
      loop: true,
      fleetSize: 2,
      civId,
    });
    expect(circle).not.toBeNull();
    expect(circle!.loop).toBe(true);
    expect(circle!.customEdited).toBe(true);

    // Create custom Red Express sharing A--B and continuing to E
    const express = world.createTransitLine({
      mode: 'metro',
      name: 'M2 East Express',
      color: '#e11d48',
      from: A,
      stops: [B],
      to: E,
      loop: false,
      civId,
    });
    expect(express).not.toBeNull();

    evaluateCitySystems(world);
    const metro = linesOf(world, 'metro');
    // Both custom lines exist and NO redundant auto-corridors are spawned because all connected station pairs are covered!
    expect(metro.length).toBe(2);
    expect(metro.some((l) => l.name === 'M1 Circle Line' && l.loop === true)).toBe(true);
    expect(metro.some((l) => l.name === 'M2 East Express' && !l.loop)).toBe(true);

    // Candidate stop query returns all metro stations across the network (not just 2 tiles off path)
    const candidates = candidateStopsForLine(express!, world.tiles);
    const candKeys = new Set(candidates.map((c) => `${c.x},${c.y}`));
    expect(candKeys.has(`${C.x},${C.y}`)).toBe(true);
    expect(candKeys.has(`${D.x},${D.y}`)).toBe(true);
  });

  it('reports broken legs cleanly in previewTransitLineRoute and routes across curved/diagonal subway tunnels', () => {
    const { world } = setupWorld();
    const s1 = { x: 20, y: 20 };
    const s2 = { x: 34, y: 26 };
    const isolated = placeSubwayStation(world, 55, 40);

    // Build a curved/diagonal subway tunnel between s1 and s2, then place stations at both ends
    const curvePlan = world.planCorridor({
      tool: 'civ_subway',
      mode: 'curve',
      start: s1,
      control: { x: 27, y: 20 },
      end: s2,
      snap: false,
    });
    expect(curvePlan.valid).toBe(true);
    expect(world.applyCorridorPlan(curvePlan, { tool: 'civ_subway' }).appliedCount).toBeGreaterThan(0);
    placeSubwayStation(world, s1.x, s1.y);
    placeSubwayStation(world, s2.x, s2.y);

    const okPreview = world.previewTransitLineRoute('metro', [s1, s2], false);
    expect(okPreview.valid).toBe(true);
    expect(okPreview.path.length).toBeGreaterThanOrEqual(10);

    const brokenPreview = world.previewTransitLineRoute('metro', [s1, s2, isolated], false);
    expect(brokenPreview.valid).toBe(false);
    expect(brokenPreview.failedLeg).toBe(1);
    expect(brokenPreview.reason).toContain('No connected subway tunnel');
  });

  it('runs Circle Loop trains continuously around the circuit without reversing in buildServiceProfile', () => {
    const { world, civId } = setupWorld();
    laySubwaySegment(world, 20, 20, 30, 20);
    laySubwaySegment(world, 30, 20, 30, 30);
    laySubwaySegment(world, 30, 30, 20, 30);
    laySubwaySegment(world, 20, 30, 20, 20);
    const A = placeSubwayStation(world, 20, 20);
    const B = placeSubwayStation(world, 30, 20);
    const C = placeSubwayStation(world, 30, 30);
    const D = placeSubwayStation(world, 20, 30);

    const loopLine = world.createTransitLine({
      mode: 'metro',
      name: 'Ring',
      from: A,
      stops: [B, C],
      to: D,
      loop: true,
      civId,
    })!;
    const planned = planLineRoute(loopLine, world.tiles);
    expect(planned).not.toBeNull();
    expect(planned!.stopIdx.length).toBeGreaterThanOrEqual(3); // B, C, D between A..A

    const stops = buildStopList(planned!.stopIdx, 0, planned!.pts.length - 1);
    const spec = TRANSIT_MODE_SPECS.metro;
    const profile = buildServiceProfile(stops, spec, true);
    expect(profile.cycle).toBeGreaterThan(0);

    // Every phase on a loop line moves forward (dir === 1, continuous circular loop, never reversing)
    const sample = makeServiceSample();
    for (let k = 0; k < 20; k++) {
      sampleServiceProfile(profile, (k / 20) * profile.cycle, sample);
      expect(sample.dir).toBe(1);
    }
  });

  it('persists custom multi-stop lines and loop flag across updateTransitLine, snapshot restore, and serialize/deserialize', () => {
    const { world, civId } = setupWorld();
    laySubwaySegment(world, 20, 20, 32, 20);
    laySubwaySegment(world, 32, 20, 32, 32);
    laySubwaySegment(world, 32, 32, 20, 32);
    laySubwaySegment(world, 20, 32, 20, 20);
    const A = placeSubwayStation(world, 20, 20);
    const B = placeSubwayStation(world, 32, 20);
    const C = placeSubwayStation(world, 32, 32);
    const D = placeSubwayStation(world, 20, 32);

    const line = world.createTransitLine({
      mode: 'metro',
      name: 'Gold Line',
      color: '#eab308',
      from: A,
      stops: [B],
      to: C,
      loop: false,
      civId,
    })!;

    // Edit route to add D and flip to Circle Loop
    expect(world.updateTransitLine(line.id, { stops: [B, C], to: D, loop: true, name: 'Gold Circle' })).toBe(true);
    const edited = world.transitLines.find((l) => l.id === line.id)!;
    expect(edited.loop).toBe(true);
    expect(edited.name).toBe('Gold Circle');
    expect(edited.stops).toEqual([B, C]);
    expect(edited.to).toEqual(D);

    // Snapshot round-trip
    const snap = world.toSnapshot();
    const copy = new WorldState();
    copy.restoreFromSnapshot(snap);
    const snapLine = copy.transitLines.find((l) => l.id === line.id);
    expect(snapLine).toBeDefined();
    expect(snapLine!.loop).toBe(true);
    expect(snapLine!.name).toBe('Gold Circle');
    expect(snapLine!.color).toBe('#eab308');
    expect(snapLine!.stops).toEqual([B, C]);

    // Full serialize/deserialize round-trip
    const saved = world.serialize();
    const loaded = WorldState.deserialize(saved);
    const loadedLine = loaded.transitLines.find((l) => l.id === line.id);
    expect(loadedLine).toBeDefined();
    expect(loadedLine!.loop).toBe(true);
    expect(loadedLine!.name).toBe('Gold Circle');
    expect(loadedLine!.color).toBe('#eab308');
    expect(loadedLine!.stops).toEqual([B, C]);
  });

  it('erases subway tunnels beneath surface buildings, roads, zones, and water pipes in Underground X-Ray mode without touching surface structures, and supports Undo/Redo', () => {
    const { world, civId } = setupWorld();
    // Tile 1: Skyscraper + zone + water pipe + subway tunnel
    const bldg = world.tiles[25][25];
    bldg.structure = 'apartment';
    bldg.level = 3;
    bldg.zone = 'residential';
    bldg.ownerCivId = civId;
    bldg.buildProgress = 100;
    bldg.waterPipe = true;
    bldg.subwayTunnel = true;

    // Tile 2: Road + sidewalk subway entrance + subway tunnel + water pipe
    const road = world.tiles[25][26];
    road.structure = 'road';
    road.ownerCivId = civId;
    road.buildProgress = 100;
    road.waterPipe = true;
    road.subwayTunnel = true;
    road.hasSubwayStation = true;

    // Tile 3: Building with NO subway tunnel (must be ignored in Subway-Only mode!)
    const safeHouse = world.tiles[25][27];
    safeHouse.structure = 'house';
    safeHouse.zone = 'residential';
    safeHouse.ownerCivId = civId;
    safeHouse.buildProgress = 100;
    safeHouse.waterPipe = true;
    safeHouse.subwayTunnel = false;

    const coords = [
      { x: 25, y: 25 },
      { x: 26, y: 25 },
      { x: 27, y: 25 },
    ];

    // Preview in Subway-Only X-Ray mode targets ONLY the 2 subway tiles and labels Surface Safe
    const prev = world.previewToolDetails('smite_clear', coords, {
      undergroundOnly: { subway: true, water: false, tunnels: false },
    });
    expect(prev.validTiles).toBe(2);
    expect(prev.label).toContain('Subway');
    expect(prev.label).toContain('Surface Safe');

    // Erase in Subway-Only X-Ray mode
    const res = world.applyToolToTiles('smite_clear', coords, {
      undergroundOnly: { subway: true, water: false, tunnels: false },
    });
    expect(res.appliedCount).toBe(2);

    // Subway tunnels gone, while buildings, roads, zones, AND water pipes remain 100% intact!
    expect(bldg.subwayTunnel).toBe(false);
    expect(bldg.structure).toBe('apartment');
    expect(bldg.level).toBe(3);
    expect(bldg.zone).toBe('residential');
    expect(bldg.waterPipe).toBe(true);

    expect(road.subwayTunnel).toBe(false);
    expect(road.structure).toBe('road');
    expect(road.waterPipe).toBe(true);
    // Sidewalk entrance survived first pass (tunnel removed first), then a second click removes the sidewalk entrance while keeping the road intact!
    expect(road.hasSubwayStation).toBe(true);
    const res2 = world.applyToolToTiles('smite_clear', [{ x: 26, y: 25 }], {
      undergroundOnly: { subway: true, water: false, tunnels: false },
    });
    expect(res2.appliedCount).toBe(1);
    expect(road.hasSubwayStation).toBe(false);
    expect(road.structure).toBe('road');

    // Untouched house & pipe without subway tunnel
    expect(safeHouse.structure).toBe('house');
    expect(safeHouse.waterPipe).toBe(true);

    // Undo restores sidewalk station, then restores both subway tunnels!
    expect(world.undo().restored).toBe(true);
    expect(world.tiles[25][26].hasSubwayStation).toBe(true);
    expect(world.undo().restored).toBe(true);
    expect(world.tiles[25][25].subwayTunnel).toBe(true);
    expect(world.tiles[25][26].subwayTunnel).toBe(true);
    expect(world.tiles[25][25].structure).toBe('apartment');
  });

  it('exposes Subway-Only X-Ray and Erase Tunnels controls in index.html', async () => {
    const fsMod = (await import('node:fs' as string)) as { readFileSync(p: string, enc: string): string };
    const html = fsMod.readFileSync(new URL('../../index.html', import.meta.url).pathname, 'utf-8');
    expect(html).toContain('id="btn-flyout-erase-subway"');
    expect(html).toContain('id="btn-ug-subway-only"');
    expect(html).toContain('id="btn-ug-erase"');
    expect(html).toContain('id="btn-ug-bore-subway"');
  });
});
