/**
 * Bulldozing or building over an unexplored ruin loses its relic, and the player is warned before the click. Only a
 * funded dig brings a relic up. Digging underground leaves a ruin alone, and computer civs keep what they turn up.
 */
import { describe, expect, it } from 'vitest';
import { TOOL_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { renderWorld } from '../render/sprites.ts';
import { recommendSmartToolForTile } from '../sim/smartTools.ts';
import { RUIN_LOSS_WARNING, destroyUnexploredRuin, fundRuinsDigOnTile, isUnexploredRuin } from '../sim/tourism.ts';
import type { CameraState, Coord, Tile, ToolId } from '../types.ts';

const AT = { x: 40, y: 40 };

/** A flat grass square around (28..56, 28..56) owned by the player, with a serviced road along y = 39. */
function makeWorld(): WorldState {
  const world = cachedWorldFromKey('ruin-loss:living_pantheon:4242', () => new WorldState('living_pantheon', 4242));
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  civ.gold = 20_000;
  civ.wood = 20_000;
  civ.stone = 20_000;
  civ.archaeology = undefined;
  for (let y = 28; y <= 56; y++) {
    for (let x = 28; x <= 56; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = y === 39 && x >= 32 && x <= 52 ? 'road' : 'none';
      t.buildProgress = t.structure === 'road' ? 100 : 0;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.ownerCivId = civ.id;
      t.historic = false;
      t.waterPipe = false;
      t.excavated = undefined;
      t.ruinKind = undefined;
      t.ruinArtifactSeed = undefined;
    }
  }
  return world;
}

function ruin(world: WorldState, x = AT.x, y = AT.y, extra: Partial<Tile> = {}): Tile {
  const t = world.tiles[y][x];
  t.structure = 'ruins';
  t.buildProgress = 100;
  t.ruinArtifactSeed = 77;
  Object.assign(t, extra);
  return t;
}

const relics = (world: WorldState): number =>
  world.civs.reduce((n, c) => n + (c.archaeology?.artifacts.filter((a) => a.source === 'ruins').length ?? 0), 0);
const lostNews = (world: WorldState): boolean => world.chronicle.some((c) => /buried there is lost/.test(c.text));

function expectLost(world: WorldState, t: Tile): void {
  expect(isUnexploredRuin(t)).toBe(false);
  expect(relics(world)).toBe(0);
  expect(lostNews(world)).toBe(true);
}

describe('clearing an unexplored ruin loses its relic', () => {
  it('bulldozing it gives no relic and says so', () => {
    const world = makeWorld();
    const t = ruin(world);
    expect(world.applyToolToTiles('smite_clear', [AT]).appliedCount).toBe(1);
    expect(t.structure).toBe('none');
    expectLost(world, t);
  });

  for (const tool of ['civ_house', 'civ_park', 'civ_road', 'civ_bike_lane', 'civ_aqueduct', 'civ_el_rail'] as ToolId[]) {
    it(`building over it with ${tool} gives no relic`, () => {
      const world = makeWorld();
      const t = ruin(world);
      expect(world.applyToolToTiles(tool, [AT]).appliedCount).toBeGreaterThan(0);
      expect(t.structure).not.toBe('ruins');
      expectLost(world, t);
    });
  }

  it('a large building that covers it gives no relic', () => {
    const world = makeWorld();
    const t = ruin(world, AT.x + 1, AT.y + 1);
    expect(world.applyToolToTiles('civ_museum', [AT]).appliedCount).toBeGreaterThan(0);
    expect(t.structure).not.toBe('ruins');
    expectLost(world, t);
  });

  it('a tunnel bored through it gives no relic', () => {
    const world = makeWorld();
    const t = ruin(world, AT.x, AT.y, { elevation: 3, terrain: 'mountain' });
    world.applyTunnelBore(
      { entry: { x: AT.x - 1, y: AT.y }, interior: [AT], exit: { x: AT.x + 1, y: AT.y }, axis: 'EW' },
      'rail',
      'street',
      world.chosenCivId
    );
    expectLost(world, t);
  });

  it('flattening or carving the ground under it gives no relic', () => {
    for (const tool of ['level_terrain', 'carve_river'] as ToolId[]) {
      const world = makeWorld();
      const t = ruin(world);
      t.elevation = 2;
      const spot = tool === 'level_terrain' ? [{ x: AT.x, y: AT.y + 2 }, AT] : [AT];
      if (tool === 'level_terrain') world.tiles[AT.y + 2][AT.x].elevation = 0;
      world.applyToolToTiles(tool, spot);
      expect(t.structure, tool).not.toBe('ruins');
      expectLost(world, t);
    }
  });

  it('undo brings the unexplored ruin back, and a dig then finds the relic', () => {
    const world = makeWorld();
    ruin(world);
    world.applyToolToTiles('smite_clear', [AT]);
    expect(world.undo().restored).toBe(true);
    expect(isUnexploredRuin(world.tiles[AT.y][AT.x])).toBe(true);
    expect(fundRuinsDigOnTile(world, world.getChosenCiv(), AT.x, AT.y).ok).toBe(true);
    expect(relics(world)).toBe(1);
  });

  it('a subway dug underneath leaves the ruin unexplored', () => {
    const world = makeWorld();
    const t = ruin(world);
    expect(world.applyToolToTiles('civ_subway', [AT]).appliedCount).toBeGreaterThan(0);
    expect(isUnexploredRuin(t)).toBe(true);
    expect(relics(world)).toBe(0);
    expect(lostNews(world)).toBe(false);
  });

  it('a computer civ that clears a ruin keeps the relic', () => {
    const world = makeWorld();
    const rival = world.civs.find((c) => c.id !== world.chosenCivId && c.isAlive)!;
    const t = ruin(world, AT.x, AT.y, { ownerCivId: rival.id });
    destroyUnexploredRuin(world, rival, t);
    expect(rival.archaeology?.artifacts.filter((a) => a.source === 'ruins').length).toBe(1);
    expect(lostNews(world)).toBe(false);
  });

  it('burned-out rubble is cleared without a word', () => {
    const world = makeWorld();
    ruin(world, AT.x, AT.y, { ruinKind: 'collapsed', excavated: true });
    expect(world.previewToolDetails('smite_clear', [AT]).warning).toBeUndefined();
    world.applyToolToTiles('smite_clear', [AT]);
    expect(lostNews(world)).toBe(false);
  });
});

describe('the warning comes before the click', () => {
  it('shows for the bulldozer, a building, a road, a bike lane and reshaping the ground', () => {
    const world = makeWorld();
    ruin(world);
    for (const tool of ['smite_clear', 'civ_house', 'civ_road', 'civ_bike_lane', 'carve_river'] as ToolId[]) {
      expect(world.previewToolDetails(tool, [AT]).warning, tool).toBe(RUIN_LOSS_WARNING);
    }
    // Levelling takes its height from where the brush starts: down to the water here
    const sea = { x: AT.x, y: AT.y + 2 };
    world.tiles[sea.y][sea.x].elevation = 0;
    expect(world.previewToolDetails('level_terrain', [sea, AT]).warning).toBe(RUIN_LOSS_WARNING);
    expect(world.previewToolDetails('level_terrain', [AT]).warning).toBeUndefined();
  });

  it('shows when a large building would cover the ruin with any of its cells', () => {
    const world = makeWorld();
    ruin(world, AT.x + 1, AT.y + 1);
    expect(world.previewToolDetails('civ_museum', [AT]).warning).toBe(RUIN_LOSS_WARNING);
  });

  it('shows anywhere along a drag', () => {
    const world = makeWorld();
    ruin(world);
    const drag = [38, 39, 40, 41].map((x) => ({ x, y: AT.y }));
    expect(world.previewToolDetails('civ_road', drag).warning).toBe(RUIN_LOSS_WARNING);
  });

  it('stays quiet for tools that leave the ruin, and on open ground', () => {
    const world = makeWorld();
    ruin(world);
    for (const tool of ['zone_res', 'paint_district', 'inspect', 'civ_subway', 'rain_cloud'] as ToolId[]) {
      expect(world.previewToolDetails(tool, [AT]).warning, tool).toBeUndefined();
    }
    expect(world.previewToolDetails('civ_house', [{ x: 34, y: 45 }]).warning).toBeUndefined();
  });

  it('matches what a click does: no warning where the tool cannot touch the ruin', () => {
    const world = makeWorld();
    const rival = world.civs.find((c) => c.id !== world.chosenCivId && c.isAlive)!;
    ruin(world, AT.x, AT.y, { ownerCivId: rival.id });
    expect(world.previewToolDetails('smite_clear', [AT]).warning).toBeUndefined();
    expect(world.previewToolDetails('civ_house', [AT]).warning).toBeUndefined();
  });

  /** A world that can be put back between tools, so hundreds of them can be tried on the same ruin. */
  function reusableWorld(): { world: WorldState; reset: () => Tile } {
    const world = makeWorld();
    const civ = world.getChosenCiv();
    const box: { t: Tile; was: Record<string, unknown> }[] = [];
    for (let y = 28; y <= 56; y++) {
      for (let x = 28; x <= 56; x++) box.push({ t: world.tiles[y][x], was: { ...(world.tiles[y][x] as unknown as Record<string, unknown>) } });
    }
    const reset = (): Tile => {
      for (const { t, was } of box) Object.assign(t, was);
      civ.gold = 20_000;
      civ.archaeology = undefined;
      world.units = [];
      world.transitLines = [];
      world.aerialLines = [];
      world.faith = 500;
      return ruin(world);
    };
    return { world, reset };
  }

  /** Disasters and monsters are not building or bulldozing: they are left as they were. */
  const tools = (Object.keys(TOOL_DEFS) as ToolId[]).filter((id) => TOOL_DEFS[id].category !== 'wrath');

  function mismatch(world: WorldState, t: Tile, what: string, warned: boolean): string | null {
    const lost = !isUnexploredRuin(t) && relics(world) === 0;
    expect(relics(world), `${what} hands out a relic for free`).toBe(0);
    if (lost === warned) return null;
    return `${what}: ${lost ? 'loses the relic without a warning' : 'warns but keeps the ruin'}`;
  }

  it('for every tool, warns exactly when a click would lose the relic', () => {
    const { world, reset } = reusableWorld();
    const wrong: string[] = [];
    let losing = 0;
    for (const tool of tools) {
      const t = reset();
      const warned = world.previewToolDetails(tool, [AT]).warning === RUIN_LOSS_WARNING;
      world.applyToolToTiles(tool, [AT]);
      if (!isUnexploredRuin(t)) losing++;
      const bad = mismatch(world, t, tool, warned);
      if (bad) wrong.push(bad);
    }
    expect(wrong).toEqual([]);
    expect(losing).toBeGreaterThan(50);
  });

  it('for every drag tool, the same with the ruin at the start, middle and end of the drag', () => {
    const { world, reset } = reusableWorld();
    const wrong: string[] = [];
    for (const tool of tools.filter((id) => TOOL_DEFS[id].dragLine)) {
      for (const from of [AT.x, AT.x - 3, AT.x - 6]) {
        const t = reset();
        const drag = Array.from({ length: 7 }, (_, i) => ({ x: from + i, y: AT.y }));
        const warned = world.previewToolDetails(tool, drag).warning === RUIN_LOSS_WARNING;
        world.applyToolToTiles(tool, drag);
        const bad = mismatch(world, t, `${tool} from x=${from}`, warned);
        if (bad) wrong.push(bad);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('a drag over mountains, where roads and rail can tunnel, warns the same way', () => {
    const { world, reset } = reusableWorld();
    const wrong: string[] = [];
    for (const tool of ['civ_road', 'civ_rail', 'civ_highway', 'civ_road_tunnel', 'civ_rail_tunnel'] as const) {
      const t = reset();
      for (let x = AT.x - 2; x <= AT.x + 2; x++) world.tiles[AT.y][x].elevation = 4;
      for (const x of [AT.x - 3, AT.x + 3]) world.tiles[AT.y][x].elevation = 1;
      const plan = world.planCorridor({ tool, start: { x: AT.x - 3, y: AT.y }, end: { x: AT.x + 3, y: AT.y } });
      const coords = plan.coords.length >= 2 ? plan.coords : Array.from({ length: 7 }, (_, i) => ({ x: AT.x - 3 + i, y: AT.y }));
      const warned = world.previewToolDetails(tool, coords).warning === RUIN_LOSS_WARNING;
      if (tool === 'civ_road' || tool === 'civ_rail') world.applyCorridorPlan(plan, { tool, approveTunnel: true });
      else world.applyToolToTiles(tool, coords);
      // A road or railway replaces the ruin, through a bore or over the top. A highway deck or a tunnel tool passes it by.
      if (tool === 'civ_road' || tool === 'civ_rail') expect(warned, `${tool} over the mountain`).toBe(true);
      const bad = mismatch(world, t, tool, warned);
      if (bad) wrong.push(bad);
    }
    expect(wrong).toEqual([]);
  });

  it('corridor drags, which the map plans first, warn the same way', () => {
    const { world, reset } = reusableWorld();
    const wrong: string[] = [];
    for (const tool of ['civ_road', 'civ_rail', 'civ_highway', 'civ_el_rail', 'civ_hsr', 'civ_subway'] as const) {
      for (const from of [AT.x, AT.x - 3, AT.x - 6]) {
        const t = reset();
        const plan = world.planCorridor({ tool, start: { x: from, y: AT.y }, end: { x: from + 6, y: AT.y } });
        const warned = world.previewToolDetails(tool, plan.coords).warning === RUIN_LOSS_WARNING;
        world.applyCorridorPlan(plan, { tool });
        const bad = mismatch(world, t, `${tool} from x=${from}`, warned);
        if (bad) wrong.push(bad);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('smart pick offers the ruin card, not the bulldozer', () => {
    const world = makeWorld();
    const t = ruin(world);
    const pick = recommendSmartToolForTile(t, 3);
    expect(pick.tool).toBe('inspect');
    expect(pick.reason).toMatch(/Fund a dig/);
    expect(pick.reason).toMatch(/loses the relic/);
  });
});

/** Everything the 2D layer writes for a hover in the X-Ray view, as main.ts hands it over. */
function xrayText(world: WorldState, tool: ToolId, at: Coord): string[] {
  const written: string[] = [];
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get(bag, key) {
      if (key in bag) return bag[key];
      if (key === 'fillText') return (text: string) => written.push(text);
      if (key === 'measureText') return (text: string) => ({ width: text.length * 6 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop: () => {} });
      return () => {};
    },
  }) as unknown as CanvasRenderingContext2D;
  const cam: CameraState = { x: 0, y: 0, zoom: 1, rotation: 0 };
  const details = world.previewToolDetails(tool, [at]);
  renderWorld(ctx, world, cam, 800, 600, {
    hoverTile: at,
    selectedTile: null,
    previewTiles: [at],
    previewCostFaith: details.totalFaith,
    previewLabel: details.label,
    previewDetails: details,
    activeTool: tool,
    overlay: 'none',
    timeSec: 1,
    gridMode: 'off',
    showProblemBadges: false,
    viewLayer: 'underground',
  });
  return written;
}

describe('the X-Ray view warns too', () => {
  for (const tool of ['civ_aqueduct', 'civ_metro', 'civ_transit_portal'] as ToolId[]) {
    it(`under the cursor price for ${tool}`, () => {
      const world = makeWorld();
      ruin(world);
      expect(world.previewToolDetails(tool, [AT]).warning).toBe(RUIN_LOSS_WARNING);
      expect(xrayText(world, tool, AT)).toContain(RUIN_LOSS_WARNING);
      expect(xrayText(world, tool, { x: 34, y: 45 })).not.toContain(RUIN_LOSS_WARNING);
    });
  }
});
