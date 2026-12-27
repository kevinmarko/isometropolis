/**
 * Every tool, tried on a ruin wherever it can reach. The warning is for the whole click, but a tool writes more tiles
 * than the ones under the pointer: a second lane, a twin ramp, the far end of a large lot. So each case first applies
 * the tool on clear ground to see which tiles it writes, then puts one unexplored ruin on each of them in turn: if the
 * click loses the relic there, the preview must have warned.
 */
import { describe, expect, it } from 'vitest';
import { TOOL_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { RUIN_LOSS_WARNING, isUnexploredRuin } from '../sim/tourism.ts';
import type { Coord, Tile, ToolId } from '../types.ts';

const AT = { x: 40, y: 40 };
const LO = 24;
const HI = 60;

/** Disasters and monsters are not building or bulldozing. */
const TOOLS = (Object.keys(TOOL_DEFS) as ToolId[]).filter((id) => TOOL_DEFS[id].category !== 'wrath');
const DRAG_TOOLS = TOOLS.filter((id) => TOOL_DEFS[id].dragLine);

type Scene = (world: WorldState) => void;

function flatGround(world: WorldState): void {
  const civ = world.getChosenCiv();
  for (let y = LO; y <= HI; y++) {
    for (let x = LO; x <= HI; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = 'none';
      t.buildProgress = 0;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.ownerCivId = civ.id;
      t.historic = false;
      t.waterPipe = false;
      t.subwayTunnel = false;
      t.excavated = undefined;
      t.ruinKind = undefined;
      t.ruinArtifactSeed = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
    }
  }
}

function road(world: WorldState, x: number, y: number): void {
  const t = world.tiles[y][x];
  t.structure = 'road';
  t.buildProgress = 100;
}

/** A world holding one scene, which can be put back between tools so that thousands of cases share it. */
function stage(scene: Scene): { world: WorldState; reset: () => void } {
  const world = cachedWorldFromKey('ruinSweep:living_pantheon:4242', () => new WorldState('living_pantheon', 4242));
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  civ.archaeology = undefined;
  flatGround(world);
  scene(world);
  const was: [Record<string, unknown>, Record<string, unknown>][] = [];
  for (let y = LO; y <= HI; y++) {
    for (let x = LO; x <= HI; x++) {
      const t = world.tiles[y][x] as unknown as Record<string, unknown>;
      was.push([t, structuredClone(t)]);
    }
  }
  const civWas = structuredClone({ cities: civ.cities, capital: civ.capital, wonderBuilt: civ.wonderBuilt });
  const unitsWas = world.units.slice();
  const linesWas = world.transitLines.slice();
  const aerialWas = world.aerialLines.slice();
  const reset = (): void => {
    // Only what a case changed is written back: cloning a thousand tiles each time would be most of the run.
    for (const [bag, saved] of was) {
      for (const key in bag) if (!(key in saved)) bag[key] = undefined;
      for (const key in saved) {
        const v = saved[key];
        if (typeof v === 'object' && v !== null) bag[key] = structuredClone(v);
        else if (bag[key] !== v) bag[key] = v;
      }
    }
    Object.assign(civ, structuredClone(civWas), { gold: 20_000, wood: 20_000, stone: 20_000, archaeology: undefined });
    civ.miracleReadyTick = undefined;
    world.units = unitsWas.slice();
    world.transitLines = linesWas.slice();
    world.aerialLines = aerialWas.slice();
    world.faith = 500;
  };
  return { world, reset };
}

/** What a tool writes, as far as a ruin cares: not the ownership and coverage that any build redraws around it. */
const shape = (t: Tile): string =>
  `${t.structure}|${t.elevation}|${t.terrain}|${t.zone}|${t.waterPipe ? 1 : 0}|${t.hasBikeLane ? 1 : 0}|${t.elevatedDeck?.kind ?? ''}|${t.tunnelTube?.groupId ?? ''}`;

function ruinAt(world: WorldState, c: Coord): Tile {
  const t = world.tiles[c.y][c.x];
  t.structure = 'ruins';
  t.buildProgress = 100;
  t.zone = 'none';
  t.excavated = undefined;
  t.ruinKind = undefined;
  t.ruinArtifactSeed = 77;
  return t;
}

const relics = (world: WorldState): number => world.getChosenCiv().archaeology?.artifacts.filter((a) => a.source === 'ruins').length ?? 0;

interface Sweep {
  silent: string[];
  /** Cases the preview did warn about. */
  warned: number;
}

/** Tries `tool` on `coords` with a ruin on each tile it writes; records the clicks that lose a relic unwarned. */
function sweep(s: ReturnType<typeof stage>, tool: ToolId, coords: Coord[], label: string, out: Sweep): void {
  const { world, reset } = s;
  reset();
  const before: string[] = [];
  for (let y = LO; y <= HI; y++) for (let x = LO; x <= HI; x++) before.push(shape(world.tiles[y][x]));
  world.applyToolToTiles(tool, coords);
  const written = new Map<string, Coord>(coords.map((c) => [`${c.x},${c.y}`, c]));
  let i = 0;
  for (let y = LO; y <= HI; y++) {
    for (let x = LO; x <= HI; x++) if (shape(world.tiles[y][x]) !== before[i++]) written.set(`${x},${y}`, { x, y });
  }
  reset();
  // A preview changes nothing, so ask about one ruin at a time, then try all the unwarned tiles in one click.
  const unwarned: Coord[] = [];
  for (const c of written.values()) {
    const t = world.tiles[c.y][c.x];
    // A ruin only stands on dry ground that nothing else is on.
    if (t.structure !== 'none' || t.elevation === 0) continue;
    const was = { ...t };
    ruinAt(world, c);
    if (world.previewToolDetails(tool, coords).warning === RUIN_LOSS_WARNING) out.warned++;
    else unwarned.push(c);
    Object.assign(t, was);
  }
  if (unwarned.length === 0) return;
  const ruins = unwarned.map((c) => ({ c, t: ruinAt(world, c) }));
  world.applyToolToTiles(tool, coords);
  expect(relics(world), `${tool} ${label} hands out a relic for free`).toBe(0);
  for (const { c, t } of ruins) if (!isUnexploredRuin(t)) out.silent.push(`${tool} ${label}: (${c.x - AT.x}, ${c.y - AT.y})`);
}

const line = (from: Coord, dx: number, dy: number, n: number): Coord[] =>
  Array.from({ length: n }, (_, i) => ({ x: from.x + dx * i, y: from.y + dy * i }));

/** Tools that lay a line, so which side a second lane or a deck falls on can depend on the way it is drawn. */
const LINE_TOOLS: ToolId[] = [
  'civ_road',
  'civ_highway',
  'civ_sunken_highway',
  'civ_rail',
  'civ_hsr',
  'civ_el_rail',
  'civ_canal',
  'civ_road_tunnel',
  'civ_rail_tunnel',
  'civ_avenue_tram_corridor',
];

const openGround: Scene = (world) => {
  for (let x = 30; x <= 54; x++) road(world, x, 36);
};

describe('no tool takes a relic without warning first', () => {
  it('on a single click, wherever the tool reaches', () => {
    const s = stage(openGround);
    const out: Sweep = { silent: [], warned: 0 };
    for (const tool of TOOLS) sweep(s, tool, [AT], 'click', out);
    expect(out.silent).toEqual([]);
    expect(out.warned).toBeGreaterThan(100);
  });

  it('on a drag, including the lane beside it', () => {
    const s = stage(openGround);
    const out: Sweep = { silent: [], warned: 0 };
    for (const tool of DRAG_TOOLS) {
      sweep(s, tool, line(AT, 1, 0, 5), 'dragged east', out);
      sweep(s, tool, line(AT, 0, 1, 5), 'dragged south', out);
    }
    for (const tool of LINE_TOOLS) {
      sweep(s, tool, line(AT, -1, 0, 5), 'dragged west', out);
      sweep(s, tool, line(AT, 0, -1, 5), 'dragged north', out);
      sweep(s, tool, line(AT, 1, 1, 5), 'dragged diagonally', out);
    }
    expect(out.silent).toEqual([]);
  });

  it('at the end of a two-lane expressway, where one ramp click builds two', () => {
    const out: Sweep = { silent: [], warned: 0 };
    for (const [name, dx, dy] of [['east', 1, 0], ['west', -1, 0], ['south', 0, 1], ['north', 0, -1]] as const) {
      // The deck stops one tile short of the click, coming from the far side
      const s = stage((world) => {
        openGround(world);
        const deck = line({ x: AT.x - dx * 7, y: AT.y - dy * 7 }, dx, dy, 7);
        expect(world.applyToolToTiles('civ_highway', deck).appliedCount).toBeGreaterThan(0);
      });
      for (const side of [-1, 0, 1]) {
        const at = { x: AT.x + side * Math.abs(dy), y: AT.y + side * Math.abs(dx) };
        sweep(s, 'civ_highway_ramp', [at], `at the end of an expressway running ${name}`, out);
        sweep(s, 'civ_highway', [at], `at the end of an expressway running ${name}`, out);
      }
    }
    expect(out.silent).toEqual([]);
  });

  it('shaping ground at every height, with a wide brush', () => {
    // Columns of height 0 to 4, so each shaping tool meets the height at which it sinks or raises a ruin away
    const s = stage((world) => {
      for (let y = 34; y <= 46; y++) {
        for (let x = 34; x <= 46; x++) {
          const t = world.tiles[y][x];
          t.elevation = ((x - 34) % 5) as Tile['elevation'];
          t.terrain = t.elevation === 0 ? 'water' : t.elevation === 4 ? 'mountain' : 'grass';
        }
      }
    });
    const out: Sweep = { silent: [], warned: 0 };
    for (const tool of TOOLS.filter((id) => TOOL_DEFS[id].category === 'terraform')) {
      for (let x = 39; x <= 43; x++) {
        const height = `height ${(x - 34) % 5}`;
        const brush = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ x: x + dx, y: 40 + dy })));
        sweep(s, tool, [{ x, y: 40 }], `on ${height}`, out);
        sweep(s, tool, brush, `brushed around ${height}`, out);
      }
    }
    expect(out.silent).toEqual([]);
    expect(out.warned).toBeGreaterThan(20);
  });
});
