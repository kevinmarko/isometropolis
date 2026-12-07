/**
 * What fits under a standing Elevated Rail viaduct, and what Demolish takes first on a viaduct tile that stands over
 * a ground structure.
 */
import { describe, expect, it } from 'vitest';
import { stepCivilizationsTick } from '../sim/civAi.ts';
import { TOOL_DEFS } from '../sim/constants.ts';
import { PASSES_OVER, VIADUCT_BLOCK_REASON } from '../sim/elRailPlacement.ts';
import { isElRailRamp, isPlayerElRail } from '../sim/elRailRamps.ts';
import { WorldState, type ToolApplyOutcome } from '../sim/engine.ts';
import { recommendSmartToolForTile } from '../sim/smartTools.ts';
import type { Coord, StructureType, Tile, ToolId } from '../types.ts';
import { resetTile } from './helpers/render3dProbe.ts';

const Y = 50;
/** A level deck tile in the middle of the line `viaductWorld` lays from x=30 to x=39. */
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

function apply(w: WorldState, tool: ToolId, ...coords: Coord[]): ToolApplyOutcome {
  return w.applyToolToTiles(tool, coords);
}

function drag(w: WorldState, x0: number, x1: number, tool: ToolId = 'civ_el_rail', y = Y): ToolApplyOutcome {
  const plan = w.planCorridor({ tool, start: { x: x0, y }, end: { x: x1, y } });
  return w.applyToolToTiles(tool, plan.coords);
}

/** An east-west viaduct on x 30..39 (ramps at both ends), over whatever `under` puts on the ground first. */
function viaductWorld(under?: (w: WorldState) => void): WorldState {
  const w = flatWorld();
  under?.(w);
  expect(drag(w, 30, 39).appliedCount).toBeGreaterThan(0);
  return w;
}

const at = (w: WorldState, x: number, y = Y): Tile => w.tiles[y][x];
const hasDeck = (w: WorldState, x: number, y = Y): boolean => at(w, x, y).elevatedDeck?.kind === 'el_rail';

function set(w: WorldState, x: number, y: number, patch: Partial<Tile>): void {
  Object.assign(w.tiles[y][x], patch);
  w.markAllRenderDirty();
}

const road = (w: WorldState, x: number, y = Y): void => set(w, x, y, { structure: 'road', roadStyle: 'cobble', level: 1 });

function expectRefused(w: WorldState, tool: ToolId, coords: Coord[], label = tool as string): void {
  const before = JSON.stringify(coords.map((c) => w.tiles[c.y][c.x]));
  const preview = w.previewToolDetails(tool, coords);
  expect(preview.label, label).toBe(VIADUCT_BLOCK_REASON);
  expect(preview.validTiles, label).toBe(0);
  const res = w.applyToolToTiles(tool, coords);
  expect(res.appliedCount, label).toBe(0);
  expect(res.reason, label).toContain(VIADUCT_BLOCK_REASON);
  expect(JSON.stringify(coords.map((c) => w.tiles[c.y][c.x])), label).toBe(before);
}

describe('building under an Elevated Rail viaduct', () => {
  it('refuses houses, civic buildings, metro, toll booths and walls with the same reason in preview and apply', () => {
    const tools: ToolId[] = [
      'civ_house',
      'civ_townhouse',
      'civ_apartment',
      'civ_farm',
      'civ_workshop',
      'civ_park',
      'civ_fire',
      'civ_school',
      'civ_metro',
      'civ_transit',
      'civ_toll_booth',
      'civ_wall',
      'civ_highway_ramp',
      'civ_outpost',
    ];
    const w = viaductWorld();
    for (const tool of tools) expectRefused(w, tool, [{ x: X, y: Y }]);
    // The ramps at the ends are the viaduct too
    expect(isElRailRamp(at(w, 30))).toBe(true);
    expectRefused(w, 'civ_house', [{ x: 30, y: Y }]);
  });

  it('allows inline elevated rail hubs directly on a viaduct and replaces the deck tile cleanly', () => {
    const inlineTools: Array<[ToolId, StructureType]> = [
      ['civ_train_station', 'train_station'],
      ['civ_transit_portal', 'transit_portal'],
    ];
    for (const [tool, st] of inlineTools) {
      const w = viaductWorld();
      const res = apply(w, tool, { x: X, y: Y });
      expect(res.appliedCount, tool).toBeGreaterThan(0);
      expect(at(w, X).structure, tool).toBe(st);
      // The station becomes the elevated hub itself — it never sits under a standing viaduct deck
      expect(hasDeck(w, X), tool).toBe(false);
      // Adjacent viaduct spans stay intact so the hub joins them at elevated deck height
      expect(hasDeck(w, X - 1), tool).toBe(true);
      expect(hasDeck(w, X + 1), tool).toBe(true);
    }
  });

  it('refuses a toll booth, a wall gate and a station over a street the viaduct crosses', () => {
    const w = viaductWorld((s) => road(s, X));
    for (const tool of ['civ_toll_booth', 'civ_wall', 'civ_train_station', 'civ_house'] as ToolId[]) {
      expectRefused(w, tool, [{ x: X, y: Y }]);
    }
  });

  it('refuses multi-tile footprints that reach under the viaduct, and allows them beside it', () => {
    const cases: Array<[ToolId, number, number]> = [
      ['civ_stadium', 2, 2],
      ['civ_museum', 2, 2],
      ['civ_house', 2, 2],
      ['civ_interchange_t', 3, 3],
    ];
    for (const [tool, mw, mh] of cases) {
      const w = viaductWorld();
      // Only the footprint's bottom row is under the deck
      const footprint = (oy: number): Coord[] => {
        const out: Coord[] = [];
        for (let dy = 0; dy < mh; dy++) for (let dx = 0; dx < mw; dx++) out.push({ x: 33 + dx, y: oy + dy });
        return out;
      };
      expectRefused(w, tool, footprint(Y - mh + 1));
      const beside = footprint(Y + 1);
      expect(w.previewToolDetails(tool, beside).validTiles, tool).toBeGreaterThan(0);
      expect(w.applyToolToTiles(tool, beside).appliedCount, tool).toBeGreaterThan(0);
    }
  });

  it('no build tool at all leaves a building under the deck', () => {
    // The El-Highway drag and inline elevated rail stops are left out of deck-preservation checks:
    // they intentionally replace the viaduct deck tile rather than sitting underneath it.
    const inlineStopTools = new Set<ToolId>([
      'civ_train_station',
      'civ_grand_central',
      'civ_freight_depot',
      'civ_transit_portal',
    ]);
    const decrees = (Object.keys(TOOL_DEFS) as ToolId[]).filter(
      (id) => TOOL_DEFS[id].category === 'decree' && id !== 'civ_highway' && !inlineStopTools.has(id)
    );
    expect(decrees.length).toBeGreaterThan(60);
    for (const underneath of ['none', 'road'] as const) {
      const w = viaductWorld(underneath === 'road' ? (s) => { for (let x = 30; x <= 39; x++) road(s, x); } : undefined);
      for (const tool of decrees) {
        // A single click as the game expands it, plus the click one row up when its footprint reaches under the deck
        for (const start of [{ x: X, y: Y }, { x: X, y: Y - 1 }]) {
          const coords = w.computeDragTiles(tool, start, start);
          if (!coords.some((c) => c.y === Y)) continue;
          apply(w, tool, ...coords);
          for (let x = 30; x <= 39; x++) {
            expect(PASSES_OVER.has(at(w, x).structure), `${tool} on ${underneath}: ${at(w, x).structure}`).toBe(true);
            expect(hasDeck(w, x), `${tool} on ${underneath} keeps the viaduct`).toBe(true);
          }
        }
      }
    }
  });

  it('still takes streets, plazas, roundabouts, canals and water pipes, keeping the viaduct', () => {
    const cases: Array<[ToolId, StructureType, ((w: WorldState) => void)?]> = [
      ['civ_road', 'road'],
      ['civ_rail', 'rail_track'],
      ['civ_plaza', 'pedestrian_street'],
      ['civ_plaza', 'pedestrian_street', (w) => road(w, X)],
      ['civ_roundabout', 'roundabout', (w) => road(w, X)],
      ['civ_canal', 'canal'],
      ['civ_canal', 'canal', (w) => road(w, X)],
      ['civ_aqueduct', 'aqueduct'],
      ['civ_quay', 'quay', (w) => set(w, X, Y + 1, { elevation: 0, terrain: 'water' })],
      [
        'civ_quay',
        'quay',
        (w) => {
          road(w, X);
          set(w, X, Y + 1, { elevation: 0, terrain: 'water' });
        },
      ],
    ];
    for (const [tool, st, under] of cases) {
      const w = viaductWorld(under);
      const coords = [{ x: X, y: Y }];
      expect(w.previewToolDetails(tool, coords).validTiles, tool).toBe(1);
      expect(apply(w, tool, ...coords).appliedCount, tool).toBe(1);
      expect(at(w, X).structure, tool).toBe(st);
      expect(hasDeck(w, X), `${tool} keeps the viaduct`).toBe(true);
    }
  });

  it('keeps the viaduct over a bridge laid beneath it and over a widened mountain road', () => {
    const w = viaductWorld((s) => set(s, X, Y, { elevation: 0, terrain: 'water' }));
    expect(apply(w, 'civ_road', { x: X, y: Y }).appliedCount).toBe(1);
    expect(at(w, X).structure).toBe('bridge');
    expect(hasDeck(w, X)).toBe(true);
    expect(apply(w, 'civ_rail', { x: X, y: Y }).appliedCount).toBe(1);
    expect(hasDeck(w, X)).toBe(true);

    const m = viaductWorld((s) => set(s, X, Y, { elevation: 3, terrain: 'mountain', structure: 'road', roadStyle: 'dirt', level: 1 }));
    // another road type leaves the road as built; the same type again widens it
    m.setRoadStyle('cobble');
    expect(drag(m, X, X, 'civ_road').appliedCount).toBe(0);
    expect(at(m, X).roadStyle).toBe('dirt');
    m.setRoadStyle('dirt');
    expect(drag(m, X, X, 'civ_road').appliedCount).toBe(1);
    expect(at(m, X)).toMatchObject({ roadStyle: 'dirt', level: 2 });
    expect(hasDeck(m, X)).toBe(true);
  });

  it('opens a subway station on a street under the viaduct', () => {
    const w = viaductWorld((s) => road(s, X));
    expect(w.previewToolDetails('civ_metro', [{ x: X, y: Y }]).validTiles).toBe(1);
    expect(apply(w, 'civ_metro', { x: X, y: Y }).appliedCount).toBe(1);
    expect(at(w, X)).toMatchObject({ structure: 'road', hasSubwayStation: true });
    expect(hasDeck(w, X)).toBe(true);
  });

  it('treats a ramp the game laid over ground track as track, not viaduct', () => {
    const w = flatWorld();
    drag(w, 40, 46, 'civ_rail');
    drag(w, 30, 39);
    expect(isElRailRamp(at(w, 40))).toBe(true);
    expect(isPlayerElRail(at(w, 40), w.tiles)).toBe(false);
    const preview = w.previewToolDetails('civ_house', [{ x: 40, y: Y }]);
    expect(preview.label).not.toBe(VIADUCT_BLOCK_REASON);
    expect(preview.validTiles).toBe(1);
    expect(apply(w, 'civ_house', { x: 40, y: Y }).appliedCount).toBe(1);
  });

  it('refuses zoning under the deck, and Spark Citizens founds no Town Hall there', () => {
    const w = viaductWorld();
    expectRefused(w, 'zone_res', [{ x: X, y: Y }]);
    expect(apply(w, 'spark_settlers', { x: X, y: Y }).reason).toMatch(/No Town Hall fits under an Elevated Rail viaduct/);
    expect(at(w, X).structure).toBe('none');
  });

  it('Smart Fix suggests no building or zone for a bare viaduct tile', () => {
    const w = viaductWorld();
    const t = at(w, X);
    t.roadWithin4 = true;
    t.pollution = 90;
    expect(recommendSmartToolForTile(t, 2).tool).toBe('civ_road');
  });

  it('zone growth and parcel merging leave zoned lots under a viaduct empty', () => {
    const grow = (withViaduct: boolean): { under: StructureType[] } => {
      const world = new WorldState('living_pantheon', 2026);
      const civ = world.getChosenCiv();
      const cap = civ.capital!;
      const lots = world.tiles
        .flat()
        .filter(
          (t) =>
            t.ownerCivId === civ.id &&
            t.structure === 'none' &&
            t.elevation >= 1 &&
            t.elevation <= 2 &&
            t.terrain !== 'lava' &&
            Math.hypot(t.x - cap.x, t.y - cap.y) <= 7
        );
      expect(lots.length).toBeGreaterThan(10);
      for (const t of lots) {
        t.zone = 'residential';
        t.zoneDensity = 3;
        // Zoned lots under a deck, as a save made before the rule can hold
        if (withViaduct && (t.x + t.y) % 2 === 0) t.elevatedDeck = { kind: 'el_rail', roadDir: 2 };
      }
      for (let i = 0; i < 16; i++) {
        civ.food = civ.wood = civ.stone = civ.gold = 5000;
        stepCivilizationsTick(world);
      }
      return { under: lots.filter((t) => (t.x + t.y) % 2 === 0).map((t) => t.structure) };
    };
    expect(grow(false).under.some((st) => st !== 'none'), 'control: those lots do grow without a viaduct').toBe(true);
    expect(grow(true).under.filter((st) => !PASSES_OVER.has(st))).toEqual([]);
  });
});

describe('Demolish on a viaduct tile', () => {
  const demolish = (w: WorldState, x = X): ToolApplyOutcome => apply(w, 'smite_clear', { x, y: Y });

  it('takes the viaduct first and leaves the street and its pipe, then clears what is underneath', () => {
    const w = viaductWorld((s) => road(s, X));
    at(w, X).waterPipe = true;
    const preview = w.previewToolDetails('smite_clear', [{ x: X, y: Y }]);
    expect(preview).toMatchObject({ validTiles: 1, label: 'Viaduct only · Free' });

    expect(demolish(w).appliedCount).toBe(1);
    expect(at(w, X).elevatedDeck).toBeUndefined();
    expect(at(w, X)).toMatchObject({ structure: 'road', roadStyle: 'cobble', waterPipe: true });
    expect(w.previewToolDetails('smite_clear', [{ x: X, y: Y }]).label).toBe('1 tiles · Free');

    // From here the ordinary rules apply: the buried pipe is its own click, then the street
    demolish(w);
    expect(at(w, X)).toMatchObject({ structure: 'road', waterPipe: false });
    demolish(w);
    expect(at(w, X).structure).toBe('none');
  });

  it('works the same over canals, crossing track, bridges and a street with a subway station', () => {
    const cases: Array<[StructureType, Partial<Tile>]> = [
      ['canal', {}],
      ['rail_track', {}],
      ['bridge', { elevation: 0, terrain: 'water', roadStyle: 'cobble', bridgeKind: 'stone_arch', waterPipe: true }],
      ['road', { roadStyle: 'cobble', hasSubwayStation: true, subwayTunnel: true }],
    ];
    for (const [structure, patch] of cases) {
      const w = viaductWorld((s) => {
        set(s, X, Y, { structure, ...patch });
        // Crossing track runs north-south, under the east-west deck
        if (structure === 'rail_track') for (const y of [Y - 1, Y + 1]) set(s, X, y, { structure });
      });
      expect(hasDeck(w, X), structure).toBe(true);
      expect(demolish(w).appliedCount, structure).toBe(1);
      expect(at(w, X).elevatedDeck, structure).toBeUndefined();
      expect(at(w, X), structure).toMatchObject({ structure, ...patch });
      demolish(w);
      expect(at(w, X).structure, structure).toBe('none');
    }
  });

  it('takes only the viaduct from each tile of a drag', () => {
    const w = viaductWorld((s) => {
      for (const x of [33, 34, 35]) road(s, x);
    });
    const coords = [33, 34, 35].map((x) => ({ x, y: Y }));
    expect(w.previewToolDetails('smite_clear', coords).label).toBe('3 viaduct tiles only · Free');
    expect(w.applyToolToTiles('smite_clear', coords).appliedCount).toBe(3);
    for (const c of coords) {
      expect(at(w, c.x).structure).toBe('road');
      expect(at(w, c.x).elevatedDeck).toBeUndefined();
    }
  });

  it('can lift the viaduct off the last Town Hall without removing the hall', () => {
    const w = viaductWorld();
    set(w, X, Y, { structure: 'town_hall', ownerCivId: w.chosenCivId });
    expect(demolish(w).appliedCount).toBe(1);
    expect(at(w, X).structure).toBe('town_hall');
    expect(at(w, X).elevatedDeck).toBeUndefined();
    expect(demolish(w).appliedCount).toBe(0);
  });

  it('removes a bare viaduct tile in one click', () => {
    const w = viaductWorld();
    expect(demolish(w).appliedCount).toBe(1);
    expect(at(w, X).elevatedDeck).toBeUndefined();
    expect(at(w, X).structure).toBe('none');
  });

  it('says so when the shortened line ramps down onto the track that stayed, and the next click takes the track', () => {
    const w = flatWorld();
    drag(w, 30, 46, 'civ_rail');
    drag(w, 33, 39);
    expect(isPlayerElRail(at(w, 39), w.tiles)).toBe(true);
    const first = demolish(w, 39);
    expect(first.appliedCount).toBe(1);
    expect(at(w, 39).structure).toBe('rail_track');
    expect(isPlayerElRail(at(w, 39), w.tiles)).toBe(false);
    expect(isElRailRamp(at(w, 39))).toBe(true);
    expect(first.reason).toMatch(/ramps down onto the track/);
    const second = demolish(w, 39);
    expect(second.reason).toBeUndefined();
    expect(at(w, 39).structure).toBe('none');
    expect(at(w, 39).elevatedDeck).toBeUndefined();
  });

  it('a game-laid ramp over ground track is the track: one click removes both', () => {
    const w = flatWorld();
    drag(w, 40, 46, 'civ_rail');
    drag(w, 30, 39);
    expect(isElRailRamp(at(w, 40))).toBe(true);
    expect(demolish(w, 40).appliedCount).toBe(1);
    expect(at(w, 40).structure).toBe('none');
    expect(at(w, 40).elevatedDeck).toBeUndefined();
  });
});
