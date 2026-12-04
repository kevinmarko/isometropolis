/**
 * Curved-viaduct train paths, live rotate label / first-R from Auto, R after clicking a control, axis-aware elevated
 * station mode (parallel viaduct negative case), neighbour-elevated chunk signature, and subway diagonal routing.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { findShortestGridPath } from '../sim/citySystems.ts';
import { resolveStationElevationMode } from '../sim/stationAlignment.ts';
import { expandCurveTilePoints } from '../render3d/dynamic/paths.ts';
import { splineTileKey, SPLINE_TILE_FIELDS } from '../render3d/dynamic/transit.ts';
import { computeChunkSignature } from '../render3d/renderer3d.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { resolveAutoPreviewRotation } from '../render/sprites.ts';
import { canRotateTool, HudView } from '../ui/hud.ts';
import { isRotateKeyBlockedTarget } from '../ui/keyboardFocus.ts';
import { getElRailCurveGeom, MAP_SIZE } from '../types.ts';

function flatWorld(): WorldState {
  const w = new WorldState('archipelago_realms', 99);
  w.infiniteMana = true;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.autoBuild = false;
  for (let y = 16; y < 100; y++) {
    for (let x = 16; x < 100; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.subwayTunnel = false;
      t.subwayCurveGeom = undefined;
      t.subwayDiagEdges = undefined;
      t.buildingRot = undefined;
    }
  }
  return w;
}

describe('3D trains follow curved el_rail viaducts', () => {
  it('expandCurveTilePoints deviates from the straight chord through a curved el_rail tile, and not when under the deck', () => {
    const w = flatWorld();
    const plan = w.planCorridor({
      tool: 'civ_el_rail',
      mode: 'curve',
      start: { x: 28, y: 38 },
      control: { x: 34, y: 32 },
      end: { x: 40, y: 38 },
      snap: false,
    });
    expect(plan.valid).toBe(true);
    expect(w.applyCorridorPlan(plan, { tool: 'civ_el_rail' }).appliedCount).toBeGreaterThan(0);
    expect(plan.coords.some((c) => Boolean(getElRailCurveGeom(w.tiles[c.y][c.x])))).toBe(true);

    const maxDev = (pts: Array<[number, number]>, coords: Array<{ x: number; y: number }>): number => {
      let worst = 0;
      for (const [px, pz] of pts) {
        let best = Infinity;
        for (let i = 0; i + 1 < coords.length; i++) {
          const ax = coords[i].x + 0.5;
          const az = coords[i].y + 0.5;
          const bx = coords[i + 1].x + 0.5;
          const bz = coords[i + 1].y + 0.5;
          const dx = bx - ax;
          const dz = bz - az;
          const u = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
          best = Math.min(best, Math.hypot(px - (ax + dx * u), pz - (az + dz * u)));
        }
        worst = Math.max(worst, best);
      }
      return worst;
    };

    const elevated: Array<[number, number]> = [];
    expandCurveTilePoints(w.tiles, plan.coords, elevated, 4, true);
    // Vertices sit away from the tile-centre polyline (a curved arc, not a straight cut between centres)
    expect(elevated.length).toBeGreaterThan(plan.coords.length);
    expect(maxDev(elevated, plan.coords)).toBeGreaterThan(0.04);

    // A ground-level train passing UNDER the deck ignores the viaduct curve
    const under = new Set(plan.coords.map((c) => c.y * MAP_SIZE + c.x));
    const ground: Array<[number, number]> = [];
    expandCurveTilePoints(w.tiles, plan.coords, ground, 4, true, under);
    expect(ground.length).toBe(plan.coords.length);
    expect(maxDev(ground, plan.coords)).toBeLessThan(1e-6);

    // Non-rail traffic never reads the viaduct geometry
    const road: Array<[number, number]> = [];
    expandCurveTilePoints(w.tiles, plan.coords, road, 4, false);
    expect(road.length).toBe(plan.coords.length);
  });

  it('spline cache key changes when a curve is laid on a viaduct tile', () => {
    expect(SPLINE_TILE_FIELDS).toContain('elevatedDeck');
    const w = flatWorld();
    w.applyToolToTiles('civ_el_rail', [
      { x: 30, y: 40 },
      { x: 31, y: 40 },
      { x: 32, y: 40 },
    ]);
    const t = w.tiles[40][31];
    expect(t.elevatedDeck?.kind).toBe('el_rail');
    const before = splineTileKey(t);
    t.elevatedDeck = {
      ...t.elevatedDeck!,
      curveGeom: { inPt: [0, 0.5], ctrlPt: [0.5, 0.2], outPt: [1, 0.5] } as never,
    };
    const withCurve = splineTileKey(t);
    expect(withCurve).not.toBe(before);
    t.elevatedDeck = { ...t.elevatedDeck!, diagEdges: 3 };
    expect(splineTileKey(t)).not.toBe(withCurve);
  });
});

describe('resolveStationElevationMode is axis-aware', () => {
  const placeStation = (w: WorldState): void => {
    w.resetActiveDecreeRotation();
    expect(w.applyToolToTiles('civ_train_station', [{ x: 37, y: 40 }]).appliedCount).toBe(1);
  };

  it('ground without viaduct, elevated with in-line el_rail, dual with el_rail plus ground rail', () => {
    const g = flatWorld();
    placeStation(g);
    expect(resolveStationElevationMode(g.tiles, 37, 40, 1, 1)).toBe('ground');

    const e = flatWorld();
    e.applyToolToTiles(
      'civ_el_rail',
      Array.from({ length: 7 }, (_, i) => ({ x: 30 + i, y: 40 }))
    );
    placeStation(e);
    expect(resolveStationElevationMode(e.tiles, 37, 40, 1, 1)).toBe('elevated');

    const d = flatWorld();
    d.applyToolToTiles(
      'civ_el_rail',
      Array.from({ length: 7 }, (_, i) => ({ x: 30 + i, y: 40 }))
    );
    d.applyToolToTiles(
      'civ_rail',
      Array.from({ length: 7 }, (_, i) => ({ x: 38 + i, y: 40 }))
    );
    placeStation(d);
    expect(resolveStationElevationMode(d.tiles, 37, 40, 1, 1)).toBe('dual');
  });

  it('a parallel viaduct beside the station flank does not flip it to elevated', () => {
    const w = flatWorld();
    // Ground rail on both in-line ends keeps the station E-W
    w.applyToolToTiles(
      'civ_rail',
      Array.from({ length: 15 }, (_, i) => ({ x: 30 + i, y: 40 })).filter((c) => c.x !== 37)
    );
    // A viaduct running parallel along the north flank (y = 39), never in line with the station axis
    w.applyToolToTiles(
      'civ_el_rail',
      Array.from({ length: 9 }, (_, i) => ({ x: 33 + i, y: 38 }))
    );
    const flank = w.tiles[39][37];
    flank.elevatedDeck = { kind: 'el_rail' };
    placeStationAt37(w);
    expect(w.tiles[39][37].elevatedDeck?.kind).toBe('el_rail');
    expect(resolveStationElevationMode(w.tiles, 37, 40, 1, 1)).toBe('ground');
  });
});

function placeStationAt37(w: WorldState): void {
  w.resetActiveDecreeRotation();
  expect(w.applyToolToTiles('civ_train_station', [{ x: 37, y: 40 }]).appliedCount).toBe(1);
}

describe('chunk signature folds neighbour-elevated state of straddling lots', () => {
  it('changes when an el_rail is laid beside the far end of a lot whose origin is in the next chunk', () => {
    const w = flatWorld();
    const cx = 5; // chunk x range [80, 96)
    const x0 = cx * CHUNK;
    const y = 40;
    // 2x1 freight depot with its origin in chunk 4 and its tail in chunk 5
    w.applyToolToTiles('civ_freight_depot', [{ x: x0 - 1, y }]);
    const origin = w.tiles[y][x0 - 1];
    expect(origin.structure).toBe('freight_depot');
    const tail = w.tiles[y][x0];
    expect(tail.multiTileOrigin?.x).toBe(x0 - 1);
    const cy = Math.floor(y / CHUNK);
    const before = computeChunkSignature(w.tiles, cx, cy);
    // Tile x0-2 sits outside chunk 5's [x0-1, x1+1) window and outside its 3-tile elevation ring's deck reads
    w.tiles[y][x0 - 2].elevatedDeck = { kind: 'el_rail' };
    const after = computeChunkSignature(w.tiles, cx, cy);
    expect(after).not.toBe(before);
  });
});

describe('rotation: live Auto label and first R from Auto', () => {
  it('HUD label shows the resolved auto angle, then the manual angle', () => {
    const btn = { hidden: true, dataset: {} as Record<string, string>, textContent: '', title: '' };
    const g = globalThis as unknown as { document?: unknown };
    const prev = g.document;
    g.document = { getElementById: () => null };
    try {
      const fake = { rotateBuildingBtn: btn } as unknown as HudView;
      HudView.prototype.syncToolRotation.call(fake, 1, 'civ_train_station', true);
      expect(btn.hidden).toBe(false);
      expect(btn.textContent).toBe('↻ Auto · 90° (R)');
      HudView.prototype.syncToolRotation.call(fake, 3, 'civ_train_station', false);
      expect(btn.textContent).toBe('↻ 270° (R)');
      HudView.prototype.syncToolRotation.call(fake, 0, 'inspect', true);
      expect(btn.hidden).toBe(true);
    } finally {
      g.document = prev;
    }
  });

  it('resolveAutoPreviewRotation resolves for non-station tools and uses the real footprint', () => {
    const w = flatWorld();
    // A road along the north edge of a house lot: the auto angle faces it
    w.applyToolToTiles(
      'civ_road',
      Array.from({ length: 6 }, (_, i) => ({ x: 50 + i, y: 49 }))
    );
    const house = resolveAutoPreviewRotation(w, 'civ_house', [{ x: 52, y: 50 }]);
    expect(house).not.toBeNull();
    expect(house!.st).toBe('house');
    expect(canRotateTool('civ_house')).toBe(true);

    // Single-click freight depot expands to its 2x1 / 1x2 footprint
    const depot = resolveAutoPreviewRotation(w, 'civ_freight_depot', [{ x: 60, y: 60 }]);
    expect(depot).not.toBeNull();
    expect(depot!.w * depot!.h).toBe(2);

    // A dragged selection resolves against its own bounding rect
    const drag = resolveAutoPreviewRotation(w, 'civ_house', [
      { x: 70, y: 70 },
      { x: 71, y: 70 },
      { x: 70, y: 71 },
      { x: 71, y: 71 },
    ]);
    expect(drag).toMatchObject({ ox: 70, oy: 70, w: 2, h: 2 });

    // Non-placing tools / nothing hovered resolve nothing
    expect(resolveAutoPreviewRotation(w, 'inspect', [{ x: 1, y: 1 }])).toBeNull();
    expect(resolveAutoPreviewRotation(w, 'civ_house', [])).toBeNull();
  });
});

describe('R key target filter', () => {
  it('only INPUT, TEXTAREA, SELECT and contenteditable block R; buttons, summaries and links do not', () => {
    expect(isRotateKeyBlockedTarget(null)).toBe(false);
    for (const tag of ['BUTTON', 'SUMMARY', 'A', 'DIV', 'BODY', 'CANVAS']) {
      expect(isRotateKeyBlockedTarget({ tagName: tag })).toBe(false);
    }
    for (const tag of ['INPUT', 'TEXTAREA', 'SELECT', 'input']) {
      expect(isRotateKeyBlockedTarget({ tagName: tag })).toBe(true);
    }
    expect(isRotateKeyBlockedTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
  });

  it('main.ts closes flyout popovers in selectTool and blurs the rotate buttons after click', async () => {
    const fsMod = (await import('node:fs' as string)) as { readFileSync(p: string, enc: string): string };
    const src = fsMod.readFileSync(new URL('../main.ts', import.meta.url).pathname, 'utf-8');
    const sel = src.slice(src.indexOf('function selectTool('), src.indexOf('function selectOverlay('));
    expect(sel).toContain(".rail-flyout[popover=\"auto\"]");
    expect(sel).toContain('hidePopover');
    expect(src).toMatch(/btn-rotate-building'\)\?\.addEventListener\('click', \(e\) => \{[\s\S]*?\.blur\(\)/);
    expect(src).toContain('isRotateKeyBlockedTarget(activeEl)');
  });
});

describe('findMetroPath routing honours subwayDiagEdges', () => {
  it('connects a diagonal tunnel step only when subwayDiagEdges (not surface diagEdges) allows it', () => {
    const w = flatWorld();
    const a = w.tiles[60][60];
    const b = w.tiles[61][61];
    a.subwayTunnel = true;
    b.subwayTunnel = true;
    const passable = (x: number, y: number): boolean => Boolean(w.tiles[y]?.[x]?.subwayTunnel);
    const route = () =>
      findShortestGridPath({ x: 60, y: 60 }, { x: 61, y: 61 }, passable, 260, w.tiles, { mode: 'subway' });

    expect(route()).toBeNull();
    a.diagEdges = 15;
    b.diagEdges = 15;
    expect(route()).toBeNull();
    a.subwayDiagEdges = 15;
    b.subwayDiagEdges = 15;
    expect(route()?.length).toBe(2);
  });
});
