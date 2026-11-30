/**
 * Elevated-highway decks: what Demolish takes first, why an El-Hwy drag cannot cross Elevated Rail, and the age each
 * build button's tooltip promises.
 */
import { describe, expect, it } from 'vitest';
// @ts-ignore vite ?raw import (no vite/client types in this tsconfig)
import indexHtml from '../../index.html?raw';
import { BRIDGE_KIND_DEFS, ROAD_STYLE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { stampElevatedHighwayPair } from '../sim/highwayBuild.ts';
import { getToolMinEra } from '../sim/smartTools.ts';
import type { BridgeKind, Coord, RoadStyle, StructureType, Tile, ToolId } from '../types.ts';
import { resetTile } from './helpers/render3dProbe.ts';

const Y = 50;
const X = 34;

function flatWorld(): WorldState {
  const w = new WorldState();
  for (const row of w.tiles) {
    for (const t of row) {
      resetTile(t);
      t.resourceNode = 'none';
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      t.historic = false;
      t.hasRailCrossing = false;
      t.hasOverpass = false;
      t.hasSubwayStation = false;
      t.subwayTunnel = false;
      t.roadStyle = undefined;
      t.waterPipe = undefined;
    }
  }
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  w.infiniteMana = true;
  w.markAllRenderDirty();
  return w;
}

const at = (w: WorldState, x: number, y = Y): Tile => w.tiles[y][x];
const row = (x0: number, x1: number, y = Y): Coord[] => Array.from({ length: x1 - x0 + 1 }, (_, i) => ({ x: x0 + i, y }));

function put(w: WorldState, x: number, y: number, structure: StructureType): void {
  Object.assign(w.tiles[y][x], { structure, level: 1, ...(structure === 'road' ? { roadStyle: 'cobble' } : {}) });
}

function drag(w: WorldState, tool: ToolId, start: Coord, end: Coord) {
  const plan = w.planCorridor({ tool, start, end });
  return { plan, res: w.applyToolToTiles(tool, plan.coords) };
}

/** An east-west El-Hwy on x 30..39: lanes on y = Y and Y + 1, over a street on whichever rows `streets` names. */
function highwayWorld(streets: number[] = [Y, Y + 1]): WorldState {
  const w = flatWorld();
  for (const y of streets) for (const c of row(30, 39, y)) put(w, c.x, c.y, 'road');
  expect(drag(w, 'civ_highway', { x: 30, y: Y }, { x: 39, y: Y }).res.appliedCount).toBe(20);
  return w;
}

const hasDeck = (w: WorldState, x: number, y = Y): boolean => at(w, x, y).elevatedDeck?.kind === 'highway';

describe('Demolish on an elevated highway', () => {
  it('takes both lanes of the deck first and leaves the streets, then takes the street', () => {
    const w = highwayWorld();
    const click = [{ x: X, y: Y }];
    expect(w.previewToolDetails('smite_clear', click).label).toBe('Highway deck only · Free');
    expect(w.applyToolToTiles('smite_clear', click).appliedCount).toBe(1);
    for (const y of [Y, Y + 1]) {
      expect(hasDeck(w, X, y)).toBe(false);
      expect(at(w, X, y).structure).toBe('road');
    }
    expect(hasDeck(w, X + 1)).toBe(true);
    w.applyToolToTiles('smite_clear', click);
    expect(at(w, X).structure).toBe('none');
    expect(at(w, X, Y + 1).structure).toBe('road');
  });

  it('leaves the ground alone when one drag covers both lanes, whichever lane comes first', () => {
    for (const coords of [
      [...row(32, 35), ...row(32, 35, Y + 1)],
      [...row(32, 35, Y + 1), ...row(32, 35)],
    ]) {
      const w = highwayWorld();
      expect(w.previewToolDetails('smite_clear', coords).label).toBe('8 highway deck tiles only · Free');
      expect(w.applyToolToTiles('smite_clear', coords).appliedCount).toBe(8);
      for (const c of coords) {
        expect(at(w, c.x, c.y).elevatedDeck).toBeUndefined();
        expect(at(w, c.x, c.y).structure).toBe('road');
      }
    }
  });

  it('keeps the street under the other lane when the clicked lane stands over open ground', () => {
    const w = highwayWorld([Y + 1]);
    const coords = [
      { x: X, y: Y },
      { x: X, y: Y + 1 },
    ];
    expect(w.applyToolToTiles('smite_clear', coords).appliedCount).toBe(2);
    expect(hasDeck(w, X, Y + 1)).toBe(false);
    expect(at(w, X, Y + 1).structure).toBe('road');
  });

  it('leaves a building under the deck standing', () => {
    const w = flatWorld();
    put(w, X, Y, 'house');
    drag(w, 'civ_highway', { x: 30, y: Y }, { x: 39, y: Y });
    expect(hasDeck(w, X)).toBe(true);
    w.applyToolToTiles('smite_clear', [{ x: X, y: Y }]);
    expect(hasDeck(w, X)).toBe(false);
    expect(at(w, X).structure).toBe('house');
  });

  it('counts a tile listed twice once, and keeps its street', () => {
    const w = highwayWorld();
    const c = { x: X, y: Y };
    expect(w.applyToolToTiles('smite_clear', [c, c]).appliedCount).toBe(1);
    expect(at(w, X).structure).toBe('road');
  });

  it('does not count a lane over a rival street that the preview left out', () => {
    const w = highwayWorld();
    at(w, X, Y + 1).ownerCivId = w.chosenCivId + 1;
    const coords = [
      { x: X, y: Y },
      { x: X, y: Y + 1 },
    ];
    expect(w.previewToolDetails('smite_clear', coords).validTiles).toBe(1);
    expect(w.applyToolToTiles('smite_clear', coords).appliedCount).toBe(1);
    expect(at(w, X, Y + 1).structure).toBe('road');
  });

  it('still removes a ramp whole', () => {
    const w = highwayWorld([]);
    expect(w.applyToolToTiles('civ_highway_ramp', [{ x: 29, y: Y }]).appliedCount).toBeGreaterThan(0);
    expect(at(w, 29).structure).toBe('highway_ramp');
    w.applyToolToTiles('smite_clear', [{ x: 29, y: Y }]);
    expect(at(w, 29).structure).toBe('none');
    expect(at(w, 29).elevatedDeck).toBeUndefined();
  });

  it('names both kinds of deck when a drag covers a viaduct and a highway', () => {
    const w = highwayWorld();
    for (const c of row(30, 39, 60)) put(w, c.x, c.y, 'road');
    drag(w, 'civ_el_rail', { x: 30, y: 60 }, { x: 39, y: 60 });
    const coords = [
      { x: X, y: Y },
      { x: X, y: 60 },
    ];
    expect(w.previewToolDetails('smite_clear', coords).label).toBe('2 raised deck tiles only · Free');
  });
});

describe('El-Hwy across Elevated Rail', () => {
  /** A north-south viaduct on x = X crossing the highway's route. */
  function crossed(): WorldState {
    const w = flatWorld();
    expect(drag(w, 'civ_el_rail', { x: X, y: 44 }, { x: X, y: 56 }).res.appliedCount).toBeGreaterThan(0);
    return w;
  }

  it('refuses the whole drag in preview, plan and apply, charging nothing', () => {
    const w = crossed();
    w.infiniteMana = false;
    const civ = w.getChosenCiv();
    civ.era = 3;
    civ.wood = civ.stone = civ.gold = 10_000;
    const before = JSON.stringify(w.tiles);
    const plan = w.planCorridor({ tool: 'civ_highway', start: { x: 30, y: Y }, end: { x: 39, y: Y } });
    expect(plan.cost).toMatchObject({ wood: 0, stone: 0, gold: 0 });
    const preview = w.previewToolDetails('civ_highway', plan.coords);
    expect(preview).toMatchObject({ validTiles: 0, label: 'Blocked: Elevated Rail in the way' });
    for (const res of [w.applyToolToTiles('civ_highway', plan.coords), w.applyCorridorPlan(plan, { tool: 'civ_highway' })]) {
      expect(res.appliedCount).toBe(0);
      expect(res.reason).toContain(`Elevated Rail in the way at (${X}, ${Y})`);
    }
    expect([civ.wood, civ.stone, civ.gold]).toEqual([10_000, 10_000, 10_000]);
    expect(JSON.stringify(w.tiles)).toBe(before);
  });

  it('refuses when only the partner lane would hit the viaduct', () => {
    const w = flatWorld();
    drag(w, 'civ_el_rail', { x: 30, y: Y + 1 }, { x: 39, y: Y + 1 });
    const { res } = drag(w, 'civ_highway', { x: 30, y: Y }, { x: 39, y: Y });
    expect(res.appliedCount).toBe(0);
    expect(res.reason).toContain('Elevated Rail in the way');
    expect(at(w, X).elevatedDeck).toBeUndefined();
    expect(at(w, X, Y + 1).elevatedDeck?.kind).toBe('el_rail');
  });

  it('never stamps over Elevated Rail from the shared deck builder', () => {
    const w = crossed();
    expect(stampElevatedHighwayPair(w.tiles, X, Y, 2, w.chosenCivId)).toBe(0);
    expect(at(w, X).elevatedDeck?.kind).toBe('el_rail');
  });

  it('still passes over ground rail track', () => {
    const w = flatWorld();
    put(w, X, Y, 'rail_track');
    expect(drag(w, 'civ_highway', { x: 30, y: Y }, { x: 39, y: Y }).res.appliedCount).toBe(20);
    expect(at(w, X).structure).toBe('rail_track');
  });
});

describe('Cloverleaf interchange age', () => {
  it('is listed and built from Age II, like the T-interchange', () => {
    expect(getToolMinEra('civ_interchange_clover')).toBe(2);
    expect(getToolMinEra('civ_interchange_t')).toBe(2);
    for (const [era, built] of [
      [1, 0],
      [2, 1],
    ] as const) {
      const w = flatWorld();
      w.infiniteMana = false;
      const civ = w.getChosenCiv();
      civ.era = era;
      civ.wood = civ.stone = civ.gold = 10_000;
      expect(w.applyToolToTiles('civ_interchange_clover', [{ x: X, y: Y }]).appliedCount).toBe(built);
      expect(at(w, X + 3, Y + 3).structure).toBe(built ? 'highway_interchange' : 'none');
    }
  });
});

describe('build button tooltips', () => {
  it('name the age the game really unlocks each tool, road style and bridge in', () => {
    const roman = ['I', 'II', 'III'];
    let checked = 0;
    for (const [, kind, id, title] of indexHtml.matchAll(/data-(tool|road-style|bridge-kind)="(\w+)"[^>]*?title="([^"]*)"/g)) {
      const age = /\bAge ([IVX]+)\+/.exec(title)?.[1];
      if (!age) continue;
      const era =
        kind === 'road-style'
          ? ROAD_STYLE_DEFS[id as RoadStyle].minEra
          : kind === 'bridge-kind'
            ? BRIDGE_KIND_DEFS[id as BridgeKind].minEra
            : getToolMinEra(id as ToolId);
      expect(`${id}: Age ${age}+`).toBe(`${id}: Age ${roman[era - 1]}+`);
      checked++;
    }
    expect(checked).toBeGreaterThan(30);
  });
});
