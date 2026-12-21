/**
 * The Elevated Rail decree as a player drags it: the same corridor plan, preview and apply path main.ts uses.
 * Covers its toolbar spot, ramps at both ends, every kind of ground it crosses or is refused by, cost and undo,
 * and what the plain Rail Track tool does on the same ground.
 */
import { describe, expect, it } from 'vitest';
import { TOOL_DEFS } from '../sim/constants.ts';
import { WorldState, type ToolApplyOutcome } from '../sim/engine.ts';
import { ensureElRailRamps, isElRailDeck, isElRailRamp } from '../sim/elRailRamps.ts';
import { SMART_CATEGORIES, searchTools } from '../sim/smartTools.ts';
import type { Coord, StructureType, Tile, ToolId } from '../types.ts';
import { resetTile } from './helpers/render3dProbe.ts';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
const Y = 50;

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

/** A player drag, planned and committed as main.ts does it. */
function drag(w: WorldState, start: Coord, end: Coord, tool: ToolId = 'civ_el_rail', flipBend = false): ToolApplyOutcome {
  const plan = w.planCorridor({ tool, start, end, flipBend });
  return w.applyToolToTiles(tool, plan.coords);
}

const dragRow = (w: WorldState, x0: number, x1: number, tool: ToolId = 'civ_el_rail'): ToolApplyOutcome =>
  drag(w, { x: x0, y: Y }, { x: x1, y: Y }, tool);

function set(w: WorldState, x: number, y: number, patch: Partial<Tile>): void {
  Object.assign(w.tiles[y][x], patch);
  w.markAllRenderDirty();
}

const water = (w: WorldState, x: number, y: number, terrain: 'water' | 'deep_water' = 'water'): void =>
  set(w, x, y, { terrain, elevation: 0, ownerCivId: null });

/** D = level deck, <, >, ^, v = ramp (arrow points downhill) with its step, T = track, X = crossing, . = no rail. */
function glyph(t: Tile): string {
  const d = t.elevatedDeck;
  if (d?.kind === 'el_rail') {
    if (!d.isRamp) return 'D';
    const arrow = { 0: '^', 2: '>', 4: 'v', 6: '<' }[d.rampConnectDir as 0 | 2 | 4 | 6];
    return `${arrow}${d.rampStep}`;
  }
  if (t.hasRailCrossing) return 'X';
  return t.structure === 'rail_track' || t.structure === 'rail_bridge' ? 'T' : '.';
}

const row = (w: WorldState, x0: number, x1: number, y = Y): string => {
  const out: string[] = [];
  for (let x = x0; x <= x1; x++) out.push(glyph(w.tiles[y][x]));
  return out.join(' ');
};

const stable = (w: WorldState): void => expect(ensureElRailRamps(w.tiles)).toEqual([]);

describe('Elevated Rail in the toolbar', () => {
  it('sits in the always-visible Transit list right after Rail Track, and the drawer count matches', async () => {
    const fs = (await import('node:fs' as string)) as { readFileSync(p: string, e: string): string };
    const html = fs.readFileSync(`${REPO_ROOT}index.html`, 'utf8');
    const start = html.indexOf('id="flyout-transit"');
    const flyout = html.slice(start, html.indexOf('id="flyout-utilities"', start));
    const drawerAt = flyout.indexOf('<details class="smart-subpalette">');
    const drawerEnd = flyout.indexOf('</details>', drawerAt);
    const ids = (s: string): string[] => [...s.matchAll(/data-tool="([^"]+)"/g)].map((m) => m[1]);
    const upfront = ids(flyout.slice(0, drawerAt));
    const drawer = ids(flyout.slice(drawerAt, drawerEnd));
    expect(upfront.slice(0, 2)).toEqual(['civ_rail', 'civ_el_rail']);
    expect(drawer).not.toContain('civ_el_rail');
    expect(flyout).toContain('>Elevated Rail<');
    expect(Number(flyout.match(/Specialist Transit \((\d+)\)/)![1])).toBe(drawer.length);

    const cat = SMART_CATEGORIES.transit;
    expect(cat.primaryTools).toEqual(upfront);
    expect(cat.subpalettes[0].tools).toEqual(drawer);
    expect(cat.subpalettes[0].summary).toContain(`(${drawer.length})`);
  });

  it('is found by the names a player would type', () => {
    for (const q of ['elevated rail', 'el-rail', 'el rail', 'viaduct', 'overhead']) {
      expect(searchTools(q, 2).map((h) => h.tool), q).toContain('civ_el_rail');
    }
    expect(searchTools('elevated rail', 2)[0].tool).toBe('civ_el_rail');
    expect(TOOL_DEFS.civ_el_rail.description).toMatch(/Blocked by buildings/);
    expect(TOOL_DEFS.civ_rail.description).toMatch(/use Elevated Rail/);
  });
});

describe('Elevated Rail drags: ramps at both ends', () => {
  it('a line on open ground comes down at both ends', () => {
    const w = flatWorld();
    const res = dragRow(w, 30, 39);
    expect(res.appliedCount).toBe(10);
    expect(res.reason).toBeUndefined();
    expect(row(w, 29, 40)).toBe('. <0 <1 D D D D D D >1 >0 .');
    stable(w);
  });

  it('short lines: 5 tiles ramp gently, 3 and 4 steeply, 1 and 2 stay raised and say so', () => {
    const want: Record<number, string> = { 3: '<0 D >0', 4: '<0 D D >0', 5: '<0 <1 D >1 >0' };
    for (const [len, shape] of Object.entries(want)) {
      const w = flatWorld();
      expect(dragRow(w, 30, 30 + Number(len) - 1).reason).toBeUndefined();
      expect(row(w, 30, 30 + Number(len) - 1), len).toBe(shape);
      stable(w);
    }
    for (const len of [1, 2]) {
      const w = flatWorld();
      const res = dragRow(w, 30, 30 + len - 1);
      expect(res.appliedCount).toBe(len);
      expect(res.reason).toMatch(/stays raised/);
      expect(row(w, 30, 30 + len - 1)).toBe(len === 1 ? 'D' : 'D D');
      stable(w);
    }
  });

  it('extending a line moves the ramp to the new end without charging the old tiles again', () => {
    const w = flatWorld();
    dragRow(w, 30, 37);
    const res = dragRow(w, 37, 44);
    expect(res.appliedCount).toBe(7);
    expect(row(w, 30, 44)).toBe('<0 <1 D D D D D D D D D D D >1 >0');
    stable(w);
  });

  it('Rail Track laid from the foot of an open-end ramp connects, and the ramp moves onto the track', () => {
    const w = flatWorld();
    dragRow(w, 30, 39);
    expect(dragRow(w, 40, 46, 'civ_rail').appliedCount).toBe(7);
    expect(row(w, 36, 43)).toBe('D D D D >1 >0 T T');
    stable(w);
    const line = w.createTransitLine({ mode: 'el_rail', from: { x: 30, y: Y }, to: { x: 46, y: Y } })!;
    expect(line.path!.length).toBe(17);
  });

  it('a drag onto existing ground track ramps down onto it', () => {
    const w = flatWorld();
    dragRow(w, 40, 46, 'civ_rail');
    expect(dragRow(w, 30, 39).reason).toBeUndefined();
    expect(row(w, 30, 43)).toBe('<0 <1 D D D D D D D D >1 >0 T T');
    stable(w);
  });

  it('removing the end of a line ramps the new end', () => {
    const w = flatWorld();
    dragRow(w, 30, 39);
    w.applyToolToTiles('smite_clear', [{ x: 39, y: Y }, { x: 38, y: Y }]);
    expect(row(w, 33, 39)).toBe('D D D >1 >0 . .');
    stable(w);
  });

  it('L-shaped drags keep a level corner and ramp both legs, either bend', () => {
    for (const flip of [false, true]) {
      const w = flatWorld();
      expect(drag(w, { x: 30, y: Y }, { x: 37, y: Y + 6 }, 'civ_el_rail', flip).reason).toBeUndefined();
      const cx = flip ? 30 : 37;
      const cy = flip ? Y + 6 : Y;
      expect(isElRailDeck(w.tiles[cy][cx])).toBe(true);
      expect(isElRailRamp(w.tiles[Y][30])).toBe(true);
      expect(isElRailRamp(w.tiles[Y + 6][37])).toBe(true);
      stable(w);
      const line = w.createTransitLine({ mode: 'el_rail', from: { x: 30, y: Y }, to: { x: 37, y: Y + 6 } })!;
      expect(line.path!.length).toBe(14);
    }
    // A one-tile leg after the corner comes down in one steep tile
    const s = flatWorld();
    drag(s, { x: 30, y: Y }, { x: 37, y: Y + 1 }, 'civ_el_rail', false);
    // (the planner straightens a one-tile drift, so lay the leg on its own)
    drag(s, { x: 37, y: Y }, { x: 37, y: Y + 1 });
    expect(isElRailDeck(s.tiles[Y][37])).toBe(true);
    expect(glyph(s.tiles[Y + 1][37])).toBe('v0');
    stable(s);
  });
});

describe('Elevated Rail drags: what it crosses', () => {
  it('crosses streets without a level crossing, and ends over a street stay raised', () => {
    const w = flatWorld();
    for (const x of [34, 35]) set(w, x, Y, { structure: 'road', roadStyle: 'cobble' });
    set(w, 39, Y, { structure: 'road', roadStyle: 'cobble' });
    const res = dragRow(w, 30, 39);
    expect(res.appliedCount).toBe(10);
    for (const x of [34, 35, 39]) {
      expect(w.tiles[Y][x].structure).toBe('road');
      expect(w.tiles[Y][x].hasRailCrossing).toBeFalsy();
      expect(isElRailDeck(w.tiles[Y][x])).toBe(true);
    }
    expect(row(w, 30, 31)).toBe('<0 <1');
    expect(res.reason).toContain('(39, 50) stays raised');
    stable(w);
  });

  it('runs along existing ground track and over its level crossing, ramping onto the track at both ends', () => {
    const w = flatWorld();
    set(w, 36, Y, { structure: 'road', roadStyle: 'cobble' });
    dragRow(w, 26, 46, 'civ_rail');
    expect(w.tiles[Y][36].hasRailCrossing).toBe(true);
    expect(dragRow(w, 31, 41).appliedCount).toBe(11);
    expect(row(w, 28, 44)).toBe('T <0 <1 D D D D D D D D D D D >1 >0 T');
    stable(w);
  });

  it('crosses ground track at right angles and leaves that track at grade', () => {
    const w = flatWorld();
    drag(w, { x: 35, y: Y - 5 }, { x: 35, y: Y + 5 }, 'civ_rail');
    expect(dragRow(w, 30, 39).appliedCount).toBe(10);
    expect(isElRailDeck(w.tiles[Y][35])).toBe(true);
    expect(w.tiles[Y][35].structure).toBe('rail_track');
    for (let y = Y - 5; y <= Y + 5; y++) if (y !== Y) expect(glyph(w.tiles[y][35])).toBe('T');
    expect(row(w, 30, 31)).toBe('<0 <1');
    stable(w);
  });

  it('crosses a ground expressway', () => {
    const w = flatWorld();
    set(w, 35, Y, { structure: 'road', roadStyle: 'highway' });
    expect(dragRow(w, 30, 39).appliedCount).toBe(10);
    expect(w.tiles[Y][35].roadStyle).toBe('highway');
  });

  it('climbs hills: ramps follow the line over elevation changes', () => {
    const w = flatWorld();
    for (let x = 34; x <= 44; x++) set(w, x, Y, { elevation: 2, terrain: 'hill' });
    expect(dragRow(w, 30, 39).appliedCount).toBe(10);
    expect(row(w, 30, 39)).toBe('<0 <1 D D D D D D >1 >0');
    stable(w);
  });

  it('never leaves holes on a hill: the line runs unbroken over elevation 2, 3 and 4', () => {
    const w = flatWorld();
    for (let y = 52; y <= 60; y++) for (let x = 57; x <= 66; x++) set(w, x, y, { elevation: 2 });
    for (let y = 54; y <= 58; y++) for (let x = 59; x <= 64; x++) set(w, x, y, { elevation: 3 });
    for (let x = 61; x <= 62; x++) set(w, x, 56, { elevation: 4, terrain: 'mountain' });
    w.getChosenCiv().era = 3;
    expect(drag(w, { x: 54, y: 56 }, { x: 68, y: 56 }).appliedCount).toBe(15);
    expect(w.tiles[56].slice(54, 69).filter((t) => t.elevatedDeck?.kind === 'el_rail').length).toBe(15);
    stable(w);
  });

  it('crosses shallow water, canals and bridges; an end over water stays raised', () => {
    const w = flatWorld();
    for (const x of [33, 34, 35]) water(w, x, Y);
    set(w, 36, Y, { structure: 'canal' });
    water(w, 37, Y);
    set(w, 37, Y, { structure: 'bridge', roadStyle: 'cobble' });
    water(w, 38, Y);
    set(w, 38, Y, { structure: 'rail_bridge' });
    expect(dragRow(w, 30, 42).appliedCount).toBe(13);
    for (let x = 33; x <= 38; x++) expect(isElRailDeck(w.tiles[Y][x])).toBe(true);
    stable(w);
    const o = flatWorld();
    for (const x of [38, 39]) water(o, x, Y);
    const res = dragRow(o, 30, 39);
    expect(res.appliedCount).toBe(10);
    expect(res.reason).toContain('(39, 50) stays raised');
    expect(row(o, 36, 39)).toBe('D D D D');
  });

  it('runs through a rail station: the station adapts to elevated level and the viaduct stays level on both sides', () => {
    const w = flatWorld();
    set(w, 37, Y, { structure: 'train_station' });
    const res = dragRow(w, 30, 44);
    expect(res.appliedCount).toBe(14);
    expect(w.tiles[Y][37].elevatedDeck).toBeUndefined();
    expect(isElRailDeck(w.tiles[Y][36])).toBe(true);
    expect(isElRailDeck(w.tiles[Y][38])).toBe(true);
    stable(w);
  });
});

describe('Elevated Rail refusals, cost and undo', () => {
  const refused = (name: string, prepare: (w: WorldState) => void, reason: RegExp): void => {
    it(`refuses ${name}: nothing built or charged, and the preview says why`, () => {
      const w = flatWorld();
      w.infiniteMana = false;
      const civ = w.getChosenCiv();
      civ.era = 2;
      civ.wood = civ.stone = civ.gold = 1000;
      prepare(w);
      const before = JSON.stringify(w.tiles[Y].slice(28, 42));
      const coords = w.planCorridor({ tool: 'civ_el_rail', start: { x: 30, y: Y }, end: { x: 39, y: Y } }).coords;
      const preview = w.previewToolDetails('civ_el_rail', coords);
      expect(preview.validTiles).toBe(0);
      expect(preview.label).toMatch(reason);
      const res = w.applyToolToTiles('civ_el_rail', coords);
      expect(res.appliedCount).toBe(0);
      expect(res.reason).toMatch(reason);
      expect(res.reason).toContain('(35, 50)');
      expect([civ.wood, civ.stone, civ.gold]).toEqual([1000, 1000, 1000]);
      expect(JSON.stringify(w.tiles[Y].slice(28, 42))).toBe(before);
      expect(w.canUndo()).toBe(false);
    });
  };
  const overBuildings: ReadonlyArray<readonly [string, StructureType]> = [
    ['house', 'house'],
    ['park', 'park'],
    ['city wall', 'wall'],
  ];
  for (const [label, st] of overBuildings) {
    it(`builds directly over an existing own ${label} without requiring demolish (and undo restores it)`, () => {
      const w = flatWorld();
      set(w, 35, Y, { structure: st });
      const res = dragRow(w, 30, 39);
      expect(res.appliedCount).toBe(10);
      expect(w.tiles[Y][35].structure).toBe('none');
      expect(w.tiles[Y][35].elevatedDeck?.kind).toBe('el_rail');
      expect(w.undo().restored).toBe(true);
      expect(w.tiles[Y][35].structure).toBe(st);
      expect(w.tiles[Y][35].elevatedDeck).toBeUndefined();
    });
  }
  refused('a town hall', (w) => set(w, 35, Y, { structure: 'town_hall' }), /protected landmark/);
  refused('a historic building', (w) => set(w, 35, Y, { structure: 'house', historic: true }), /historic landmark/);
  refused('deep water', (w) => water(w, 35, Y, 'deep_water'), /deep water/);
  refused('an elevated highway', (w) => set(w, 35, Y, { elevatedDeck: { kind: 'highway', roadDir: 4 } }), /elevated highway/);
  refused('a highway ramp', (w) => set(w, 35, Y, { structure: 'highway_ramp' }), /highway ramp/);
  refused('an expressway overpass', (w) => set(w, 35, Y, { structure: 'road', roadStyle: 'highway', hasOverpass: true }), /overpass/);
  refused("another realm's land", (w) => set(w, 35, Y, { ownerCivId: 2 }), /another realm/);

  it('an elevated highway is left intact by a refused crossing', () => {
    const w = flatWorld();
    set(w, 35, Y, { elevatedDeck: { kind: 'highway', roadDir: 4 } });
    dragRow(w, 30, 39);
    expect(w.tiles[Y][35].elevatedDeck?.kind).toBe('highway');
  });

  it('Age I is refused by name, in the preview and on release', () => {
    const w = flatWorld();
    w.infiniteMana = false;
    w.getChosenCiv().era = 1;
    const coords = [{ x: 30, y: Y }, { x: 31, y: Y }];
    expect(w.previewToolDetails('civ_el_rail', coords).label).toBe('Requires Age II: Kingdoms');
    const res = w.applyToolToTiles('civ_el_rail', coords);
    expect(res.appliedCount).toBe(0);
    expect(res.reason).toBe('Elevated Rail requires Age II: Kingdoms or later.');
  });

  it('charges per new tile, all or nothing, and the preview matches', () => {
    const w = flatWorld();
    w.infiniteMana = false;
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.wood = 30;
    civ.stone = 59; // one short of 10 tiles
    civ.gold = 40;
    const coords = w.planCorridor({ tool: 'civ_el_rail', start: { x: 30, y: Y }, end: { x: 39, y: Y } }).coords;
    expect(w.previewToolDetails('civ_el_rail', coords)).toMatchObject({ woodCost: 30, stoneCost: 60, goldCost: 40, validTiles: 0 });
    const res = w.applyToolToTiles('civ_el_rail', coords);
    expect(res.appliedCount).toBe(0);
    expect(res.reason).toContain('needs 30🪵 60🪨 40🪙 for 10 tiles');
    expect(w.tiles[Y].some((t) => t.elevatedDeck)).toBe(false);
    civ.stone = 60;
    expect(w.applyToolToTiles('civ_el_rail', coords).appliedCount).toBe(10);
    expect([civ.wood, civ.stone, civ.gold]).toEqual([0, 0, 0]);
    expect(w.applyToolToTiles('civ_el_rail', coords).reason).toBe('Elevated Rail is already built here.');
  });

  it('undo takes the line, its ramps and its cost back; redo restores them', () => {
    const w = flatWorld();
    dragRow(w, 40, 46, 'civ_rail');
    w.infiniteMana = false;
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.wood = civ.stone = civ.gold = 1000;
    set(w, 33, Y, { zone: 'residential', terrain: 'forest' });
    dragRow(w, 30, 39);
    const built = row(w, 30, 46);
    expect(built).toBe('<0 <1 D D D D D D D D >1 >0 T T T T T');
    expect(civ.stone).toBe(940);
    expect(w.undo().restored).toBe(true);
    expect(row(w, 30, 46)).toBe('. . . . . . . . . . T T T T T T T');
    expect(w.tiles[Y].slice(30, 47).some((t) => t.elevatedDeck)).toBe(false);
    expect(w.tiles[Y][33]).toMatchObject({ zone: 'residential', terrain: 'forest' });
    expect([civ.wood, civ.stone, civ.gold]).toEqual([1000, 1000, 1000]);
    expect(w.redo().restored).toBe(true);
    expect(row(w, 30, 46)).toBe(built);
    stable(w);
  });

  it('clears zoning under the viaduct so nothing grows through it', () => {
    const w = flatWorld();
    set(w, 34, Y, { zone: 'residential' });
    dragRow(w, 30, 39);
    expect(w.tiles[Y][34].zone).toBe('none');
    w.applyToolToTiles('zone_res', [{ x: 34, y: Y }]);
    expect(w.tiles[Y][34].zone).toBe('none');
    w.roadAutoZone = 'residential';
    drag(w, { x: 30, y: Y + 1 }, { x: 39, y: Y + 1 }, 'civ_road');
    w.applyToolToTiles('civ_road', [{ x: 34, y: Y + 2 }]);
    expect(w.tiles[Y + 2][36].zone).toBe('residential');
    expect(w.tiles[Y].slice(30, 40).every((t) => t.zone === 'none')).toBe(true);
  });

  it('survives save and load unchanged', () => {
    const w = flatWorld();
    drag(w, { x: 30, y: Y }, { x: 37, y: Y + 6 });
    const loaded = WorldState.deserialize(w.serialize());
    for (let y = Y; y <= Y + 6; y++) expect(row(loaded, 30, 37, y)).toBe(row(w, 30, 37, y));
    stable(loaded);
  });
});

describe('Rail Track stays on the ground', () => {
  it('makes a level crossing over a street, a bridge over water and passes under a viaduct, never a deck', () => {
    const w = flatWorld();
    set(w, 33, Y, { structure: 'road', roadStyle: 'cobble' });
    water(w, 36, Y);
    water(w, 37, Y);
    dragRow(w, 30, 42, 'civ_rail');
    expect(w.tiles[Y][33]).toMatchObject({ structure: 'road', hasRailCrossing: true });
    expect(w.tiles[Y][36].structure).toBe('rail_bridge');
    expect(w.tiles[Y].some((t) => t.elevatedDeck)).toBe(false);

    const v = flatWorld();
    dragRow(v, 30, 39);
    drag(v, { x: 35, y: Y - 4 }, { x: 35, y: Y + 4 }, 'civ_rail');
    expect(v.tiles[Y][35].structure).toBe('rail_track');
    expect(isElRailDeck(v.tiles[Y][35])).toBe(true);
    expect(glyph(v.tiles[Y - 1][35])).toBe('T');
    stable(v);
  });

  it('cannot cross a canal (Elevated Rail can)', () => {
    const w = flatWorld();
    set(w, 35, Y, { structure: 'canal' });
    dragRow(w, 30, 39, 'civ_rail');
    expect(w.tiles[Y][35].structure).toBe('canal');
    expect(dragRow(w, 30, 39).appliedCount).toBe(10);
    expect(isElRailDeck(w.tiles[Y][35])).toBe(true);
  });
});
