import { describe, expect, it } from 'vitest';
import { SoundEngine } from '../audio.ts';
import { renderMinimap } from '../render/minimap.ts';
import { computeRouteQueryLinks } from '../render/routeQuery.ts';
import { renderWorld } from '../render/sprites.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { WATER_Y, tileBaseY } from '../render3d/coords3d.ts';
import { TransitManager } from '../render3d/dynamic/transit.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { evaluateCitySystems, findShortestGridPath, getRushHourPhase } from '../sim/citySystems.ts';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { touchesElRail } from '../sim/elRailRamps.ts';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { findCargoShipTargets, isNavigableWater } from '../sim/maritime.ts';
import {
  DEITY_SWITCH_COOLDOWN_TICKS,
  DEITY_SWITCH_FAITH_COST,
} from '../sim/pantheon.ts';
import { evaluateCrossCivLabor, scanBorderConnections } from '../sim/regional.ts';
import { planCorridorDrag } from '../sim/roadPlanner.ts';
import { evaluateSpatialSupplyChain } from '../sim/supplyChain.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { isIntakeWater } from '../sim/utilities/common.ts';
import { handleStructureDefeatedInCombat } from '../sim/warfare.ts';
import { ctxFor, resetTile } from './helpers/render3dProbe.ts';
import {
  MAP_SIZE,
  TILE_H,
  TILE_W,
  getRailCurveGeom,
  type CameraRotation,
  type CameraState,
  type OverlayMode,
  type Season,
  type StructureType,
  type Tile,
  type ToolId,
  type UnitRole,
} from '../types.ts';
import { HudView } from '../ui/hud.ts';
import { ModalsController } from '../ui/modals.ts';

function clearArena(world: WorldState, elev: 0 | 1 = 1, civId: number | null = null): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.elevation = elev;
      t.terrain = elev === 0 ? 'water' : 'grass';
      t.moisture = elev === 0 ? 100 : 10;
      t.ownerCivId = civId;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
      t.buildProgress = 100;
      t.waterPipe = false;
      t.subwayTunnel = false;
      t.hasSubwayStation = false;
      t.hasRailCrossing = false;
      t.hasOverpass = false;
      t.isTunnel = false;
      t.historic = false;
      t.blockaded = false;
      t.drawbridgeOpen = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
}

function setSt(
  world: WorldState,
  x: number,
  y: number,
  st: Tile['structure'],
  civId: number | null = 1,
  era: 1 | 2 | 3 = 2
): Tile {
  const t = world.tiles[y][x];
  t.ownerCivId = civId;
  t.structure = st;
  t.structureEra = era;
  t.level = 1;
  t.maxHp = STRUCTURE_DEFS[st].maxHp;
  t.hp = t.maxHp;
  t.buildProgress = 100;
  return t;
}

interface StrictCanvasStats {
  ctx: CanvasRenderingContext2D;
  saveDepth: number;
  minSaveDepth: number;
  nonFiniteArgs: string[];
  negativeRadii: string[];
  reset: () => void;
}

function createStrictMockCanvas2D(): StrictCanvasStats {
  const stats: StrictCanvasStats = {
    ctx: null as unknown as CanvasRenderingContext2D,
    saveDepth: 0,
    minSaveDepth: 0,
    nonFiniteArgs: [],
    negativeRadii: [],
    reset: () => {
      stats.saveDepth = 0;
      stats.minSaveDepth = 0;
      stats.nonFiniteArgs.length = 0;
      stats.negativeRadii.length = 0;
      (stats.ctx as unknown as Record<string, unknown>).globalAlpha = 1;
    },
  };

  const alphaStack: number[] = [];
  let curAlpha = 1;
  let curFill: unknown = '#000000';
  let curStroke: unknown = '#000000';

  const checkNums = (fn: string, ...nums: number[]) => {
    for (let i = 0; i < nums.length; i++) {
      if (!Number.isFinite(nums[i])) {
        stats.nonFiniteArgs.push(`${fn}[${i}]=${String(nums[i])}`);
      }
    }
  };

  const makeGrad = () => ({ addColorStop: () => {} });

  const stub: Record<string, unknown> = {
    canvas: { width: 1280, height: 720 },
    get fillStyle() {
      return curFill;
    },
    set fillStyle(v: unknown) {
      curFill = v;
    },
    get strokeStyle() {
      return curStroke;
    },
    set strokeStyle(v: unknown) {
      curStroke = v;
    },
    get globalAlpha() {
      return curAlpha;
    },
    set globalAlpha(v: number) {
      if (!Number.isFinite(v)) stats.nonFiniteArgs.push(`globalAlpha=${String(v)}`);
      curAlpha = v;
    },
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDashOffset: 0,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: () => {
      stats.saveDepth++;
      alphaStack.push(curAlpha);
    },
    restore: () => {
      stats.saveDepth--;
      if (stats.saveDepth < stats.minSaveDepth) stats.minSaveDepth = stats.saveDepth;
      if (alphaStack.length > 0) curAlpha = alphaStack.pop()!;
    },
    beginPath: () => {},
    closePath: () => {},
    moveTo: (x: number, y: number) => checkNums('moveTo', x, y),
    lineTo: (x: number, y: number) => checkNums('lineTo', x, y),
    quadraticCurveTo: (cx: number, cy: number, x: number, y: number) =>
      checkNums('quadraticCurveTo', cx, cy, x, y),
    bezierCurveTo: (c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number) =>
      checkNums('bezierCurveTo', c1x, c1y, c2x, c2y, x, y),
    arc: (x: number, y: number, r: number, s: number, e: number) => {
      checkNums('arc', x, y, r, s, e);
      if (r < 0) stats.negativeRadii.push(`arc r=${r}`);
    },
    ellipse: (x: number, y: number, rx: number, ry: number, rot: number, s: number, e: number) => {
      checkNums('ellipse', x, y, rx, ry, rot, s, e);
      if (rx < 0 || ry < 0) stats.negativeRadii.push(`ellipse rx=${rx},ry=${ry}`);
    },
    rect: (x: number, y: number, w: number, h: number) => checkNums('rect', x, y, w, h),
    roundRect: (x: number, y: number, w: number, h: number, r?: number) => {
      checkNums('roundRect', x, y, w, h, ...(r !== undefined ? [r] : []));
      if (r !== undefined && r < 0) stats.negativeRadii.push(`roundRect r=${r}`);
    },
    fillRect: (x: number, y: number, w: number, h: number) => checkNums('fillRect', x, y, w, h),
    strokeRect: (x: number, y: number, w: number, h: number) => checkNums('strokeRect', x, y, w, h),
    clearRect: (x: number, y: number, w: number, h: number) => checkNums('clearRect', x, y, w, h),
    fill: () => {},
    stroke: () => {},
    clip: () => {},
    translate: (x: number, y: number) => checkNums('translate', x, y),
    rotate: (a: number) => checkNums('rotate', a),
    scale: (x: number, y: number) => checkNums('scale', x, y),
    setTransform: () => {},
    setLineDash: (segs: number[]) => {
      for (const s of segs) checkNums('setLineDash', s);
    },
    fillText: (_txt: string, x: number, y: number) => checkNums('fillText', x, y),
    strokeText: (_txt: string, x: number, y: number) => checkNums('strokeText', x, y),
    measureText: (txt: string) => ({ width: (txt?.length ?? 0) * 6.5 }),
    createLinearGradient: (x0: number, y0: number, x1: number, y1: number) => {
      checkNums('createLinearGradient', x0, y0, x1, y1);
      return makeGrad();
    },
    createRadialGradient: (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) => {
      checkNums('createRadialGradient', x0, y0, r0, x1, y1, r1);
      if (r0 < 0 || r1 < 0) stats.negativeRadii.push(`createRadialGradient r0=${r0},r1=${r1}`);
      return makeGrad();
    },
  };

  stats.ctx = stub as unknown as CanvasRenderingContext2D;
  return stats;
}

class FakeDomElement {
  public id = '';
  public tagName = 'DIV';
  public textContent = '';
  public innerHTML = '';
  public className = '';
  public hidden = false;
  public disabled = false;
  public checked = false;
  public value = '';
  public min = '0';
  public max = '100';
  public title = '';
  public open = false;
  public returnValue = '';
  public childElementCount = 0;
  public dataset: Record<string, string> = {};
  public attrs = new Map<string, string>();
  public styleMap = new Map<string, string>();
  public style = {
    width: '',
    background: '',
    borderColor: '',
    setProperty: (k: string, v: string) => {
      this.styleMap.set(k, v);
    },
  };
  public listeners = new Map<string, Array<(e: unknown) => void>>();

  constructor(id = '', tagName = 'DIV') {
    this.id = id;
    this.tagName = tagName;
  }

  public setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  public getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }
  public removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  public addEventListener(type: string, fn: (e: unknown) => void) {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }
  public dispatchEvent(type: string, event: Record<string, unknown> = {}) {
    for (const fn of this.listeners.get(type) ?? []) {
      fn({ target: this, ...event });
    }
  }
  public querySelectorAll() {
    return [];
  }
  public querySelector() {
    return null;
  }
  public showModal() {
    this.open = true;
  }
  public close(val?: string) {
    if (val !== undefined) this.returnValue = val;
    this.open = false;
    this.dispatchEvent('close');
  }
}

// ============================================================================
// PART 1: Bug-Exposing Simulation Tests (F1-F6)
// ============================================================================

describe('Tier 5 Adversarial Bug-Exposing Checks [BUG-FIX]', () => {
  it('[BUG-FIX F1] EVAL_WRAD_Q_*_BUF must not truncate water radiation on dense >16k-push shoreline+pipe stress maps', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    clearArena(world, 1, 1);

    for (let y = 0; y < 120; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = world.tiles[y][x];
        if (y % 2 === 0 && x % 2 === 0) {
          t.elevation = 0;
          t.terrain = 'water';
        } else if (y % 4 === 3 && x % 4 === 3) {
          t.elevation = 1;
          t.terrain = 'grass';
          t.waterPipe = true;
        }
      }
    }

    const edgeY = MAP_SIZE - 1;
    world.tiles[edgeY - 4][64].waterPipe = true;
    setSt(world, 64, edgeY, 'house', 1, 3);
    world.tiles[edgeY][64].moisture = 0;

    evaluateCitySystems(world);
    expect(world.tiles[edgeY][64].watered).toBe(true);
  });

  it('[BUG-FIX F2] Ferry retires cleanly instead of hijacking sibling line when its canal is severed while destination stands', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    clearArena(world, 1, null);
    for (const c of world.civs) if (c.id !== 1) c.isAlive = false;
    const civ1 = world.civs[0];
    civ1.era = 2;
    setSt(world, 10, 10, 'town_hall', 1);

    // Terminal A(20,12) serves both A->C(28,12) and A->B(20,20)
    setSt(world, 20, 12, 'ferry_terminal', 1);
    setSt(world, 28, 12, 'ferry_terminal', 1);
    setSt(world, 20, 20, 'ferry_terminal', 1);
    for (let x = 21; x <= 27; x++) setSt(world, x, 12, 'canal', 1);
    for (let y = 13; y <= 19; y++) setSt(world, 20, y, 'canal', 1);

    evaluateCitySystems(world);
    world.units = [];
    world.stepWorldTick();

    const ferryAB = world.units.find(
      (u) => u.role === 'ferry' && u.homeX === 20 && u.homeY === 12 && u.railDestX === 20 && u.railDestY === 20
    );
    expect(ferryAB).toBeDefined();

    // Sever canal A<->B while terminal B remains standing
    world.tiles[16][20].structure = 'none';
    evaluateCitySystems(world);
    stepUnitsRealtime(world, 0.25);

    expect(ferryAB!.hp).toBe(0);
  });

  it('[BUG-FIX F3] Blocks duplicate 1x1 civ_wonder under construction and aligns previewToolDetails with wonderBuilt', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.era = 2;
    civ.wood = 500;
    civ.stone = 500;
    civ.gold = 500;
    world.faith = 200;
    clearArena(world, 1, 1);

    expect(world.applyToolToTiles('civ_wonder', [{ x: 20, y: 20 }]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_wonder', [{ x: 22, y: 22 }]).appliedCount).toBe(0);
    expect(world.previewToolDetails('civ_wonder', [{ x: 22, y: 22 }]).validTiles).toBe(0);

    world.tiles[20][20].buildProgress = 100;
    world.recalculatePopAndCap();
    expect(civ.wonderBuilt).toBe(true);
    expect(world.previewToolDetails('civ_wonder', [{ x: 25, y: 25 }]).validTiles).toBe(0);
  });

  it('[BUG-FIX F4] Road/rail bridge crossings preserve shared corridors and civ_rail does not clobber canals or drawbridges', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    world.getChosenCiv().era = 2;
    clearArena(world, 1, 1);
    for (let x = 10; x <= 20; x++) {
      world.tiles[15][x].elevation = 0;
      world.tiles[15][x].terrain = 'water';
    }

    // 1) civ_road over rail_bridge -> bridge + hasRailCrossing
    expect(world.applyToolToTiles('civ_rail', [{ x: 15, y: 15 }]).appliedCount).toBe(1);
    expect(world.tiles[15][15].structure).toBe('rail_bridge');
    expect(world.applyToolToTiles('civ_road', [{ x: 15, y: 15 }]).appliedCount).toBe(1);
    expect(world.tiles[15][15].structure).toBe('bridge');
    expect(world.tiles[15][15].hasRailCrossing).toBe(true);

    // 2) civ_rail over bridge -> preserves road-passable bridge + sets hasRailCrossing
    expect(world.applyToolToTiles('civ_road', [{ x: 17, y: 15 }]).appliedCount).toBe(1);
    expect(world.tiles[17] && world.tiles[15][17].structure).toBe('bridge');
    expect(world.applyToolToTiles('civ_rail', [{ x: 17, y: 15 }]).appliedCount).toBe(1);
    expect(world.tiles[15][17].structure).toBe('bridge');
    expect(world.tiles[15][17].hasRailCrossing).toBe(true);

    // 3) civ_rail does NOT overwrite canal or drawbridge into dry rail_track
    expect(world.applyToolToTiles('civ_canal', [{ x: 25, y: 25 }, { x: 26, y: 25 }]).appliedCount).toBe(2);
    expect(world.applyToolToTiles('civ_drawbridge', [{ x: 26, y: 25 }]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_rail', [{ x: 25, y: 25 }]).appliedCount).toBe(0);
    expect(world.applyToolToTiles('civ_rail', [{ x: 26, y: 25 }]).appliedCount).toBe(0);
    expect(world.tiles[25][25].structure).toBe('canal');
    expect(world.tiles[25][26].structure).toBe('drawbridge');
  });

  it('[BUG-FIX F5] Declaring war mid-voyage halts cargo_ship foreign trade payout and findCargoShipTargets respects 156-step BFS cap', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    clearArena(world, 0, null);
    const civ1 = world.civs[0];
    const civ2 = world.civs[1];
    world.civs[2].isAlive = false;
    civ1.era = 2;
    civ2.era = 2;
    civ1.relations[civ2.id] = 'trade';
    civ2.relations[civ1.id] = 'trade';

    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const t = world.tiles[20 + dy][20 + dx];
        t.elevation = 1;
        t.terrain = 'grass';
        setSt(world, 20 + dx, 20 + dy, 'cargo_seaport', civ1.id);
        t.multiTileOrigin = { x: 20, y: 20 };
        t.multiTileSize = { w: 2, h: 2 };
      }
    }
    world.tiles[20][30].elevation = 1;
    world.tiles[20][30].terrain = 'grass';
    setSt(world, 30, 20, 'dock', civ2.id);

    world.units = [];
    world.spawnUnit({
      role: 'cargo_ship',
      civId: civ1.id,
      x: 29.5,
      y: 20.5,
      tx: 29.5,
      ty: 20.5,
      state: 'move',
      homeX: 20,
      homeY: 20,
      railDestX: 29,
      railDestY: 20,
      carryType: 'none',
      carryAmount: 0,
      hp: 150,
      maxHp: 150,
      attack: 0,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });

    world.setDiplomacy(civ1.id, civ2.id, 'war');
    const goldBefore = civ1.gold;
    for (let i = 0; i < 60; i++) stepUnitsRealtime(world, 0.25);
    expect(civ1.gold).toBe(goldBefore);

    // Also verify findCargoShipTargets bounds BFS distance <= 156 steps on a serpentine canal
    clearArena(world, 1, null);
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const t = world.tiles[10 + dy][10 + dx];
        setSt(world, 10 + dx, 10 + dy, 'cargo_seaport', civ1.id);
        t.multiTileOrigin = { x: 10, y: 10 };
        t.multiTileSize = { w: 2, h: 2 };
      }
    }
    // Carve an isolated 170-step serpentine canal to a foreign dock at step 170 (no map edge touches)
    let cx = 12;
    let cy = 10;
    for (let i = 0; i < 90; i++) {
      world.tiles[cy][cx + i].elevation = 0;
      world.tiles[cy][cx + i].terrain = 'water';
    }
    cx = 101;
    for (let i = 1; i <= 80; i++) {
      world.tiles[cy + i][cx].elevation = 0;
      world.tiles[cy + i][cx].terrain = 'water';
    }
    setSt(world, 102, 90, 'dock', civ2.id);
    civ1.relations[civ2.id] = 'trade';
    civ2.relations[civ1.id] = 'trade';
    const farTargets = findCargoShipTargets(world, civ1.id, { x: 10, y: 10 });
    expect(farTargets).toEqual([]);
  });

  it('[BUG-FIX F6] 4x4 building touching a disconnected orphan road stub must NOT be marked roadConnected', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    clearArena(world, 1, 1);
    const civ1 = world.civs[0];
    civ1.era = 3;
    world.civs[1].isAlive = false;
    world.civs[2].isAlive = false;

    setSt(world, 5, 5, 'town_hall', civ1.id);
    const orphanStub = setSt(world, 49, 50, 'road', civ1.id);
    const coords = world.computeDragTiles('civ_emporium', { x: 50, y: 50 }, { x: 53, y: 53 });
    expect(world.applyToolToTiles('civ_emporium', coords).appliedCount).toBe(1);

    evaluateCitySystems(world);
    expect(orphanStub.roadConnected).toBe(false);
    expect(world.tiles[50][50].roadConnected).toBe(false);
    expect(world.tiles[50][50].missingUtility).toBe('road');
  });
});

// ============================================================================
// PART 2: Simulation Edge-Path Hardening Tests (H1-H9)
// ============================================================================

describe('Tier 5 Adversarial Edge-Path Hardening — Simulation', () => {
  it('H1: peace restoration (war -> neutral) restores cross-civ ferries, labor & routeQuery', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    clearArena(world, 1, null);
    const civ1 = world.civs[0];
    const civ2 = world.civs[1];
    world.civs[2].isAlive = false;
    civ1.era = 2;
    civ2.era = 2;
    civ1.relations[civ2.id] = 'trade';
    civ2.relations[civ1.id] = 'trade';

    setSt(world, 10, 10, 'town_hall', civ1.id);
    setSt(world, 11, 10, 'road', civ1.id);
    setSt(world, 12, 10, 'road', civ2.id);
    setSt(world, 13, 10, 'town_hall', civ2.id);
    for (let i = 0; i < 4; i++) setSt(world, 13 + i, 9, 'factory', civ2.id);
    civ1.residents = 50;
    civ1.population = 50;
    civ2.residents = 8;
    civ2.population = 8;

    for (let x = 21; x <= 25; x++) {
      world.tiles[20][x].elevation = 0;
      world.tiles[20][x].terrain = 'water';
    }
    const ft1 = setSt(world, 20, 20, 'ferry_terminal', civ1.id);
    setSt(world, 26, 20, 'ferry_terminal', civ2.id);

    world.setDiplomacy(civ1.id, civ2.id, 'war');
    expect(civ1.crossCivLabor?.residentsWorkingAbroad).toBe(0);
    expect(world.transitLines.some((l) => l.mode === 'ferry')).toBe(false);

    world.setDiplomacy(civ1.id, civ2.id, 'neutral');
    expect(civ1.crossCivLabor?.residentsWorkingAbroad).toBeGreaterThan(0);
    expect(world.transitLines.some((l) => l.mode === 'ferry')).toBe(true);
    expect(computeRouteQueryLinks(world, ft1).some((l) => l.label.includes('Ferry'))).toBe(true);
  });

  it('H2: 3-civ cross-civ labor distributes surplus to non-hostile host without double-counting and blocks war civ', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    clearArena(world, 1, null);
    const [civ1, civ2, civ3] = world.civs;
    civ1.relations = { [civ2.id]: 'trade', [civ3.id]: 'war' };
    civ2.relations = { [civ1.id]: 'trade', [civ3.id]: 'neutral' };
    civ3.relations = { [civ1.id]: 'war', [civ2.id]: 'neutral' };

    for (let x = 10; x <= 15; x++) {
      setSt(world, x, 10, 'road', x <= 11 ? civ1.id : x <= 13 ? civ2.id : civ3.id);
    }

    const res = evaluateCrossCivLabor(world, [
      { civ: civ1, workforce: 50, jobsAvailable: 20 },
      { civ: civ2, workforce: 10, jobsAvailable: 30 },
      { civ: civ3, workforce: 10, jobsAvailable: 40 },
    ]);
    expect(res[civ1.id].residentsWorkingAbroad).toBe(20);
    expect(res[civ2.id].foreignWorkersIn).toBe(20);
    expect(res[civ3.id].foreignWorkersIn).toBe(0);
  });

  it('H3: multi-tile Mega-Wonder overwrite + undo/redo preserves pipes, tunnels, affinity discount & resources', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.era = 2;
    civ.wood = 400;
    civ.stone = 400;
    civ.gold = 400;
    world.faith = 200;
    clearArena(world, 1, 1);

    const aptCoords = world.computeDragTiles('civ_apartment', { x: 20, y: 20 }, { x: 21, y: 21 });
    expect(world.applyToolToTiles('civ_apartment', aptCoords).appliedCount).toBe(1);
    world.tiles[20][20].waterPipe = true;
    world.tiles[20][20].subwayTunnel = true;

    const woodBefore = world.getChosenCiv().wood;
    const faithBefore = world.faith;
    world.selectDeityAspect('sun_architect');
    expect(world.applyToolToTiles('civ_solar_colossus', [{ x: 20, y: 20 }]).appliedCount).toBe(1);
    expect(world.tiles[20][20].waterPipe).toBe(true);
    expect(world.tiles[20][20].subwayTunnel).toBe(true);

    expect(world.undo().restored).toBe(true);
    expect(world.tiles[20][20].structure).toBe('apartment');
    expect(world.tiles[22][22].structure).toBe('none');
    expect(world.getChosenCiv().wood).toBe(woodBefore);
    expect(world.faith).toBe(faithBefore);

    expect(world.redo().restored).toBe(true);
    expect(world.tiles[20][20].structure).toBe('solar_colossus');
    expect(world.tiles[22][22].structure).toBe('solar_colossus');
  });

  it('H4: selectDeityAspect cooldown, insufficient faith guard & infiniteMana bypass', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    for (const c of world.civs) if (c.id !== civ.id) c.isAlive = false;
    world.units = [];
    clearArena(world, 1, civ.id);
    setSt(world, 10, 10, 'town_hall', civ.id);
    civ.capital = { x: 10, y: 10 };
    civ.cities = [{ x: 10, y: 10 }];

    expect(world.selectDeityAspect('sun_architect')).toBe(true);
    expect(world.selectDeityAspect('sun_architect')).toBe(false);

    world.faith = DEITY_SWITCH_FAITH_COST - 1;
    expect(world.selectDeityAspect('ocean_sovereign')).toBe(false);

    world.faith = DEITY_SWITCH_FAITH_COST + 10;
    expect(world.selectDeityAspect('ocean_sovereign')).toBe(true);
    expect(civ.deitySwitchCooldown).toBe(DEITY_SWITCH_COOLDOWN_TICKS);
    expect(world.selectDeityAspect('forge_titan')).toBe(false);

    world.infiniteMana = true;
    expect(world.selectDeityAspect('forge_titan')).toBe(true);
  });

  it('H5: 4x4 World-Tree Sanctum rival capture preserves 16 cells while neutral boss hit leaves ruins', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    clearArena(world, 1, 1);
    const civ1 = world.civs[0];
    const civ2 = world.civs[1];
    civ1.era = 3;
    civ2.era = 3;

    expect(world.applyToolToTiles('civ_world_tree_sanctum', [{ x: 30, y: 30 }]).appliedCount).toBe(1);
    handleStructureDefeatedInCombat(world, 32, 33, civ2.id, false);
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        expect(world.tiles[30 + dy][30 + dx].structure).toBe('world_tree_sanctum');
        expect(world.tiles[30 + dy][30 + dx].ownerCivId).toBe(civ2.id);
      }
    }

    handleStructureDefeatedInCombat(world, 31, 31, null, true);
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        expect(world.tiles[30 + dy][30 + dx].structure).toBe('ruins');
      }
    }
  });

  it('H6: coastal Mega-Wonder (poseidon_harbor) & 2x2 cargo_seaport reject inland/elevation-2/border-clipped sites', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const civ = world.getChosenCiv();
    civ.era = 3;
    clearArena(world, 1, civ.id);

    expect(world.applyToolToTiles('civ_poseidon_harbor', [{ x: 40, y: 40 }]).appliedCount).toBe(0);
    world.tiles[40][40].elevation = 2;
    world.tiles[40][41].elevation = 2;
    world.tiles[41][40].elevation = 2;
    world.tiles[41][41].elevation = 2;
    world.tiles[39][40].elevation = 0;
    world.tiles[39][40].terrain = 'water';
    expect(world.applyToolToTiles('civ_cargo_seaport', [{ x: 40, y: 40 }]).appliedCount).toBe(0);
    expect(world.applyToolToTiles('civ_world_tree_sanctum', [{ x: MAP_SIZE - 3, y: MAP_SIZE - 3 }]).appliedCount).toBe(0);
  });

  it('H7: resolveCivicDilemma handles lavish_parade at gold=0 (T2-F14-05 clamping contract) and rejects duplicate', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    clearArena(world, 1, 1);
    for (const c of world.civs) if (c.id !== 1) c.isAlive = false;
    world.units = [];
    const civ = world.getChosenCiv();
    civ.era = 2;
    civ.population = 32;
    civ.residents = 32;
    civ.health = 75;
    civ.gold = 0;
    civ.food = 400;
    setSt(world, 10, 10, 'town_hall', civ.id);

    world.stepWorldTick();
    expect(world.activeDilemma?.id).toBe('grand_festival');
    // At 0 gold the 20-gold parade is blocked outright (no free partial reward); the free bazaar works.
    civ.gold = 0; // the tick above earned a little income
    const festivalBefore = world.activeFestivalTimer;
    expect(world.resolveCivicDilemma('grand_festival', 'lavish_parade')).toBe(false);
    expect(civ.gold).toBe(0);
    expect(world.activeFestivalTimer).toBe(festivalBefore);
    civ.gold = 20;
    expect(world.resolveCivicDilemma('grand_festival', 'lavish_parade')).toBe(true);
    expect(civ.gold).toBe(0);
    expect(world.activeFestivalTimer).toBeGreaterThan(festivalBefore);
    expect(world.resolveCivicDilemma('grand_festival', 'lavish_parade')).toBe(false);
  });

  it('H8: routeQuery inspects drawbridge, canal, cargo_seaport sea lanes & border links safely', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    clearArena(world, 1, 1);
    const civ = world.getChosenCiv();
    civ.era = 2;
    for (let x = 0; x <= 6; x++) setSt(world, x, 20, 'canal', civ.id);
    const db = setSt(world, 4, 20, 'drawbridge', civ.id);
    world.tiles[21][5].elevation = 0;
    world.tiles[21][5].terrain = 'water';
    expect(world.applyToolToTiles('civ_cargo_seaport', [{ x: 5, y: 18 }]).appliedCount).toBe(1);
    evaluateCitySystems(world);

    const dbLinks = computeRouteQueryLinks(world, db);
    expect(dbLinks.some((l) => l.label.includes('Border'))).toBe(true);
    const portLinks = computeRouteQueryLinks(world, world.tiles[18][5]);
    expect(portLinks.some((l) => l.label.includes('Export') || l.label.includes('Border'))).toBe(true);
  });

  it('H9: computeEconomyBreakdown aligns with stepWorldTick under Winter+Night+Aspect+Festival+Border', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    clearArena(world, 1, null);
    const civ = world.civs[0];
    world.civs[1].isAlive = false;
    world.civs[2].isAlive = false;
    civ.autoBuild = false;
    civ.era = 3;
    setSt(world, 10, 10, 'town_hall', civ.id);
    setSt(world, 10, 11, 'power_plant', civ.id);
    setSt(world, 11, 10, 'factory', civ.id);
    setSt(world, 12, 10, 'market', civ.id);
    for (let y = 0; y <= 9; y++) setSt(world, 10, y, 'road', civ.id).roadStyle = 'highway';
    civ.food = 400;
    civ.gold = 200;
    civ.residents = 30;
    civ.population = 30;
    world.faith = 200;
    world.maxFaith = 1000;
    world.month = 11;
    world.season = 'Winter';
    world.autoCycleDay = false;
    world.dayTime = 0.92;
    world.selectDeityAspect('sun_architect');
    world.triggerStreetFestival();
    world.units = [];

    evaluateCitySystems(world);
    const econ = computeEconomyBreakdown(world, civ);
    const gold0 = civ.gold;
    const faith0 = world.faith;
    world.stepWorldTick();
    expect(Math.abs(civ.gold - gold0 - econ.goldPerTick)).toBeLessThan(1.0);
    expect(Math.abs(world.faith - faith0 - econ.faithPerTick)).toBeLessThan(0.5);
    expect(getRushHourPhase(0.28).id).toBe('morning_rush');
  });
});

// ============================================================================
// PART 3: Render, Audio, UI/HUD/Modals & Static Contracts
// ============================================================================

describe('Tier 5 Adversarial Hardening — Render, Audio, UI/Modals & Static Contracts', () => {
  it('renderWorld preserves save/restore balance, globalAlpha=1, and finite non-negative Canvas2D coords across rotations, seasons, ghosts, emissives, and zero/negative viewports', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const chosen = world.getChosenCiv();
    chosen.era = 3;
    world.infiniteMana = true;

    const place = (
      x: number,
      y: number,
      st: StructureType,
      elev: 0 | 1 | 2 | 3 = 1,
      missing: Tile['missingUtility'] = 'none'
    ) => {
      const t = world.tiles[y][x];
      t.elevation = elev;
      t.terrain = elev === 0 ? 'water' : 'grass';
      t.structure = st;
      t.structureEra = 3;
      t.ownerCivId = chosen.id;
      t.buildProgress = 100;
      t.missingUtility = missing;
      t.hp = STRUCTURE_DEFS[st].maxHp;
      t.maxHp = STRUCTURE_DEFS[st].maxHp;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      return t;
    };

    place(22, 22, 'canal', 0);
    const db = place(23, 22, 'drawbridge', 0);
    db.drawbridgeOpen = true;
    place(24, 22, 'ferry_terminal', 1);
    const roadSub = place(25, 22, 'road', 1);
    roadSub.hasSubwayStation = true;
    roadSub.waterPipe = true;
    roadSub.roadStyle = 'tree_avenue';
    roadSub.level = 2;

    place(26, 22, 'hospital', 1);
    place(27, 22, 'apartment', 2, 'job');
    place(28, 22, 'office_tower', 3, 'power');
    place(29, 22, 'market', 1, 'water');
    place(30, 22, 'tavern', 1, 'road');

    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const c = place(22 + dx, 25 + dy, 'cargo_seaport', 1);
        c.multiTileOrigin = { x: 22, y: 25 };
        c.multiTileSize = { w: 2, h: 2 };
        c.blockaded = true;
      }
    }
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        const c = place(26 + dx, 25 + dy, 'solar_colossus', 2);
        c.multiTileOrigin = { x: 26, y: 25 };
        c.multiTileSize = { w: 3, h: 3 };
      }
    }

    chosen.festivalTimer = 10;
    const roles: UnitRole[] = ['ferry', 'cargo_ship', 'parade_float', 'train', 'bus', 'fire_engine', 'medic_cart'];
    roles.forEach((role, idx) => {
      world.spawnUnit({
        role,
        civId: chosen.id,
        x: 23 + idx,
        y: 23,
        tx: 24 + idx,
        ty: 24,
        state: 'move',
        homeX: 24,
        homeY: 24,
        carryType: 'none',
        carryAmount: 0,
        hp: 100,
        maxHp: 100,
        attack: 10,
        cooldown: 0,
        era: 3,
        animPhase: idx * 0.4,
        stateTimer: 0.2,
      });
    });

    world.transitLines.push(
      { id: 't5-ferry-1', civId: chosen.id, mode: 'ferry', riders: 12, from: { x: 24, y: 22 }, to: { x: 24, y: 28 }, path: [{ x: 24, y: 22 }, { x: 24, y: 25 }, { x: 24, y: 28 }] },
      { id: 't5-rail-1', civId: chosen.id, mode: 'rail', riders: 18, from: { x: 21, y: 22 }, to: { x: 21, y: 26 }, path: [{ x: 21, y: 22 }, { x: 21, y: 24 }, { x: 21, y: 26 }] }
    );

    const mock = createStrictMockCanvas2D();
    const cam: CameraState = {
      x: (25 - 25) * (TILE_W / 2),
      y: (25 + 25) * (TILE_H / 2),
      zoom: 1,
      rotation: 0,
    };
    const scenarios: Array<{
      rot: CameraRotation;
      season: Season;
      dayTime: number;
      zoom: number;
      tool: ToolId;
      overlay: OverlayMode;
      showBadges: boolean;
      vw: number;
      vh: number;
    }> = [
      { rot: 0, season: 'Spring', dayTime: 0.28, zoom: 1.0, tool: 'civ_hospital', overlay: 'none', showBadges: true, vw: 1280, vh: 720 },
      { rot: 1, season: 'Summer', dayTime: 0.76, zoom: 0.5, tool: 'civ_cargo_seaport', overlay: 'trade', showBadges: false, vw: 1280, vh: 720 },
      { rot: 2, season: 'Autumn', dayTime: 0.96, zoom: 1.5, tool: 'civ_solar_colossus', overlay: 'traffic', showBadges: true, vw: 1280, vh: 720 },
      { rot: 3, season: 'Winter', dayTime: 0.96, zoom: 2.8, tool: 'civ_world_tree_sanctum', overlay: 'utilities', showBadges: true, vw: 1280, vh: 720 },
      { rot: 0, season: 'Winter', dayTime: 0.96, zoom: 0.28, tool: 'inspect', overlay: 'zoning', showBadges: true, vw: 0, vh: 0 },
      { rot: 1, season: 'Spring', dayTime: 0.96, zoom: 1.0, tool: 'civ_apartment', overlay: 'realms', showBadges: true, vw: 0, vh: 0 },
      { rot: 2, season: 'Autumn', dayTime: 0.96, zoom: 1.0, tool: 'inspect', overlay: 'none', showBadges: true, vw: -10, vh: 0 },
    ];

    for (const sc of scenarios) {
      cam.rotation = sc.rot;
      cam.zoom = sc.zoom;
      world.season = sc.season;
      world.dayTime = sc.dayTime;
      mock.reset();
      renderWorld(mock.ctx, world, cam, sc.vw, sc.vh, {
        hoverTile: sc.tool === 'civ_world_tree_sanctum' ? { x: MAP_SIZE - 1, y: MAP_SIZE - 1 } : { x: 25, y: 22 },
        selectedTile: { x: 26, y: 22 },
        previewTiles: sc.tool === 'inspect' ? [] : [{ x: 25, y: 22 }],
        previewCostFaith: 12,
        previewLabel: 'Preview',
        activeTool: sc.tool,
        overlay: sc.overlay,
        timeSec: 8.5,
        routeQueryActive: true,
        showProblemBadges: sc.showBadges,
      });
      expect(mock.saveDepth).toBe(0);
      expect(mock.minSaveDepth).toBeGreaterThanOrEqual(0);
      expect(mock.ctx.globalAlpha).toBe(1);
      expect(mock.nonFiniteArgs).toEqual([]);
      expect(mock.negativeRadii).toEqual([]);
    }
  });

  it('renderMinimap handles all 12 overlays, maritime/mega-wonder colors, unit blips, invasion beacon, and null context', () => {
    const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const chosen = world.getChosenCiv();
    world.tiles[20][20].structure = 'cargo_seaport';
    world.tiles[20][21].structure = 'ferry_terminal';
    world.tiles[20][22].structure = 'canal';
    world.tiles[20][23].structure = 'drawbridge';
    world.tiles[20][24].structure = 'solar_colossus';
    world.tiles[20][25].missingUtility = 'job';
    world.tiles[20][25].structure = 'house';
    world.tiles[20][25].ownerCivId = chosen.id;
    world.spawnUnit({
      role: 'cargo_ship',
      civId: chosen.id,
      x: 20,
      y: 20,
      tx: 21,
      ty: 20,
      state: 'move',
      homeX: 20,
      homeY: 20,
      carryType: 'none',
      carryAmount: 0,
      hp: 100,
      maxHp: 100,
      attack: 0,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });

    const mock = createStrictMockCanvas2D();
    const cam: CameraState = { x: 0, y: 0, zoom: 1, rotation: 0 };
    const canvas = { width: 196, height: 196, getContext: () => mock.ctx } as unknown as HTMLCanvasElement;
    const overlays: OverlayMode[] = [
      'none', 'realms', 'zoning', 'fertility', 'resources', 'faith',
      'threats', 'civic', 'trade', 'traffic', 'land_value', 'utilities',
    ];
    for (const ov of overlays) {
      mock.reset();
      renderMinimap(canvas, world, cam, 1280, 720, ov);
      expect(mock.saveDepth).toBe(0);
      expect(mock.nonFiniteArgs).toEqual([]);
    }
    const nullCanvas = { width: 196, height: 196, getContext: () => null } as unknown as HTMLCanvasElement;
    expect(() => renderMinimap(nullCanvas, world, cam, 1280, 720, 'none')).not.toThrow();
  });

  it('SoundEngine clamps masterVolume, updates sfx gain nodes, and disconnects ended oscillators', () => {
    const endedCallbacks: Array<() => void> = [];
    let disconnectedCount = 0;
    const targetValues: number[] = [];
    const makeParam = () => ({
      value: 1,
      setTargetAtTime: (v: number) => targetValues.push(v),
      setValueAtTime: () => {},
      linearRampToValueAtTime: () => {},
      exponentialRampToValueAtTime: () => {},
    });
    const makeNode = () => ({
      gain: makeParam(),
      frequency: makeParam(),
      Q: makeParam(),
      type: 'sine',
      buffer: null,
      loop: false,
      onended: null as null | (() => void),
      connect: () => {},
      disconnect: () => {
        disconnectedCount++;
      },
      start: () => {},
      stop: () => {},
    });

    class StubAudioContext {
      public state: AudioContextState = 'running';
      public currentTime = 0;
      public sampleRate = 44100;
      public destination = makeNode();
      public resume = async () => {
        this.state = 'running';
      };
      public createGain = () => makeNode();
      public createOscillator = () => {
        const n = makeNode();
        endedCallbacks.push(() => n.onended?.());
        return n;
      };
      public createBiquadFilter = () => makeNode();
      public createBuffer = (_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) });
      public createBufferSource = () => {
        const n = makeNode();
        endedCallbacks.push(() => n.onended?.());
        return n;
      };
    }

    const prevWin = (globalThis as { window?: unknown }).window;
    (globalThis as { window: unknown }).window = { AudioContext: StubAudioContext };
    try {
      const sound = new SoundEngine();
      sound.setMasterVolume(-0.5);
      expect(sound.masterVolume).toBe(0);
      sound.setMasterVolume(2.5);
      expect(sound.masterVolume).toBe(1);
      sound.setMasterVolume(Number.NaN);
      expect(sound.masterVolume).toBe(1);

      sound.playClick();
      sound.setSfxMuted(true);
      sound.setSfxMuted(false);
      expect(targetValues).toContain(0);
      expect(targetValues).toContain(1);

      for (let i = 0; i < 12; i++) {
        sound.playClick();
        sound.playPlace(2);
      }
      expect(endedCallbacks.length).toBeGreaterThan(10);
      for (const cb of endedCallbacks) cb();
      expect(disconnectedCount).toBeGreaterThan(10);
    } finally {
      if (prevWin === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window: unknown }).window = prevWin;
    }
  });

  it('HudView & ModalsController avoid double parentheses, filter non-utility inspector notices, and resolve dilemmas safely', () => {
    const elements = new Map<string, FakeDomElement>();
    const getEl = (id: string) => {
      let el = elements.get(id);
      if (!el) {
        el = new FakeDomElement(id);
        elements.set(id, el);
      }
      return el;
    };
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document: unknown }).document = {
      getElementById: (id: string) => getEl(id),
      querySelectorAll: () => [],
      querySelector: () => null,
    };

    try {
      const world = cachedWorldFromKey('tier5:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
      world.infiniteMana = true;
      const hud = new HudView();

      hud.syncToolSelection('civ_solar_colossus', world);
      expect(getEl('banner-tool-desc').textContent).not.toContain('))');
      expect(getEl('banner-tool-desc').textContent).toContain('— Unlocked (Infinite Mana Sandbox)');
      hud.syncToolSelection('civ_manor', world);
      expect(getEl('banner-tool-desc').textContent).not.toContain('))');
      expect(getEl('banner-tool-desc').textContent).toContain('— Unlocked (Infinite Mana Sandbox)');

      for (const nonUtilitySt of ['wall', 'ruins', 'rail_track', 'rail_bridge', 'pedestrian_street', 'quay'] as const) {
        const tile = world.tiles[25][25];
        tile.structure = nonUtilitySt;
        tile.buildProgress = 100;
        tile.missingUtility = 'none';
        hud.updateInspector(tile, world, false);
        expect(getEl('tile-inspector').innerHTML).not.toContain('Road · Water · Power OK');
      }

      let activeWorld = world;
      const modals = new ModalsController({
        getState: () => activeWorld,
        replaceState: (s) => {
          activeWorld = s;
        },
        focusTile: () => {},
        onStateMutated: () => {},
        saveToLocalStorage: () => {},
        loadFromLocalStorage: () => false,
      });

      const dilemma = {
        id: 'worlds_fair',
        kind: 'worlds_fair' as const,
        title: "World's Fair",
        description: 'Host fair',
        choices: [{ id: 'trade_expo', label: 'Expo', summary: '+60 Gold' }],
      };
      world.activeDilemma = dilemma;
      (world as unknown as { pendingDilemmas: typeof dilemma[] }).pendingDilemmas = [dilemma];
      modals.openDilemma(dilemma);
      expect(modals.isDilemmaActive()).toBe(true);

      const goldBefore = world.getChosenCiv().gold;
      getEl('dilemma-form').dispatchEvent('submit', {
        submitter: { getAttribute: () => 'trade_expo', value: 'trade_expo' },
      });
      expect(world.activeDilemma).toBeNull();
      expect(world.getChosenCiv().gold).toBeGreaterThanOrEqual(goldBefore + 60);
      getEl('dilemma-dialog').close('');
      expect(modals.isDilemmaActive()).toBe(false);
    } finally {
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document: unknown }).document = prevDoc;
    }
  });

  it('enforces static UI, Vite port 5189, favicon, focus-hiding, and keyboard Space button-guard contracts', async () => {
    const fsMod = (await import('node:fs' as string)) as {
      readFileSync(filePath: string, encoding: string): string;
    };
    const repoRoot = decodeURIComponent(new URL('../../', import.meta.url).pathname);
    const html = fsMod.readFileSync(`${repoRoot}index.html`, 'utf8');
    const css = fsMod.readFileSync(`${repoRoot}src/style.css`, 'utf8');
    const viteCfg = fsMod.readFileSync(`${repoRoot}vite.config.ts`, 'utf8');
    const mainTs = fsMod.readFileSync(`${repoRoot}src/main.ts`, 'utf8');
    const forbiddenPort = ['51', '73'].join('');

    expect(viteCfg).toContain("host: '127.0.0.1'");
    expect(viteCfg).toContain('port: 5189');
    expect(viteCfg).toContain('strictPort: true');
    expect(html).not.toContain(forbiddenPort);
    expect(viteCfg).not.toContain(forbiddenPort);
    expect(mainTs).not.toContain(forbiddenPort);

    expect(html).toMatch(/<input id="autogrid-switch" type="checkbox" switch \/>/);
    expect(html).toMatch(/<input id="problem-badges-switch" type="checkbox" switch checked \/>/);
    expect(html).toMatch(/<dialog id="dilemma-dialog" closedby="none"/);
    expect(html).toContain('rel="icon"');
    expect(css).toContain('.visually-hidden:not(.skip-link)');
    expect(mainTs).toMatch(/activeEl\.closest\([^)]*button/);
  });
});

function makeM7CleanArena(
  era: 1 | 2 | 3 = 3,
  x0 = 0,
  x1 = 64,
  y0 = 0,
  y1 = 64
): WorldState {
  const w = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = era;
  civ.gold = 50000;
  civ.wood = 50000;
  civ.stone = 50000;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = w.tiles[y][x];
      resetTile(t);
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
    }
  }
  return w;
}

describe('M7-T5 Phase 2 White-Box Adversarial Hardening (Findings 1–4)', () => {
  it('Finding 1: rail_bridge with underCanal preserves maritime navigability, ferries, water intake, barges, border sea links, route query, and combat canal restoration', () => {
    const w = makeM7CleanArena(3, 0, 50, 10, 35);
    const civ = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== civ.id)!;
    rival.isAlive = true;
    civ.relations[rival.id] = 'trade';
    rival.relations[civ.id] = 'trade';

    // Carve an elevation=1 inland canal from the W border (x=0) to x=28 along y=20.
    for (let x = 0; x <= 28; x++) {
      const t = w.tiles[20][x];
      t.structure = 'canal';
      t.elevation = 1;
      t.terrain = 'grass';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.hp = 100;
      t.maxHp = 100;
    }

    // Place ferry terminals on both sides of x=22 along the canal so ferries must cross x=22.
    w.applyToolToTiles('civ_ferry_terminal', [{ x: 14, y: 19 }]);
    w.applyToolToTiles('civ_ferry_terminal', [{ x: 26, y: 19 }]);

    // Place a dock + farm at (12,19)/(12,18) and a road-linked market on the far side at (27,22) to test maritime barge reachability.
    w.tiles[19][12].structure = 'dock';
    w.tiles[19][12].buildProgress = 100;
    w.tiles[19][12].hp = 100;
    w.tiles[19][12].maxHp = 100;
    const roadPlan = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: 26, y: 21 },
      end: { x: 28, y: 21 },
      straightLock: true,
    });
    w.applyCorridorPlan(roadPlan, { tool: 'civ_road' });
    w.applyToolToTiles('civ_farm', [{ x: 12, y: 18 }]);
    w.applyToolToTiles('civ_market', [{ x: 27, y: 22 }]);

    // Span the canal at x=22 with civ_rail via corridor drag.
    const railPlan = planCorridorDrag(w, {
      tool: 'civ_rail',
      start: { x: 22, y: 18 },
      end: { x: 22, y: 22 },
      straightLock: true,
    });
    expect(railPlan.valid).toBe(true);
    const railRes = w.applyCorridorPlan(railPlan, { tool: 'civ_rail', bridgeKind: 'steel_truss' });
    expect(railRes.appliedCount).toBeGreaterThanOrEqual(3);

    const bridgeTile = w.tiles[20][22];
    expect(bridgeTile.structure).toBe('rail_bridge');
    expect(bridgeTile.underCanal).toBe(true);
    expect(bridgeTile.elevation).toBe(1);

    // 1. Water & intake predicates
    expect(isNavigableWater(bridgeTile)).toBe(true);
    expect(isIntakeWater(bridgeTile)).toBe(true);
    const waterBfs = findShortestGridPath(
      { x: 18, y: 20 },
      { x: 26, y: 20 },
      (px, py) => isNavigableWater(w.tiles[py]?.[px]),
      64
    );
    expect(waterBfs).not.toBeNull();
    expect(waterBfs!.some((p) => p.x === 22 && p.y === 20)).toBe(true);

    // 2. Cargo ship / maritime export targets across the bridged canal to the W border
    const shipTargets = findCargoShipTargets(w, civ.id, { x: 26, y: 20 });
    expect(shipTargets.some((c) => c.x === 0 && c.y === 20)).toBe(true);

    // 3. Evaluate city systems: ferry line spans across the rail_bridge+underCanal tiles
    w.borderConnections = scanBorderConnections(w.tiles);
    evaluateCitySystems(w);
    const ferryLines = w.transitLines.filter((l) => l.mode === 'ferry' && l.civId === civ.id);
    expect(ferryLines.length).toBeGreaterThanOrEqual(1);
    expect(ferryLines.some((l) => l.path?.some((p) => p.x === 22 && p.y === 20))).toBe(true);

    // 4. Maritime barge supply chain across canal + rail_bridge
    const supply = evaluateSpatialSupplyChain(w, civ);
    expect(supply.rawToFactoryReachPct).toBe(100);
    expect(supply.factoryToRetailReachPct).toBe(100);

    // 5. Border sea link when edge tile itself is rail_bridge && underCanal
    const borderRailPlan = planCorridorDrag(w, {
      tool: 'civ_rail',
      start: { x: 0, y: 18 },
      end: { x: 0, y: 22 },
      straightLock: true,
    });
    expect(borderRailPlan.valid).toBe(true);
    w.applyCorridorPlan(borderRailPlan, { tool: 'civ_rail', bridgeKind: 'steel_truss' });
    expect(w.tiles[20][0].structure).toBe('rail_bridge');
    expect(w.tiles[20][0].underCanal).toBe(true);
    const borders = scanBorderConnections(w.tiles);
    expect(borders.some((b) => b.civId === civ.id && b.kind === 'sea' && b.x === 0 && b.y === 20)).toBe(true);
    w.borderConnections = borders;

    // 6. Route query sea border link on rail_bridge && underCanal
    const rqLinks = computeRouteQueryLinks(w, bridgeTile);
    expect(rqLinks.some((l) => l.label.includes('SEA'))).toBe(true);

    // 7. Combat defeat on rail_bridge && underCanal restores canal intact (never ruins)
    handleStructureDefeatedInCombat(w, 22, 20, rival.id);
    expect(bridgeTile.structure).toBe('canal');
    expect(bridgeTile.underCanal).toBeUndefined();
    expect(bridgeTile.buildProgress).toBe(100);
    expect(isNavigableWater(bridgeTile)).toBe(true);
  });

  it('Finding 2: routeTransitPath and regional isRailPassable support multimodal crossings, tunnels, seaports, inland canals, and elevated highways', () => {
    const w = makeM7CleanArena(3, 0, 80, 0, 60);
    const civ = w.getChosenCiv();

    // A. freight_rail through hasRailCrossing, rail tunnel, and cargo_seaport (not 2-point fallback)
    w.tiles[10][10].structure = 'freight_depot';
    w.tiles[10][11].structure = 'rail_track';
    w.tiles[10][12].structure = 'road';
    w.tiles[10][12].hasRailCrossing = true;
    for (let x = 13; x <= 15; x++) {
      w.tiles[10][x].elevation = 3;
      w.tiles[10][x].terrain = 'mountain';
      w.tiles[10][x].structure = 'none';
      w.tiles[10][x].isTunnel = true;
      w.tiles[10][x].tunnelTube = {
        kind: 'rail',
        axis: 'EW',
        ownerCivId: civ.id,
        isPortal: x !== 14,
        groupId: 77,
      };
    }
    w.tiles[10][16].structure = 'rail_track';
    w.tiles[10][17].structure = 'cargo_seaport';
    w.tiles[10][18].structure = 'cargo_seaport';
    w.tiles[10][19].structure = 'rail_track';
    w.tiles[10][20].structure = 'train_station';

    const freightLine = w.createTransitLine({
      civId: civ.id,
      mode: 'freight_rail',
      from: { x: 10, y: 10 },
      to: { x: 20, y: 10 },
    })!;
    expect(freightLine).not.toBeNull();
    expect(freightLine.path!.length).toBeGreaterThan(2);
    expect(freightLine.path!.length).toBe(11);
    expect(freightLine.path!.every((p) => p.y === 10 && p.x >= 10 && p.x <= 20)).toBe(true);

    // B. regional scanBorderConnections recognizes freight_depot, rail_track/hasRailCrossing, and rail tunnelTube at map edge,
    // while bare border cargo_seaport does NOT emit a 'rail' border edge (it connects as a maritime port via 'sea' lanes
    // and participates in cross-civ rail connectivity via evaluateCrossCivLabor).
    w.tiles[12][0].structure = 'freight_depot';
    w.tiles[14][0].structure = 'road';
    w.tiles[14][0].hasRailCrossing = true;
    w.tiles[15][0].structure = 'cargo_seaport';
    w.tiles[16][0].structure = 'none';
    w.tiles[16][0].elevation = 3;
    w.tiles[16][0].terrain = 'mountain';
    w.tiles[16][0].tunnelTube = { kind: 'rail', axis: 'EW', ownerCivId: civ.id, isPortal: true, groupId: 78 };
    const borders1 = scanBorderConnections(w.tiles);
    expect(borders1.some((b) => b.civId === civ.id && b.kind === 'rail' && b.x === 0 && b.y === 12)).toBe(true);
    expect(borders1.some((b) => b.civId === civ.id && b.kind === 'rail' && b.x === 0 && b.y === 15)).toBe(false);

    w.tiles[12][0].structure = 'none';
    const borders2 = scanBorderConnections(w.tiles);
    expect(borders2.some((b) => b.civId === civ.id && b.kind === 'rail' && b.x === 0 && b.y === 14)).toBe(true);
    expect(borders2.some((b) => b.civId === civ.id && b.kind === 'rail' && b.x === 0 && b.y === 15)).toBe(false);

    w.tiles[14][0].structure = 'none';
    w.tiles[14][0].hasRailCrossing = false;
    const borders3 = scanBorderConnections(w.tiles);
    expect(borders3.some((b) => b.civId === civ.id && b.kind === 'rail' && b.x === 0 && b.y === 16)).toBe(true);

    // Cargo seaport at map edge does not emit a 'rail' border edge; when adjacent to unowned border water,
    // it opens a 'sea' lane via port BFS, and cross-civ rail labor traverses cargo_seaport.
    w.tiles[15][0].structure = 'none';
    w.tiles[15][0].terrain = 'water';
    w.tiles[15][0].elevation = 0;
    w.tiles[15][0].ownerCivId = null;
    w.tiles[15][1].structure = 'cargo_seaport';
    w.tiles[15][1].ownerCivId = civ.id;
    const bordersSea = scanBorderConnections(w.tiles);
    expect(bordersSea.some((b) => b.civId === civ.id && b.kind === 'sea' && b.x === 0 && b.y === 15)).toBe(true);
    expect(bordersSea.some((b) => b.civId === civ.id && b.kind === 'rail' && b.x === 1 && b.y === 15)).toBe(false);

    const rival = w.civs.find((c) => c.id !== civ.id)!;
    rival.isAlive = true;
    civ.relations[rival.id] = 'trade';
    rival.relations[civ.id] = 'trade';
    w.tiles[45][10].structure = 'rail_track';
    w.tiles[45][10].ownerCivId = civ.id;
    w.tiles[45][11].structure = 'cargo_seaport';
    w.tiles[45][11].ownerCivId = civ.id;
    w.tiles[45][12].structure = 'rail_track';
    w.tiles[45][12].ownerCivId = rival.id;
    const laborRes = evaluateCrossCivLabor(w, [
      { civ, workforce: 50, jobsAvailable: 10 },
      { civ: rival, workforce: 10, jobsAvailable: 50 },
    ]);
    expect(laborRes[civ.id].railCommuters).toBeGreaterThan(0);
    expect(laborRes[rival.id].railCommuters).toBeGreaterThan(0);

    // C. ferry through elevation=1 inland canal (including rail_bridge && underCanal) surrounded by elevation=1 grass
    w.tiles[25][10].structure = 'ferry_terminal';
    for (let x = 11; x <= 15; x++) {
      w.tiles[25][x].structure = x === 13 ? 'rail_bridge' : 'canal';
      if (x === 13) w.tiles[25][x].underCanal = true;
      w.tiles[25][x].elevation = 1;
    }
    w.tiles[25][16].structure = 'ferry_terminal';
    const ferryLine = w.createTransitLine({
      civId: civ.id,
      mode: 'ferry',
      from: { x: 10, y: 25 },
      to: { x: 16, y: 25 },
    })!;
    expect(ferryLine.path!.length).toBe(7);
    expect(ferryLine.path!.every((p) => p.y === 25 && p.x >= 10 && p.x <= 16)).toBe(true);

    // D. bus through elevated highway (highway_ramp + elevatedDeck highway + highway_interchange) and road tunnel (structure=none interior)
    w.tiles[35][10].structure = 'transit_depot';
    w.tiles[35][11].structure = 'road';
    w.tiles[35][12].structure = 'highway_ramp';
    w.tiles[35][13].structure = 'none';
    w.tiles[35][13].elevatedDeck = { kind: 'highway', roadDir: 2 };
    w.tiles[35][14].structure = 'highway_interchange';
    w.tiles[35][15].structure = 'highway_ramp';
    w.tiles[35][16].structure = 'road';
    for (let x = 17; x <= 19; x++) {
      w.tiles[35][x].elevation = 3;
      w.tiles[35][x].terrain = 'mountain';
      w.tiles[35][x].structure = 'none';
      w.tiles[35][x].isTunnel = true;
      w.tiles[35][x].tunnelTube = {
        kind: 'road',
        axis: 'EW',
        ownerCivId: civ.id,
        isPortal: x !== 18,
        groupId: 79,
      };
    }
    w.tiles[35][20].structure = 'road';
    w.tiles[35][21].structure = 'town_hall';

    const busLine = w.createTransitLine({
      civId: civ.id,
      mode: 'bus',
      from: { x: 10, y: 35 },
      to: { x: 21, y: 35 },
    })!;
    expect(busLine.path!.length).toBe(12);
    expect(busLine.path!.every((p) => p.y === 35 && p.x >= 10 && p.x <= 21)).toBe(true);
  });

  it('Finding 3: toSnapshot() deep-clones Tile.curveGeom and Tile.railCurveGeom without aliasing live tiles', () => {
    const w = makeM7CleanArena(3, 10, 45, 10, 45);

    const roadCurve = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: 15, y: 24 },
      end: { x: 31, y: 28 },
      mode: 'curve',
    });
    expect(roadCurve.valid).toBe(true);
    w.applyCorridorPlan(roadCurve, { tool: 'civ_road' });

    const railCurve = planCorridorDrag(w, {
      tool: 'civ_rail',
      start: { x: 23, y: 16 },
      end: { x: 24, y: 36 },
      mode: 'curve',
    });
    expect(railCurve.valid).toBe(true);
    w.applyCorridorPlan(railCurve, { tool: 'civ_rail' });

    let crossedTile = null as (typeof w.tiles)[number][number] | null;
    for (let y = 16; y <= 36; y++) {
      for (let x = 15; x <= 32; x++) {
        const t = w.tiles[y][x];
        if (t.curveGeom && t.railCurveGeom) {
          crossedTile = t;
          break;
        }
      }
      if (crossedTile) break;
    }
    expect(crossedTile).not.toBeNull();
    const target = crossedTile!;
    const origRoadCtrl0 = target.curveGeom!.ctrlPt[0];
    const origRoadIn0 = target.curveGeom!.inPt[0];
    const origRailCtrl0 = target.railCurveGeom!.ctrlPt[0];
    const origRailOut1 = target.railCurveGeom!.outPt[1];

    const snap = w.toSnapshot();
    const snapTile = snap.tiles[target.y][target.x];
    expect(snapTile.curveGeom).not.toBe(target.curveGeom);
    expect(snapTile.railCurveGeom).not.toBe(target.railCurveGeom);

    target.curveGeom!.ctrlPt[0] = 999;
    target.curveGeom!.inPt[0] = 888;
    target.curveGeom!.curvature = 12345;
    target.railCurveGeom!.ctrlPt[0] = 777;
    target.railCurveGeom!.outPt[1] = 666;
    target.railCurveGeom!.curvature = 54321;

    expect(snapTile.curveGeom!.ctrlPt[0]).toBe(origRoadCtrl0);
    expect(snapTile.curveGeom!.inPt[0]).toBe(origRoadIn0);
    expect(snapTile.curveGeom!.curvature).not.toBe(12345);
    expect(snapTile.railCurveGeom!.ctrlPt[0]).toBe(origRailCtrl0);
    expect(snapTile.railCurveGeom!.outPt[1]).toBe(origRailOut1);
    expect(snapTile.railCurveGeom!.curvature).not.toBe(54321);
  });

  it('Finding 4: touchesElRail covers Manhattan radius <= 3 and immediately resyncs el_rail ramps on diagonal branch bulldoze in 1 tick', () => {
    const w = makeM7CleanArena(3, 15, 35, 15, 30);

    for (let x = 20; x <= 25; x++) {
      const t = w.tiles[20][x];
      t.structure = 'none';
      t.elevatedDeck = { kind: 'el_rail', roadDir: 2 };
      w.markTileDirty(x, 20);
    }
    w.tiles[20][26].structure = 'rail_track';
    w.markTileDirty(26, 20);
    w.tiles[20][27].structure = 'rail_track';
    w.markTileDirty(27, 20);
    w.tiles[19][26].structure = 'rail_track';
    w.markTileDirty(26, 19);

    expect(touchesElRail(w.tiles, 26, 19)).toBe(true);
    expect(touchesElRail(w.tiles, 27, 19)).toBe(true);
    expect(touchesElRail(w.tiles, 28, 20)).toBe(true);
    expect(touchesElRail(w.tiles, 29, 20)).toBe(false);

    w.stepWorldTick();
    expect(w.tiles[20][25].elevatedDeck?.isRamp).toBe(true);
    expect(w.tiles[20][26].elevatedDeck).toBeUndefined();

    const clearRes = w.applyToolToTiles('smite_clear', [{ x: 26, y: 19 }]);
    expect(clearRes.appliedCount).toBe(1);
    w.stepWorldTick();

    expect(w.tiles[20][25].elevatedDeck?.isRamp).toBeFalsy();
    expect(w.tiles[20][26].elevatedDeck?.kind).toBe('el_rail');
    expect(w.tiles[20][26].elevatedDeck?.isRamp).toBe(true);
    expect(w.tiles[20][27].elevatedDeck?.kind).toBe('el_rail');
    expect(w.tiles[20][27].elevatedDeck?.isRamp).toBe(true);
  });
});

describe('M7-T5 Phase 2 Iteration 2 White-Box Adversarial Hardening (Findings 1–3)', () => {
  it('Finding 1: civ_road guards canal rail_bridge (underCanal) and preserves hasRailCrossing + railCurveGeom on dry-valley rail_bridge', () => {
    const w = makeM7CleanArena(3, 10, 45, 10, 45);

    // 1A. Elevation=1 canal spanned by rail_bridge (underCanal: true)
    for (let x = 14; x <= 26; x++) {
      w.tiles[20][x].structure = 'canal';
      w.tiles[20][x].elevation = 1;
    }
    const canalRail = planCorridorDrag(w, {
      tool: 'civ_rail',
      start: { x: 20, y: 16 },
      end: { x: 20, y: 24 },
      straightLock: true,
      bridgeKind: 'steel_truss',
    });
    expect(canalRail.valid).toBe(true);
    expect(w.applyCorridorPlan(canalRail, { tool: 'civ_rail', bridgeKind: 'steel_truss' }).appliedCount).toBeGreaterThanOrEqual(9);
    const canalBridgeTile = w.tiles[20][20];
    expect(canalBridgeTile.structure).toBe('rail_bridge');
    expect(canalBridgeTile.underCanal).toBe(true);
    expect(isNavigableWater(canalBridgeTile)).toBe(true);

    // Attempt civ_road via applyCorridorPlan & applyToolToTiles across the canal rail_bridge
    const roadAcrossCanal = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: 18, y: 20 },
      end: { x: 22, y: 20 },
      straightLock: true,
    });
    w.applyCorridorPlan(roadAcrossCanal, { tool: 'civ_road', roadStyle: 'street' });
    expect(canalBridgeTile.structure).toBe('rail_bridge');
    expect(canalBridgeTile.underCanal).toBe(true);
    expect(isNavigableWater(canalBridgeTile)).toBe(true);

    expect(w.applyToolToTiles('civ_road', [{ x: 20, y: 20 }]).appliedCount).toBe(0);
    expect(canalBridgeTile.structure).toBe('rail_bridge');
    expect(canalBridgeTile.underCanal).toBe(true);
    expect(isNavigableWater(canalBridgeTile)).toBe(true);

    const toolRes = w.applyToolToTiles('civ_road', [
      { x: 19, y: 20 },
      { x: 20, y: 20 },
      { x: 21, y: 20 },
    ]);
    expect(toolRes.appliedCount).toBe(2);
    expect(canalBridgeTile.structure).toBe('rail_bridge');
    expect(canalBridgeTile.underCanal).toBe(true);
    expect(isNavigableWater(canalBridgeTile)).toBe(true);

    // 1B. Dry-valley rail_bridge (elevation=1 between elevation=2 rims, curved) crossed by applyCorridorPlan(civ_road)
    for (let x = 28; x <= 42; x++) {
      for (let y = 16; y <= 21; y++) w.tiles[y][x].elevation = 2;
      for (let y = 26; y <= 31; y++) w.tiles[y][x].elevation = 2;
    }
    const valleyRail = planCorridorDrag(w, {
      tool: 'civ_rail',
      start: { x: 32, y: 18 },
      control: { x: 38, y: 23 },
      end: { x: 32, y: 28 },
      mode: 'curve',
      bridgeKind: 'steel_truss',
    });
    expect(valleyRail.valid).toBe(true);
    w.applyCorridorPlan(valleyRail, { tool: 'civ_rail', bridgeKind: 'steel_truss' });

    const valleyBridgeCoord = valleyRail.coords.find((c) => w.tiles[c.y][c.x].structure === 'rail_bridge')!;
    expect(valleyBridgeCoord).toBeDefined();
    const valleyBridgeTile = w.tiles[valleyBridgeCoord.y][valleyBridgeCoord.x];
    const origRailCg = getRailCurveGeom(valleyBridgeTile);
    expect(origRailCg).toBeDefined();

    const roadCrossValley = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: valleyBridgeCoord.x - 2, y: valleyBridgeCoord.y },
      end: { x: valleyBridgeCoord.x + 2, y: valleyBridgeCoord.y },
      straightLock: true,
    });
    const valleyCrossRes = w.applyCorridorPlan(roadCrossValley, { tool: 'civ_road', roadStyle: 'street' });
    expect(valleyCrossRes.appliedCount).toBeGreaterThanOrEqual(5);
    expect(valleyBridgeTile.structure).toBe('road');
    expect(valleyBridgeTile.hasRailCrossing).toBe(true);
    expect(valleyBridgeTile.railCurveGeom).toEqual(origRailCg);
  });

  it('Finding 2: restyling a curved road via applyToolToTiles or straight applyCorridorPlan preserves curveGeom', () => {
    const w = makeM7CleanArena(3, 10, 45, 10, 45);
    w.setRoadStyle('cobble');

    const curvePlan = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: 14, y: 20 },
      control: { x: 24, y: 14 },
      end: { x: 34, y: 20 },
      mode: 'curve',
    });
    expect(curvePlan.valid).toBe(true);
    expect(w.applyCorridorPlan(curvePlan, { tool: 'civ_road', roadStyle: 'cobble' }).appliedCount).toBe(curvePlan.coords.length);

    const c1 = curvePlan.coords[2];
    const c2 = curvePlan.coords[Math.max(4, curvePlan.coords.length - 3)];
    const t1 = w.tiles[c1.y][c1.x];
    const t2 = w.tiles[c2.y][c2.x];
    expect(t1.curveGeom).toBeDefined();
    expect(t2.curveGeom).toBeDefined();
    const snap1 = {
      inPt: [...t1.curveGeom!.inPt],
      ctrlPt: [...t1.curveGeom!.ctrlPt],
      outPt: [...t1.curveGeom!.outPt],
    };
    const snap2 = {
      inPt: [...t2.curveGeom!.inPt],
      ctrlPt: [...t2.curveGeom!.ctrlPt],
      outPt: [...t2.curveGeom!.outPt],
    };

    // Restyle t1 via applyToolToTiles('civ_road', ...)
    w.setRoadStyle('street');
    expect(w.applyToolToTiles('civ_road', [c1]).appliedCount).toBe(1);
    expect(t1.roadStyle).toBe('street');
    expect(t1.curveGeom).toBeDefined();
    expect(t1.curveGeom!.inPt).toEqual(snap1.inPt);
    expect(t1.curveGeom!.ctrlPt).toEqual(snap1.ctrlPt);
    expect(t1.curveGeom!.outPt).toEqual(snap1.outPt);

    // Restyle t2 via straight applyCorridorPlan('civ_road', ...)
    const straightRestyle = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: c2.x, y: c2.y - 1 },
      end: { x: c2.x, y: c2.y + 1 },
      straightLock: true,
    });
    expect(w.applyCorridorPlan(straightRestyle, { tool: 'civ_road', roadStyle: 'street' }).appliedCount).toBeGreaterThanOrEqual(1);
    expect(t2.roadStyle).toBe('street');
    expect(t2.curveGeom).toBeDefined();
    expect(t2.curveGeom!.inPt).toEqual(snap2.inPt);
    expect(t2.curveGeom!.ctrlPt).toEqual(snap2.ctrlPt);
    expect(t2.curveGeom!.outPt).toEqual(snap2.outPt);
  });

  it('Finding 3: TransitManager builds elevation>=1 canal ferry spline over rail_bridge && underCanal at tileBaseY(t) + 0.016', () => {
    const w = makeM7CleanArena(3, 10, 35, 10, 35);
    const civ = w.getChosenCiv();

    for (let x = 15; x <= 25; x++) {
      w.tiles[20][x].structure = x === 20 ? 'rail_bridge' : 'canal';
      if (x === 20) {
        w.tiles[20][x].underCanal = true;
        w.tiles[20][x].bridgeKind = 'steel_truss';
      }
      w.tiles[20][x].elevation = 1;
      w.tiles[20][x].ownerCivId = civ.id;
    }
    w.tiles[19][15].structure = 'ferry_terminal';
    w.tiles[19][15].ownerCivId = civ.id;
    w.tiles[19][25].structure = 'ferry_terminal';
    w.tiles[19][25].ownerCivId = civ.id;

    evaluateCitySystems(w);
    const ferryLines = w.transitLines.filter((l) => l.mode === 'ferry');
    expect(ferryLines.length).toBeGreaterThanOrEqual(1);

    w.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);

    const emittedY: number[] = [];
    const emitter: DynamicEmitter = {
      emitVehicle: (id, x, y, z, dx, dy, dz) => {
        if (id === 'ferry') {
          expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
          expect(Number.isFinite(dx) && Number.isFinite(dy) && Number.isFinite(dz)).toBe(true);
          emittedY.push(y);
        }
      },
      emitWake: () => {},
      emitTrailFromPoints: () => {},
      emitLight: () => {},
    };

    const tm = new TransitManager();
    tm.update(w, mesh, 0.016, 5.0, 0, 20, 20, 400, emitter);

    const splines = (tm as unknown as {
      transitSplines: Array<{ line: { mode: string }; spline: { count: number; xs: Float32Array; ys: Float32Array; zs: Float32Array } }>;
    }).transitSplines;
    expect(splines.length).toBeGreaterThanOrEqual(1);

    const expectedY = tileBaseY(w.tiles[20][20]) + 0.016;
    expect(expectedY).toBeGreaterThan(WATER_Y);
    for (const s of splines) {
      if (s.line.mode !== 'ferry') continue;
      for (let i = 0; i < s.spline.count; i++) {
        expect(Number.isFinite(s.spline.xs[i])).toBe(true);
        expect(Number.isFinite(s.spline.ys[i])).toBe(true);
        expect(Number.isFinite(s.spline.zs[i])).toBe(true);
        expect(s.spline.ys[i]).toBeCloseTo(expectedY, 5);
      }
    }
    expect(emittedY.length).toBeGreaterThanOrEqual(1);
    for (const y of emittedY) {
      expect(Math.abs(y - expectedY)).toBeLessThanOrEqual(0.01);
    }
  });
});

describe('M7-T5 Phase 2 Iteration 3 White-Box Adversarial Hardening (Findings 1–3)', () => {
  it('Finding 1: restyling curved bridge & crossing curved rail_bridge via applyToolToTiles("civ_road") preserves curveGeom, railCurveGeom & diagEdges', () => {
    const w = makeM7CleanArena(3, 10, 45, 10, 45);
    // 3-tile wide water channel at x=18..20 (sloping leg of the curve -> bridge tiles have both curveGeom and diagEdges > 0)
    for (let y = 14; y <= 38; y++) {
      for (let x = 18; x <= 20; x++) {
        w.tiles[y][x].elevation = 0;
        w.tiles[y][x].terrain = 'water';
      }
    }

    // 1A. Curved road bridge restyle via applyToolToTiles('civ_road', ...)
    w.setRoadStyle('cobble');
    w.setBridgeKind('stone_arch');
    const roadBridgeCurve = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: 16, y: 20 },
      control: { x: 23, y: 15 },
      end: { x: 30, y: 20 },
      mode: 'curve',
      roadStyle: 'cobble',
      bridgeKind: 'stone_arch',
    });
    expect(roadBridgeCurve.valid).toBe(true);
    expect(
      w.applyCorridorPlan(roadBridgeCurve, {
        tool: 'civ_road',
        roadStyle: 'cobble',
        bridgeKind: 'stone_arch',
      }).appliedCount
    ).toBeGreaterThanOrEqual(roadBridgeCurve.coords.length);

    const curvedBridgeTile = roadBridgeCurve.coords
      .map((c) => w.tiles[c.y][c.x])
      .find((t) => t.structure === 'bridge' && t.curveGeom)!;
    expect(curvedBridgeTile).toBeDefined();
    const origCurve = {
      inPt: [...curvedBridgeTile.curveGeom!.inPt],
      ctrlPt: [...curvedBridgeTile.curveGeom!.ctrlPt],
      outPt: [...curvedBridgeTile.curveGeom!.outPt],
    };
    const origDiag = curvedBridgeTile.diagEdges;

    w.setRoadStyle('street');
    expect(w.applyToolToTiles('civ_road', [{ x: curvedBridgeTile.x, y: curvedBridgeTile.y }]).appliedCount).toBe(1);
    expect(curvedBridgeTile.structure).toBe('bridge');
    expect(curvedBridgeTile.roadStyle).toBe('street');
    expect(curvedBridgeTile.curveGeom).toBeDefined();
    expect(curvedBridgeTile.curveGeom!.inPt).toEqual(origCurve.inPt);
    expect(curvedBridgeTile.curveGeom!.ctrlPt).toEqual(origCurve.ctrlPt);
    expect(curvedBridgeTile.curveGeom!.outPt).toEqual(origCurve.outPt);
    expect(curvedBridgeTile.diagEdges).toBe(origDiag);

    // 1B. Curved elevation=0 rail_bridge crossed via applyToolToTiles('civ_road', ...)
    const railBridgeCurve = planCorridorDrag(w, {
      tool: 'civ_rail',
      start: { x: 16, y: 34 },
      control: { x: 21, y: 29 },
      end: { x: 26, y: 26 },
      mode: 'curve',
      bridgeKind: 'steel_truss',
    });
    expect(railBridgeCurve.valid).toBe(true);
    expect(
      w.applyCorridorPlan(railBridgeCurve, {
        tool: 'civ_rail',
        bridgeKind: 'steel_truss',
      }).appliedCount
    ).toBeGreaterThanOrEqual(railBridgeCurve.coords.length);

    const curvedRailBridgeTile = railBridgeCurve.coords
      .map((c) => w.tiles[c.y][c.x])
      .find((t) => t.structure === 'rail_bridge' && (t.diagEdges ?? 0) > 0 && getRailCurveGeom(t))!;
    expect(curvedRailBridgeTile).toBeDefined();
    const origRailCg = getRailCurveGeom(curvedRailBridgeTile)!;
    const origRailDiag = curvedRailBridgeTile.diagEdges!;

    const crossRes = w.applyToolToTiles('civ_road', [{ x: curvedRailBridgeTile.x, y: curvedRailBridgeTile.y }]);
    expect(crossRes.appliedCount).toBe(1);
    expect(curvedRailBridgeTile.structure).toBe('bridge');
    expect(curvedRailBridgeTile.hasRailCrossing).toBe(true);
    expect(curvedRailBridgeTile.railCurveGeom).toEqual(origRailCg);
    expect((curvedRailBridgeTile.diagEdges ?? 0) & origRailDiag).toBe(origRailDiag);
  });

  it('Finding 2: open-water rail_bridge enforces BRIDGE_KIND_DEFS.shipClearance consistently across maritime, citySystems, supplyChain & TransitManager', () => {
    const w = new WorldState('living_pantheon', 2026);
    w.infiniteMana = true;
    clearArena(w, 1, null);
    for (const c of w.civs) c.autoBuild = false;
    const civ = w.getChosenCiv();
    civ.era = 3;
    for (const c of w.civs) if (c.id !== civ.id) c.isAlive = false;
    for (let y = 10; y <= 40; y++) {
      for (let x = 10; x <= 40; x++) {
        w.tiles[y][x].ownerCivId = civ.id;
      }
    }

    // Bounded open-water strait (x=20..24, y=19..25) so the only channel is across y=22
    for (let y = 19; y <= 25; y++) {
      for (let x = 20; x <= 24; x++) {
        w.tiles[y][x].elevation = 0;
        w.tiles[y][x].terrain = 'water';
      }
    }
    // Ferry terminals on north & south shores along x=22
    setSt(w, 22, 18, 'ferry_terminal', civ.id);
    setSt(w, 22, 26, 'ferry_terminal', civ.id);

    // Supply-chain maritime barge endpoints across the strait: farm(20,17) -> canal(20,18) -> strait(y=19..25) -> canal(20,26) -> road(20,27) -> factory(20,28)
    setSt(w, 20, 18, 'canal', civ.id);
    setSt(w, 20, 17, 'farm', civ.id);
    w.tiles[17][20].powered = true;
    w.tiles[17][20].watered = true;
    w.tiles[17][20].roadConnected = true;

    setSt(w, 20, 26, 'canal', civ.id);
    setSt(w, 20, 27, 'road', civ.id);
    setSt(w, 20, 28, 'factory', civ.id);
    w.tiles[28][20].powered = true;
    w.tiles[28][20].watered = true;
    w.tiles[28][20].roadConnected = true;

    // Rail approaches on shores at x=19 and x=25
    setSt(w, 19, 22, 'rail_track', civ.id);
    setSt(w, 25, 22, 'rail_track', civ.id);

    const spanGroupId = w.nextId();
    const setRailSpanKind = (kind: 'wooden_trestle' | 'causeway' | 'steel_truss') => {
      for (let x = 20; x <= 24; x++) {
        const t = setSt(w, x, 22, 'rail_bridge', civ.id);
        t.elevation = 0;
        t.terrain = 'water';
        t.bridgeKind = kind;
        t.bridgeGroupId = spanGroupId;
        t.roadDir = 2;
      }
      w.markAllRenderDirty();
    };

    for (const blockedKind of ['wooden_trestle', 'causeway'] as const) {
      setRailSpanKind(blockedKind);
      expect(isNavigableWater(w.tiles[22][22])).toBe(false);
      evaluateCitySystems(w);
      expect(w.transitLines.filter((l) => l.mode === 'ferry')).toHaveLength(0);
      const scBlocked = evaluateSpatialSupplyChain(w, civ);
      expect(scBlocked.rawToFactoryReachPct).toBe(0);
    }

    setRailSpanKind('steel_truss');
    expect(isNavigableWater(w.tiles[22][22])).toBe(true);
    evaluateCitySystems(w);
    const ferryLines = w.transitLines.filter((l) => l.mode === 'ferry');
    expect(ferryLines.length).toBeGreaterThanOrEqual(1);
    expect(ferryLines.some((l) => l.path?.some((p) => p.x === 22 && p.y === 22))).toBe(true);
    const scOpen = evaluateSpatialSupplyChain(w, civ);
    expect(scOpen.rawToFactoryReachPct).toBe(100);

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    let emittedFerries = 0;
    const emitter: DynamicEmitter = {
      emitVehicle: (id, x, y, z) => {
        if (id === 'ferry') {
          expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
          emittedFerries++;
        }
      },
      emitWake: () => {},
      emitTrailFromPoints: () => {},
      emitLight: () => {},
    };
    const tm = new TransitManager();
    tm.update(w, mesh, 0.016, 5.0, 0, 22, 22, 400, emitter);
    expect(emittedFerries).toBeGreaterThanOrEqual(1);
  });

  it('Finding 3: surface road/rail drags do not destroy or invisibly cross opposite-kind tunnelTube bores', () => {
    const w = makeM7CleanArena(3, 10, 45, 10, 45);

    // 3A. EW rail tunnel through elevation=3 ridge (x=19..23, y=20)
    for (let y = 16; y <= 24; y++) {
      for (let x = 19; x <= 23; x++) {
        w.tiles[y][x].elevation = 3;
        w.tiles[y][x].terrain = 'mountain';
      }
    }
    const railTunnelPlan = planCorridorDrag(w, {
      tool: 'civ_rail',
      start: { x: 17, y: 20 },
      end: { x: 25, y: 20 },
      straightLock: true,
      autoApproveTunnels: true,
    });
    expect(railTunnelPlan.valid).toBe(true);
    expect(railTunnelPlan.tunnelBores.length).toBeGreaterThanOrEqual(1);
    expect(w.applyCorridorPlan(railTunnelPlan, { tool: 'civ_rail', approveTunnel: true }).appliedCount).toBeGreaterThanOrEqual(9);

    const railInterior = w.tiles[20][21];
    expect(railInterior.isTunnel).toBe(true);
    expect(railInterior.tunnelTube?.kind).toBe('rail');
    expect(railInterior.structure).toBe('rail_track');
    const origRailTube = { ...railInterior.tunnelTube! };

    // Drag surface civ_road across the rail tunnel bore via applyCorridorPlan (approveTunnel: false) & applyToolToTiles
    const roadCrossRailTunnel = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: 21, y: 16 },
      end: { x: 21, y: 24 },
      straightLock: true,
    });
    w.applyCorridorPlan(roadCrossRailTunnel, { tool: 'civ_road', approveTunnel: false, roadStyle: 'street' });
    expect(railInterior.tunnelTube).toEqual(origRailTube);
    expect(railInterior.isTunnel).toBe(true);
    expect(railInterior.structure).toBe('rail_track');
    expect(railInterior.hasRailCrossing).toBeFalsy();

    expect(w.applyToolToTiles('civ_road', [{ x: 21, y: 20 }]).appliedCount).toBe(0);
    expect(railInterior.tunnelTube).toEqual(origRailTube);
    expect(railInterior.isTunnel).toBe(true);
    expect(railInterior.structure).toBe('rail_track');
    expect(railInterior.hasRailCrossing).toBeFalsy();

    // 3B. EW road tunnel through elevation=3 ridge (x=31..35, y=30)
    for (let y = 26; y <= 34; y++) {
      for (let x = 31; x <= 35; x++) {
        w.tiles[y][x].elevation = 3;
        w.tiles[y][x].terrain = 'mountain';
      }
    }
    const roadTunnelPlan = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: 29, y: 30 },
      end: { x: 37, y: 30 },
      straightLock: true,
      autoApproveTunnels: true,
    });
    expect(roadTunnelPlan.valid).toBe(true);
    expect(roadTunnelPlan.tunnelBores.length).toBeGreaterThanOrEqual(1);
    expect(
      w.applyCorridorPlan(roadTunnelPlan, { tool: 'civ_road', approveTunnel: true, roadStyle: 'street' }).appliedCount
    ).toBeGreaterThanOrEqual(9);

    const roadInterior = w.tiles[30][33];
    expect(roadInterior.isTunnel).toBe(true);
    expect(roadInterior.tunnelTube?.kind).toBe('road');

    // Drag civ_rail across the road tunnel bore via applyCorridorPlan & applyToolToTiles
    const railCrossRoadTunnel = planCorridorDrag(w, {
      tool: 'civ_rail',
      start: { x: 33, y: 26 },
      end: { x: 33, y: 34 },
      straightLock: true,
    });
    w.applyCorridorPlan(railCrossRoadTunnel, { tool: 'civ_rail', approveTunnel: false });
    expect(roadInterior.tunnelTube?.kind).toBe('road');
    expect(roadInterior.hasRailCrossing).toBeFalsy();
    expect(roadInterior.hasOverpass).toBeFalsy();

    expect(w.applyToolToTiles('civ_rail', [{ x: 33, y: 30 }]).appliedCount).toBe(0);
    expect(roadInterior.tunnelTube?.kind).toBe('road');
    expect(roadInterior.hasRailCrossing).toBeFalsy();
    expect(roadInterior.hasOverpass).toBeFalsy();

    // Same-kind road restyle over road tunnel bore remains allowed
    const builtAs = roadInterior.tunnelTube!.roadStyle;
    const nextStyle = builtAs === 'cobble' ? 'street' : 'cobble';
    w.setRoadStyle(nextStyle);
    expect(w.applyToolToTiles('civ_road', [{ x: 33, y: 30 }]).appliedCount).toBe(1);
    expect(roadInterior.tunnelTube?.kind).toBe('road');
    expect(roadInterior.tunnelTube?.roadStyle).toBe(nextStyle);
  });
});

describe('M7-T5 Phase 2 Iteration 4 White-Box Adversarial Hardening (Findings 1–2)', () => {
  const clearTunnelTestPatch = (w: WorldState, x0: number, x1: number, y0: number, y1: number): void => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = w.tiles[y][x];
        t.tunnelTube = undefined;
        t.isTunnel = undefined;
        t.hasOverpass = undefined;
        t.hasRailCrossing = undefined;
        t.roadStyle = undefined;
        t.roadDir = undefined;
        t.diagEdges = undefined;
        t.curveGeom = undefined;
        t.railCurveGeom = undefined;
        t.elevatedDeck = undefined;
        t.bridgeKind = undefined;
        t.bridgeGroupId = undefined;
        t.underCanal = undefined;
      }
    }
  };

  it('Finding 1: curved corridor restyle (tree_avenue and highway) over existing road tunnel bore preserves tunnelTube, isTunnel, falsy hasOverpass, and clean undo/redo', () => {
    const w = makeM7CleanArena(3, 18, 42, 20, 40);
    clearTunnelTestPatch(w, 18, 42, 20, 40);

    for (let y = 26; y <= 34; y++) {
      for (let x = 28; x <= 32; x++) {
        w.tiles[y][x].elevation = 3;
        w.tiles[y][x].terrain = 'mountain';
      }
    }

    const borePlan = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: 26, y: 30 },
      end: { x: 34, y: 30 },
      straightLock: true,
      roadStyle: 'street',
      autoApproveTunnels: true,
    });
    expect(borePlan.valid).toBe(true);
    expect(borePlan.tunnelBores.length).toBe(1);
    expect(
      w.applyCorridorPlan(borePlan, { tool: 'civ_road', approveTunnel: true, roadStyle: 'street' }).appliedCount
    ).toBeGreaterThanOrEqual(9);

    const westPortal = w.tiles[30][27];
    const interior28 = w.tiles[30][28];
    const interior29 = w.tiles[30][29];
    const eastPortal = w.tiles[30][33];
    expect(westPortal.isTunnel).toBe(true);
    expect(westPortal.tunnelTube?.kind).toBe('road');
    expect(westPortal.tunnelTube?.isPortal).toBe(true);
    expect(westPortal.tunnelTube?.roadStyle).toBe('street');
    expect(interior28.isTunnel).toBe(true);
    expect(interior28.tunnelTube?.kind).toBe('road');
    expect(interior28.tunnelTube?.isPortal).toBe(false);
    expect(eastPortal.tunnelTube?.isPortal).toBe(true);
    const origGroupId = westPortal.tunnelTube!.groupId;

    // 1. Curved 'tree_avenue' drag across portal (27,30) and interior (28..30,30) with approveTunnel: false
    const treeCurve = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: 27, y: 27 },
      control: { x: 27, y: 30 },
      end: { x: 31, y: 30 },
      mode: 'curve',
      roadStyle: 'tree_avenue',
    });
    expect(treeCurve.valid).toBe(true);
    const treeTouchedBoreTiles = treeCurve.coords
      .filter((c) => c.y === 30 && c.x >= 27 && c.x <= 32)
      .map((c) => w.tiles[c.y][c.x]);
    expect(treeTouchedBoreTiles.length).toBeGreaterThanOrEqual(3);

    expect(
      w.applyCorridorPlan(treeCurve, { tool: 'civ_road', approveTunnel: false, roadStyle: 'tree_avenue' }).appliedCount
    ).toBeGreaterThanOrEqual(treeCurve.coords.length);

    for (const bt of treeTouchedBoreTiles) {
      expect(bt.isTunnel).toBe(true);
      expect(bt.tunnelTube?.kind).toBe('road');
      expect(bt.tunnelTube?.groupId).toBe(origGroupId);
      expect(bt.tunnelTube?.roadStyle).toBe('tree_avenue');
      expect(bt.hasOverpass).toBeFalsy();
    }
    expect(westPortal.tunnelTube?.isPortal).toBe(true);
    expect(interior28.tunnelTube?.isPortal).toBe(false);
    expect(interior29.tunnelTube?.isPortal).toBe(false);

    // 2. Curved 'highway' drag across portal (27,30) and interior with approveTunnel: false
    const hwyCurve = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: 27, y: 33 },
      control: { x: 27, y: 30 },
      end: { x: 31, y: 30 },
      mode: 'curve',
      roadStyle: 'highway',
    });
    expect(hwyCurve.valid).toBe(true);
    const hwyTouchedBoreTiles = hwyCurve.coords
      .filter((c) => c.y === 30 && c.x >= 27 && c.x <= 32)
      .map((c) => w.tiles[c.y][c.x]);
    expect(hwyTouchedBoreTiles.length).toBeGreaterThanOrEqual(3);

    expect(
      w.applyCorridorPlan(hwyCurve, { tool: 'civ_road', approveTunnel: false, roadStyle: 'highway' }).appliedCount
    ).toBeGreaterThanOrEqual(hwyCurve.coords.length);

    for (const bt of hwyTouchedBoreTiles) {
      expect(bt.isTunnel).toBe(true);
      expect(bt.tunnelTube?.kind).toBe('road');
      expect(bt.tunnelTube?.groupId).toBe(origGroupId);
      expect(bt.tunnelTube?.roadStyle).toBe('highway');
      expect(bt.hasOverpass).toBeFalsy();
    }
    expect(westPortal.tunnelTube?.isPortal).toBe(true);
    expect(westPortal.hasOverpass).toBeFalsy();
    expect(eastPortal.tunnelTube?.roadStyle).toBe('street');

    // 3. Clean undo() / redo() across both corridor restyles
    expect(w.undo().restored).toBe(true);
    for (const bt of treeTouchedBoreTiles) {
      expect(bt.isTunnel).toBe(true);
      expect(bt.tunnelTube?.kind).toBe('road');
      expect(bt.tunnelTube?.roadStyle).toBe('tree_avenue');
      expect(bt.hasOverpass).toBeFalsy();
    }
    expect(w.undo().restored).toBe(true);
    for (let x = 27; x <= 33; x++) {
      expect(w.tiles[30][x].isTunnel).toBe(true);
      expect(w.tiles[30][x].tunnelTube?.kind).toBe('road');
      expect(w.tiles[30][x].tunnelTube?.roadStyle).toBe('street');
      expect(w.tiles[30][x].hasOverpass).toBeFalsy();
    }

    expect(w.redo().restored).toBe(true);
    expect(w.redo().restored).toBe(true);
    for (const bt of hwyTouchedBoreTiles) {
      expect(bt.isTunnel).toBe(true);
      expect(bt.tunnelTube?.kind).toBe('road');
      expect(bt.tunnelTube?.groupId).toBe(origGroupId);
      expect(bt.tunnelTube?.roadStyle).toBe('highway');
      expect(bt.hasOverpass).toBeFalsy();
    }
  });

  it('Finding 2: approved tunnel bores do not absorb existing opposite-kind surface mountain road/rail or portal intersections', () => {
    const w = makeM7CleanArena(3, 14, 58, 16, 44);
    clearTunnelTestPatch(w, 14, 58, 16, 44);

    const buildTileRoads = (tx: number, ty: number) => {
      w.markAllRenderDirty();
      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
      const ctx = ctxFor(w, mesh, Math.floor(tx / 16), Math.floor(ty / 16));
      ctx.x0 = tx;
      ctx.x1 = tx + 1;
      ctx.y0 = ty;
      ctx.y1 = ty + 1;
      buildRoadsChunk(ctx);
      return ctx.batches;
    };

    // 2A. NS surface mountain road (elevation=3) crossed by EW civ_rail (approveTunnel: true)
    for (let y = 18; y <= 26; y++) {
      for (let x = 18; x <= 22; x++) {
        w.tiles[y][x].elevation = 3;
        w.tiles[y][x].terrain = 'mountain';
      }
    }
    const mtnRoad = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: 20, y: 18 },
      end: { x: 20, y: 26 },
      straightLock: true,
      roadStyle: 'street',
    });
    expect(w.applyCorridorPlan(mtnRoad, { tool: 'civ_road', approveTunnel: false, roadStyle: 'street' }).appliedCount).toBe(9);
    const roadCrossTile = w.tiles[22][20];
    expect(roadCrossTile.structure).toBe('road');
    expect(roadCrossTile.isTunnel).toBeFalsy();

    const railOverRoad = planCorridorDrag(w, {
      tool: 'civ_rail',
      start: { x: 16, y: 22 },
      end: { x: 24, y: 22 },
      straightLock: true,
      autoApproveTunnels: true,
    });
    expect(railOverRoad.tunnelBores.length).toBe(1);
    expect(w.applyCorridorPlan(railOverRoad, { tool: 'civ_rail', approveTunnel: true }).appliedCount).toBeGreaterThanOrEqual(9);

    expect(roadCrossTile.structure).toBe('road');
    expect(roadCrossTile.isTunnel).toBeFalsy();
    expect(roadCrossTile.tunnelTube).toBeUndefined();
    expect(roadCrossTile.hasRailCrossing).toBe(true);
    const batchesA = buildTileRoads(20, 22);
    expect(batchesA.ground.pos.length).toBeGreaterThan(0);
    expect(batchesA.metal.pos.length).toBeGreaterThan(0);

    // 2B. NS surface mountain rail_track (elevation=3) crossed by EW civ_road (approveTunnel: true)
    for (let y = 18; y <= 26; y++) {
      for (let x = 36; x <= 40; x++) {
        w.tiles[y][x].elevation = 3;
        w.tiles[y][x].terrain = 'mountain';
      }
    }
    const mtnRail = planCorridorDrag(w, {
      tool: 'civ_rail',
      start: { x: 38, y: 18 },
      end: { x: 38, y: 26 },
      straightLock: true,
    });
    expect(w.applyCorridorPlan(mtnRail, { tool: 'civ_rail', approveTunnel: false }).appliedCount).toBe(9);
    const railCrossTile = w.tiles[22][38];
    expect(railCrossTile.structure).toBe('rail_track');
    expect(railCrossTile.isTunnel).toBeFalsy();

    const roadOverRail = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: 34, y: 22 },
      end: { x: 42, y: 22 },
      straightLock: true,
      roadStyle: 'street',
      autoApproveTunnels: true,
    });
    expect(roadOverRail.tunnelBores.length).toBe(1);
    expect(
      w.applyCorridorPlan(roadOverRail, { tool: 'civ_road', approveTunnel: true, roadStyle: 'street' }).appliedCount
    ).toBeGreaterThanOrEqual(9);

    expect(railCrossTile.structure).toBe('road');
    expect(railCrossTile.isTunnel).toBeFalsy();
    expect(railCrossTile.tunnelTube).toBeUndefined();
    expect(railCrossTile.hasRailCrossing).toBe(true);
    const batchesB = buildTileRoads(38, 22);
    expect(batchesB.ground.pos.length).toBeGreaterThan(0);
    expect(batchesB.metal.pos.length).toBeGreaterThan(0);

    // 2C. Portal-on-crossing: civ_rail bore entry on perpendicular elevation=2 road + civ_road bore entry on rail_track
    for (let y = 33; y <= 41; y++) {
      w.tiles[y][19].elevation = 2;
      w.tiles[y][23].elevation = 2;
      for (let x = 20; x <= 22; x++) {
        w.tiles[y][x].elevation = 3;
        w.tiles[y][x].terrain = 'mountain';
      }
    }
    const perpRoad = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: 19, y: 33 },
      end: { x: 19, y: 41 },
      straightLock: true,
      roadStyle: 'street',
    });
    expect(w.applyCorridorPlan(perpRoad, { tool: 'civ_road', approveTunnel: false, roadStyle: 'street' }).appliedCount).toBe(9);

    const railPortalHit = planCorridorDrag(w, {
      tool: 'civ_rail',
      start: { x: 18, y: 37 },
      end: { x: 24, y: 37 },
      straightLock: true,
      autoApproveTunnels: true,
    });
    expect(railPortalHit.tunnelBores.length).toBe(1);
    expect(railPortalHit.tunnelBores[0].entry).toEqual({ x: 19, y: 37 });
    expect(w.applyCorridorPlan(railPortalHit, { tool: 'civ_rail', approveTunnel: true }).appliedCount).toBeGreaterThanOrEqual(7);

    const entryTile = w.tiles[37][19];
    expect(entryTile.structure).toBe('road');
    expect(entryTile.tunnelTube?.kind).toBe('rail');
    expect(entryTile.tunnelTube?.isPortal).toBe(true);
    expect(entryTile.hasRailCrossing).toBe(true);
    const exitOnlyBatches = buildTileRoads(23, 37);
    const batchesC = buildTileRoads(19, 37);
    expect(batchesC.ground.pos.length).toBeGreaterThan(exitOnlyBatches.ground.pos.length);
    expect(batchesC.metal.pos.length).toBeGreaterThan(0);

    // Symmetrically: civ_road bore whose entry lands on perpendicular elevation=2 rail_track emits both portal & rail crossing
    for (let y = 33; y <= 41; y++) {
      w.tiles[y][35].elevation = 2;
      w.tiles[y][39].elevation = 2;
      for (let x = 36; x <= 38; x++) {
        w.tiles[y][x].elevation = 3;
        w.tiles[y][x].terrain = 'mountain';
      }
    }
    const perpRail = planCorridorDrag(w, {
      tool: 'civ_rail',
      start: { x: 35, y: 33 },
      end: { x: 35, y: 41 },
      straightLock: true,
    });
    expect(w.applyCorridorPlan(perpRail, { tool: 'civ_rail', approveTunnel: false }).appliedCount).toBe(9);
    const roadPortalHit = planCorridorDrag(w, {
      tool: 'civ_road',
      start: { x: 34, y: 37 },
      end: { x: 40, y: 37 },
      straightLock: true,
      roadStyle: 'street',
      autoApproveTunnels: true,
    });
    expect(roadPortalHit.tunnelBores.length).toBe(1);
    expect(
      w.applyCorridorPlan(roadPortalHit, { tool: 'civ_road', approveTunnel: true, roadStyle: 'street' }).appliedCount
    ).toBeGreaterThanOrEqual(7);
    const roadEntryTile = w.tiles[37][35];
    expect(roadEntryTile.structure).toBe('road');
    expect(roadEntryTile.tunnelTube?.kind).toBe('road');
    expect(roadEntryTile.tunnelTube?.isPortal).toBe(true);
    expect(roadEntryTile.hasRailCrossing).toBe(true);
    const batchesCRoad = buildTileRoads(35, 37);
    expect(batchesCRoad.ground.pos.length).toBeGreaterThan(0);
    expect(batchesCRoad.metal.pos.length).toBeGreaterThan(0);

    // 2D. civ_highway bore (applyCorridorInner approvedBores + partnerBore) over surface mountain rail_track
    for (let y = 18; y <= 26; y++) {
      for (let x = 50; x <= 54; x++) {
        w.tiles[y][x].elevation = 3;
        w.tiles[y][x].terrain = 'mountain';
      }
    }
    w.tiles[22][52].structure = 'rail_track';
    const hwyPlanMainBlocked = planCorridorDrag(w, {
      tool: 'civ_highway',
      start: { x: 48, y: 22 },
      end: { x: 56, y: 22 },
      straightLock: true,
      autoApproveTunnels: true,
    });
    hwyPlanMainBlocked.tunnelBores = [
      {
        entry: { x: 49, y: 22 },
        interior: [
          { x: 50, y: 22 },
          { x: 51, y: 22 },
          { x: 52, y: 22 },
          { x: 53, y: 22 },
          { x: 54, y: 22 },
        ],
        exit: { x: 55, y: 22 },
        axis: 'EW',
      },
    ];
    w.applyCorridorPlan(hwyPlanMainBlocked, { tool: 'civ_highway', approveTunnel: true });
    expect(w.tiles[22][52].tunnelTube).toBeUndefined();
    expect(w.tiles[22][52].isTunnel).toBeFalsy();
    expect(w.tiles[22][52].structure).toBe('rail_track');

    // Clear main lane y=22, put rail_track on partner lane (52, 23): main bore builds, partnerBore is rejected
    w.tiles[22][52].structure = 'none';
    w.tiles[23][52].structure = 'rail_track';
    w.applyCorridorPlan(hwyPlanMainBlocked, { tool: 'civ_highway', approveTunnel: true });
    expect(w.tiles[22][52].tunnelTube?.kind).toBe('road');
    expect(w.tiles[23][52].tunnelTube).toBeUndefined();
    expect(w.tiles[23][52].isTunnel).toBeFalsy();
    expect(w.tiles[23][52].structure).toBe('rail_track');
  });
});
