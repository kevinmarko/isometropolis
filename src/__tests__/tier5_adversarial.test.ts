import { describe, expect, it } from 'vitest';
import { SoundEngine } from '../audio.ts';
import { renderMinimap } from '../render/minimap.ts';
import { computeRouteQueryLinks } from '../render/routeQuery.ts';
import { renderWorld } from '../render/sprites.ts';
import { evaluateCitySystems, getRushHourPhase } from '../sim/citySystems.ts';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { findCargoShipTargets } from '../sim/maritime.ts';
import {
  DEITY_SWITCH_COOLDOWN_TICKS,
  DEITY_SWITCH_FAITH_COST,
} from '../sim/pantheon.ts';
import { evaluateCrossCivLabor } from '../sim/regional.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { handleStructureDefeatedInCombat } from '../sim/warfare.ts';
import {
  MAP_SIZE,
  TILE_H,
  TILE_W,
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
  era: 1 | 2 | 3 | 4 | 5 = 3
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
    const world = new WorldState('living_pantheon', 2026);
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
    const world = new WorldState('living_pantheon', 2026);
    clearArena(world, 1, null);
    for (const c of world.civs) if (c.id !== 1) c.isAlive = false;
    const civ1 = world.civs[0];
    civ1.era = 3;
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
    const world = new WorldState('living_pantheon', 2026);
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.era = 3;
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
    const world = new WorldState('living_pantheon', 2026);
    world.infiniteMana = true;
    world.getChosenCiv().era = 3;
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
    const world = new WorldState('living_pantheon', 2026);
    world.infiniteMana = true;
    clearArena(world, 0, null);
    const civ1 = world.civs[0];
    const civ2 = world.civs[1];
    world.civs[2].isAlive = false;
    civ1.era = 3;
    civ2.era = 3;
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
    const world = new WorldState('living_pantheon', 2026);
    world.infiniteMana = true;
    clearArena(world, 1, 1);
    const civ1 = world.civs[0];
    civ1.era = 4;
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
    const world = new WorldState('living_pantheon', 2026);
    world.infiniteMana = true;
    clearArena(world, 1, null);
    const civ1 = world.civs[0];
    const civ2 = world.civs[1];
    world.civs[2].isAlive = false;
    civ1.era = 3;
    civ2.era = 3;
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
    const world = new WorldState('living_pantheon', 2026);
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
    const world = new WorldState('living_pantheon', 2026);
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.era = 3;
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
    const world = new WorldState('living_pantheon', 2026);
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
    const world = new WorldState('living_pantheon', 2026);
    world.infiniteMana = true;
    clearArena(world, 1, 1);
    const civ1 = world.civs[0];
    const civ2 = world.civs[1];
    civ1.era = 5;
    civ2.era = 5;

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
    const world = new WorldState('living_pantheon', 2026);
    world.infiniteMana = true;
    const civ = world.getChosenCiv();
    civ.era = 5;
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
    const world = new WorldState('living_pantheon', 2026);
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
    const world = new WorldState('living_pantheon', 2026);
    world.infiniteMana = true;
    clearArena(world, 1, 1);
    const civ = world.getChosenCiv();
    civ.era = 3;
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
    const world = new WorldState('living_pantheon', 2026);
    clearArena(world, 1, null);
    const civ = world.civs[0];
    world.civs[1].isAlive = false;
    world.civs[2].isAlive = false;
    civ.autoBuild = false;
    civ.era = 4;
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
    const world = new WorldState('living_pantheon', 2026);
    const chosen = world.getChosenCiv();
    chosen.era = 5;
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
      t.structureEra = 5;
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
        era: 5,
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
    const world = new WorldState('living_pantheon', 2026);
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
      const world = new WorldState('living_pantheon', 2026);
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
