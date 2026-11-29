import { beforeAll, describe, expect, it } from 'vitest';
import { SoundEngine } from '../audio.ts';
import {
  drawSnowRoofOverlay,
  drawMiniTree,
  makeLotProjector,
  type ArchLotContext,
} from '../render/architecture/archPrimitives.ts';
import { renderCommercialArchitecture } from '../render/architecture/commercialArch.ts';
import { renderIndustrialArchitecture } from '../render/architecture/industrialArch.ts';
import {
  renderCanalLot,
  renderCargoSeaportLot,
  renderDrawbridgeLot,
  renderFerryTerminalLot,
  renderLandmarkFaithDefenseArchitecture,
} from '../render/architecture/landmarksArch.ts';
import { renderResidentialArchitecture } from '../render/architecture/residentialArch.ts';
import {
  drawBuildingTechAndSignage,
  drawMultiTileLotMicroProps,
  getRoadFacingInfo,
} from '../render/buildingDetails.ts';
import { tileToWorld } from '../render/isoMath.ts';
import {
  canInspectRoutesOnTile,
  computeRouteQueryLinks,
  drawRouteQueryOverlay,
} from '../render/routeQuery.ts';
import {
  drawContinuousTransitAndPedestrians,
  drawRoadCurvesAndSpecialInfra,
  drawUrbanLotApronAndPocketInfill,
} from '../render/urbanFabric.ts';
import { evaluateCitySystems, getRushHourPhase, jobsProvidedBy } from '../sim/citySystems.ts';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import {
  DEITY_ASPECT_DEFS,
  DEITY_ASPECT_ORDER,
  MEGA_WONDER_DEFS,
  MEGA_WONDER_ORDER,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  getFixedMultiTileDims,
  getLandmarkUnlockStatus,
  getStructureServiceRadius,
  isMegaWonder,
} from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  computeSeaportExportReport,
  isNavigableWater,
  isRoadPassable,
} from '../sim/maritime.ts';
import {
  STREET_FESTIVAL_DURATION_TICKS,
  getDeityModifiers,
  getMegaWonderUnlockStatus,
} from '../sim/pantheon.ts';
import {
  evaluateMilestoneDilemma,
  isNonHostileRelation,
  scanBorderConnections,
} from '../sim/regional.ts';
import { getNightModifiers, getSeasonalModifiers } from '../sim/seasons.ts';
import { handleStructureDefeatedInCombat } from '../sim/warfare.ts';
import {
  MAP_SIZE,
  TILE_H,
  TILE_W,
  type DeityAspectId,
  type MapPreset,
  type RoadStyle,
  type Season,
  type StructureType,
  type TerrainType,
  type Tile,
  type ToolId,
  type WorldSnapshot,
} from '../types.ts';

// ---------------------------------------------------------------------------
// Deterministic Snapshot Cache & Opaque-Box Arena Helpers
// ---------------------------------------------------------------------------

const SNAP_CACHE = new Map<string, WorldSnapshot>();

function createIsolatedWorld(preset: MapPreset = 'living_pantheon', seed = 2026): WorldState {
  const key = `${preset}:${seed}`;
  let snap = SNAP_CACHE.get(key);
  if (!snap) {
    const base = new WorldState(preset, seed);
    snap = base.toSnapshot();
    SNAP_CACHE.set(key, snap);
  }
  const w = new WorldState(preset, seed, true);
  w.restoreFromSnapshot(snap, true);
  for (const c of w.civs) c.autoBuild = false;
  return w;
}

beforeAll(() => {
  for (const preset of ['living_pantheon', 'archipelago_realms', 'twin_continents', 'volcanic_caldera'] as const) {
    createIsolatedWorld(preset, 2026);
  }
}, 30_000);

function clearRectArena(
  world: WorldState,
  ox: number,
  oy: number,
  w: number,
  h: number,
  ownerCivId: number | null = 1,
  elevation: 0 | 1 | 2 | 3 | 4 = 1,
  terrain: TerrainType = 'grass',
  moisture = 25
): void {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[oy + dy]?.[ox + dx];
      if (!t) continue;
      t.elevation = elevation;
      t.terrain = terrain;
      t.moisture = moisture;
      t.fertility = 60;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = ownerCivId;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
      t.structureEra = 1;
      t.level = 1;
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.roadStyle = undefined;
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
      t.roadConnected = false;
      t.powered = false;
      t.watered = false;
      t.missingUtility = 'none';
      t.transitCoverage = 0;
      t.fireCoverage = false;
      t.safetyCoverage = false;
      t.sanitationCoverage = false;
      t.transferHub = false;
    }
  }
}

function clearFullMap(
  world: WorldState,
  ownerCivId: number | null = null,
  elevation: 0 | 1 | 2 = 1,
  terrain: TerrainType = 'grass',
  moisture = 25
): void {
  clearRectArena(world, 0, 0, MAP_SIZE, MAP_SIZE, ownerCivId, elevation, terrain, moisture);
}

function carveWaterChannel(world: WorldState, ox: number, oy: number, w: number, h: number): void {
  clearRectArena(world, ox, oy, w, h, null, 0, 'water', 100);
}

function setStruct(
  world: WorldState,
  x: number,
  y: number,
  st: StructureType,
  civId: number | null = 1,
  era: 1 | 2 | 3 = 2
): Tile {
  const t = world.tiles[y][x];
  const def = STRUCTURE_DEFS[st];
  t.ownerCivId = civId;
  t.structure = st;
  t.structureEra = era;
  t.level = 1;
  t.maxHp = def.maxHp;
  t.hp = def.maxHp;
  t.buildProgress = 100;
  t.zone = 'none';
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  if (st === 'aqueduct') t.waterPipe = true;
  if (st === 'metro_station') t.subwayTunnel = true;
  return t;
}

function seedStockpiles(
  world: WorldState,
  civId = 1,
  amounts = { food: 500, wood: 500, stone: 500, gold: 500, knowledge: 800, faith: 500 }
): void {
  const civ = world.getCiv(civId);
  if (civ) {
    civ.food = amounts.food;
    civ.wood = amounts.wood;
    civ.stone = amounts.stone;
    civ.gold = amounts.gold;
    civ.knowledge = amounts.knowledge;
  }
  world.faith = amounts.faith;
}

function placeCompletedRoad(
  world: WorldState,
  coords: Array<{ x: number; y: number }>,
  civId = 1,
  style: RoadStyle = 'street',
  waterPipe = false
): void {
  const prevChosen = world.chosenCivId;
  world.chosenCivId = civId;
  const prevStyle = world.activeRoadStyle;
  world.activeRoadStyle = style;
  for (const c of coords) {
    const t = world.tiles[c.y]?.[c.x];
    if (!t) continue;
    setStruct(world, c.x, c.y, t.elevation === 0 ? 'bridge' : 'road', civId, 3);
    t.roadStyle = style;
    if (waterPipe) t.waterPipe = true;
  }
  world.activeRoadStyle = prevStyle;
  world.chosenCivId = prevChosen;
}

interface MockCanvasMetrics {
  ctx: CanvasRenderingContext2D;
  fillCalls: number;
  strokeCalls: number;
  gradientCalls: number;
  saveDepth: number;
  nonFiniteArgs: string[];
  fillStyles: string[];
}

function createMockCtx(): MockCanvasMetrics {
  const state: MockCanvasMetrics = {
    ctx: null as unknown as CanvasRenderingContext2D,
    fillCalls: 0,
    strokeCalls: 0,
    gradientCalls: 0,
    saveDepth: 0,
    nonFiniteArgs: [],
    fillStyles: [],
  };

  let curFill: unknown = '#000000';
  let curStroke: unknown = '#000000';

  const checkArgs = (fn: string, vals: number[]) => {
    for (let i = 0; i < vals.length; i++) {
      if (!Number.isFinite(vals[i])) {
        state.nonFiniteArgs.push(`${fn}[${i}]=${vals[i]}`);
      }
    }
  };

  const makeGrad = () => {
    state.gradientCalls++;
    return { addColorStop: () => {} };
  };

  const stub: Record<string, unknown> = {
    canvas: { width: 1280, height: 720 },
    get fillStyle() {
      return curFill;
    },
    set fillStyle(v: unknown) {
      curFill = v;
      if (typeof v === 'string') state.fillStyles.push(v);
    },
    get strokeStyle() {
      return curStroke;
    },
    set strokeStyle(v: unknown) {
      curStroke = v;
    },
    lineWidth: 1,
    lineDashOffset: 0,
    globalAlpha: 1,
    font: '10px sans-serif',
    textAlign: 'left',
    save: () => {
      state.saveDepth++;
    },
    restore: () => {
      state.saveDepth--;
    },
    beginPath: () => {},
    closePath: () => {},
    moveTo: (x: number, y: number) => checkArgs('moveTo', [x, y]),
    lineTo: (x: number, y: number) => checkArgs('lineTo', [x, y]),
    quadraticCurveTo: (cpx: number, cpy: number, x: number, y: number) =>
      checkArgs('quadraticCurveTo', [cpx, cpy, x, y]),
    arc: (x: number, y: number, r: number, sa: number, ea: number) => {
      checkArgs('arc', [x, y, r, sa, ea]);
      if (r < 0) state.nonFiniteArgs.push(`arc.r=${r}`);
    },
    ellipse: (x: number, y: number, rx: number, ry: number, rot: number, sa: number, ea: number) => {
      checkArgs('ellipse', [x, y, rx, ry, rot, sa, ea]);
      if (rx < 0 || ry < 0) state.nonFiniteArgs.push(`ellipse.r=${rx},${ry}`);
    },
    roundRect: (x: number, y: number, w: number, h: number) => checkArgs('roundRect', [x, y, w, h]),
    fill: () => {
      state.fillCalls++;
    },
    stroke: () => {
      state.strokeCalls++;
    },
    fillRect: (x: number, y: number, w: number, h: number) => {
      checkArgs('fillRect', [x, y, w, h]);
      state.fillCalls++;
    },
    strokeRect: (x: number, y: number, w: number, h: number) => {
      checkArgs('strokeRect', [x, y, w, h]);
      state.strokeCalls++;
    },
    fillText: (_txt: string, x: number, y: number) => {
      checkArgs('fillText', [x, y]);
      state.fillCalls++;
    },
    measureText: (txt: string) => ({ width: txt.length * 6 }),
    translate: (x: number, y: number) => checkArgs('translate', [x, y]),
    rotate: (a: number) => checkArgs('rotate', [a]),
    scale: (x: number, y: number) => checkArgs('scale', [x, y]),
    setLineDash: () => {},
    createLinearGradient: (x0: number, y0: number, x1: number, y1: number) => {
      checkArgs('createLinearGradient', [x0, y0, x1, y1]);
      return makeGrad();
    },
    createRadialGradient: (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) => {
      checkArgs('createRadialGradient', [x0, y0, r0, x1, y1, r1]);
      return makeGrad();
    },
  };

  state.ctx = stub as unknown as CanvasRenderingContext2D;
  return state;
}

function makeArchCtx(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  tile: Tile,
  st: StructureType,
  overrides: Partial<ArchLotContext> = {}
): ArchLotContext {
  const z = overrides.z ?? 1;
  const mw = overrides.mw ?? tile.multiTileSize?.w ?? 1;
  const mh = overrides.mh ?? tile.multiTileSize?.h ?? 1;
  const sx = overrides.sx ?? 640;
  const sy = overrides.sy ?? 360;
  const tileW = TILE_W * z;
  const tileH = TILE_H * z;
  const proj = makeLotProjector(sx, sy, tileW, tileH, mw, mh);
  const nightFactor = overrides.nightFactor ?? getNightModifiers(world.dayTime).nightFactor;
  return {
    ctx,
    st,
    era: tile.structureEra ?? 3,
    level: tile.level ?? 1,
    season: world.season,
    proj,
    mw,
    mh,
    sx,
    sy,
    tileW,
    tileH,
    z,
    nightFactor,
    timeSec: 12.5,
    litWin: nightFactor > 0.25,
    archStyle: 1,
    seed: tile.x * 31 + tile.y * 17 + 7,
    civColor: '#f59e0b',
    civAccent: '#fef08a',
    smokeStrength: 0.4,
    facing: getRoadFacingInfo(world, tile, mw, mh, 0),
    ...overrides,
  };
}

interface NodeFsLike {
  readFileSync(filePath: string, encoding: string): string;
  readdirSync(dirPath: string, opts: { withFileTypes: true }): Array<{ name: string; isDirectory(): boolean }>;
}

const REPO_ROOT_PATH = decodeURIComponent(new URL('../../', import.meta.url).pathname);

async function getNodeFs(): Promise<NodeFsLike> {
  return (await import('node:fs' as string)) as NodeFsLike;
}

async function listTsFiles(dirRel: string): Promise<string[]> {
  const fsMod = await getNodeFs();
  const normDir = dirRel.replace(/\/+$/, '');
  const absDir = `${REPO_ROOT_PATH}${normDir}`;
  const out: string[] = [];
  for (const entry of fsMod.readdirSync(absDir, { withFileTypes: true })) {
    const childRel = `${normDir}/${entry.name}`;
    if (entry.isDirectory()) {
      out.push(...(await listTsFiles(childRel)));
    } else if (entry.name.endsWith('.ts')) {
      out.push(`${REPO_ROOT_PATH}${childRel}`);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tier 1: Isolated Feature Coverage (90 Tests: T1-F01-01 .. T1-F18-05)
// ---------------------------------------------------------------------------

describe('IsoPantheon Expansion E2E — Tier 1: Feature Coverage (90 tests)', () => {
  // === F1: 3D Ghost Previews ===
  it('T1-F01-01: single 1x1 footprint computation', () => {
    const w = createIsolatedWorld();
    const coords = w.computeDragTiles('civ_house', { x: 30, y: 30 }, { x: 30, y: 30 });
    expect(coords).toEqual([{ x: 30, y: 30 }]);
    expect(coords.length).toBe(1);
  });

  it('T1-F01-02: fixed 2x2 monument single-click preview', () => {
    const w = createIsolatedWorld();
    const coords = w.computeDragTiles('civ_stadium', { x: 30, y: 30 }, { x: 30, y: 30 });
    expect(coords.length).toBe(4);
    expect(coords).toEqual(
      expect.arrayContaining([
        { x: 30, y: 30 },
        { x: 31, y: 30 },
        { x: 30, y: 31 },
        { x: 31, y: 31 },
      ])
    );
  });

  it('T1-F01-03: sizable 3x3 & 4x4 drag preview', () => {
    const w = createIsolatedWorld();
    const drag3x3 = w.computeDragTiles('civ_apartment', { x: 30, y: 30 }, { x: 32, y: 32 });
    const drag4x4 = w.computeDragTiles('civ_apartment', { x: 30, y: 30 }, { x: 33, y: 33 });
    expect(drag3x3.length).toBe(9);
    expect(drag4x4.length).toBe(16);
    expect(drag4x4.every((c) => c.x >= 30 && c.x <= 33 && c.y >= 30 && c.y <= 33)).toBe(true);
  });

  it('T1-F01-04: L-bend & flip-bend line preview', () => {
    const w = createIsolatedWorld();
    const pathA = w.computeDragTiles('civ_rail', { x: 10, y: 10 }, { x: 13, y: 12 }, { flipBend: false });
    const pathB = w.computeDragTiles('civ_rail', { x: 10, y: 10 }, { x: 13, y: 12 }, { flipBend: true });
    expect(pathA.length).toBe(6);
    expect(pathB.length).toBe(6);
    expect(pathA).toContainEqual({ x: 10, y: 10 });
    expect(pathA).toContainEqual({ x: 13, y: 12 });
    expect(pathA).not.toEqual(pathB);
  });

  it('T1-F01-05: fixed 3x3/4x4 Mega-Wonder ghost footprint', () => {
    const w = createIsolatedWorld();
    const mega3Def = MEGA_WONDER_DEFS.solar_colossus;
    const mega4Def = MEGA_WONDER_DEFS.world_tree_sanctum;
    const mega3Tool = `civ_${mega3Def.type}` as ToolId;
    const mega4Tool = `civ_${mega4Def.type}` as ToolId;
    const c3 = w.computeDragTiles(mega3Tool, { x: 40, y: 40 }, { x: 40, y: 40 });
    const c4 = w.computeDragTiles(mega4Tool, { x: 50, y: 50 }, { x: 50, y: 50 });
    expect(c3.length).toBe(9);
    expect(c4.length).toBe(16);
    expect(c3.every((c) => c.x >= 40 && c.x <= 42 && c.y >= 40 && c.y <= 42)).toBe(true);
    expect(c4.every((c) => c.x >= 50 && c.x <= 53 && c.y >= 50 && c.y <= 53)).toBe(true);
  });

  // === F2: Floating Cost/Bed/Job Badges ===
  it('T1-F02-01: housing building bed delta & resource cost', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = false;
    clearRectArena(w, 40, 40, 4, 4, 1, 1, 'grass');
    const d = w.previewToolDetails('civ_house', [{ x: 41, y: 41 }]);
    expect(d.validTiles).toBe(1);
    expect(d.woodCost).toBe(10);
    expect(d.stoneCost).toBe(2);
    expect(d.goldCost).toBe(0);
    expect(d.housingDelta).toBeGreaterThanOrEqual(6);
    expect(d.jobsDelta).toBe(0);
  });

  it('T1-F02-02: job building job delta & resource cost', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = false;
    w.getChosenCiv().era = 2;
    clearRectArena(w, 40, 40, 4, 4, 1, 1, 'grass');
    const d = w.previewToolDetails('civ_factory', [{ x: 41, y: 41 }]);
    expect(d.validTiles).toBe(1);
    expect(d.jobsDelta).toBe(jobsProvidedBy('factory', 1));
    expect(d.jobsDelta).toBeGreaterThan(0);
    expect(d.housingDelta).toBe(0);
    expect(d.goldCost).toBe(14);
    expect(d.woodCost).toBeGreaterThanOrEqual(20);
  });

  it('T1-F02-03: multi-tile 4x4 scaled cost & beds/jobs', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = false;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 40, 40, 6, 6, 1, 1, 'grass');
    const single = w.previewToolDetails('civ_apartment', [{ x: 41, y: 41 }]);
    const drag4x4 = w.computeDragTiles('civ_apartment', { x: 41, y: 41 }, { x: 44, y: 44 });
    const multi = w.previewToolDetails('civ_apartment', drag4x4);
    expect(multi.validTiles).toBe(16);
    expect(multi.housingDelta).toBeGreaterThan(single.housingDelta);
    expect(multi.woodCost).toBeGreaterThan(single.woodCost);
    expect(multi.stoneCost).toBeGreaterThan(single.stoneCost);
  });

  it('T1-F02-04: faith miracle cost & summon_avatar free redirect', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = false;
    w.faith = 100;
    clearRectArena(w, 40, 40, 4, 4, 1, 1, 'grass');
    const bolt = w.previewToolDetails('lightning_bolt', [{ x: 41, y: 41 }]);
    w.applyToolToTiles('summon_avatar', [{ x: 41, y: 41 }]);
    const redirect = w.previewToolDetails('summon_avatar', [{ x: 42, y: 42 }]);
    expect(bolt.totalFaith).toBe(18);
    expect(bolt.validTiles).toBe(1);
    expect(redirect.totalFaith).toBe(0);
    expect(redirect.label.toLowerCase()).toContain('free');
  });

  it('T1-F02-05: previewToolCost backward compatibility', () => {
    const w = createIsolatedWorld();
    clearRectArena(w, 40, 40, 4, 4, 1, 1, 'grass');
    const cost = w.previewToolCost('civ_road', [{ x: 41, y: 41 }]);
    expect(cost.totalFaith).toBe(0);
    expect(cost.validTiles).toBe(1);
    expect(typeof cost.label).toBe('string');
    expect(cost.label.length).toBeGreaterThan(0);
  });

  // === F3: Live Service-Radius Rings ===
  it('T1-F03-01: fixed service radii lookup', () => {
    expect(getStructureServiceRadius('hospital')).toBe(10);
    expect(getStructureServiceRadius('park')).toBe(3);
    expect(getStructureServiceRadius('metro_station')).toBe(6);
    expect(getStructureServiceRadius('train_station')).toBe(6);
    expect(getStructureServiceRadius('watchtower')).toBeGreaterThanOrEqual(6);
  });

  it('T1-F03-02: budget-scaled Fire & Police radii', () => {
    const w = createIsolatedWorld();
    const civ = w.getChosenCiv();
    w.setDepartmentBudget(civ.id, 'firePolice', 50);
    const r50 = getStructureServiceRadius('fire_station', civ);
    w.setDepartmentBudget(civ.id, 'firePolice', 100);
    const r100 = getStructureServiceRadius('fire_station', civ);
    w.setDepartmentBudget(civ.id, 'firePolice', 150);
    const r150 = getStructureServiceRadius('police_station', civ);
    expect(r50).toBe(6);
    expect(r100).toBe(12);
    expect(r150).toBe(18);
  });

  it('T1-F03-03: budget-scaled School & University radii', () => {
    const w = createIsolatedWorld();
    const civ = w.getChosenCiv();
    w.setDepartmentBudget(civ.id, 'educationHealth', 100);
    const s100 = getStructureServiceRadius('school', civ);
    const u100 = getStructureServiceRadius('university', civ);
    w.setDepartmentBudget(civ.id, 'educationHealth', 150);
    const s150 = getStructureServiceRadius('school', civ);
    const u150 = getStructureServiceRadius('university', civ);
    expect(s100).toBe(10);
    expect(s150).toBe(15);
    expect(u100).toBe(18);
    expect(u150).toBe(27);
  });

  it('T1-F03-04: covered vs uncovered lot match at radius boundary', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    const civ = w.getChosenCiv();
    w.setDepartmentBudget(civ.id, 'firePolice', 100);
    clearRectArena(w, 40, 40, 30, 20, 1, 1, 'grass');
    setStruct(w, 50, 50, 'fire_station', 1, 3);
    placeCompletedRoad(
      w,
      Array.from({ length: 15 }, (_, i) => ({ x: 50 + i, y: 51 })),
      1
    );
    setStruct(w, 62, 50, 'house', 1, 3);
    setStruct(w, 63, 50, 'house', 1, 3);
    evaluateCitySystems(w);
    expect(getStructureServiceRadius('fire_station', civ)).toBe(12);
    expect(w.tiles[50][62].fireCoverage).toBe(true);
    expect(w.tiles[50][63].fireCoverage).toBe(false);
  });

  it('T1-F03-05: inspecting existing structure returns its radius', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearRectArena(w, 50, 50, 8, 8, 1, 1, 'grass');
    setStruct(w, 52, 52, 'hospital', 1, 3);
    setStruct(w, 54, 54, 'park', 1, 3);
    const tH = w.tiles[52][52];
    const tP = w.tiles[54][54];
    expect(getStructureServiceRadius(tH.structure, w.getCiv(tH.ownerCivId!))).toBe(10);
    expect(getStructureServiceRadius(tP.structure, w.getCiv(tP.ownerCivId!))).toBe(3);
  });

  // === F4: Toggleable Problem Badges ===
  it('T1-F04-01: road shortage badge "road"', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearRectArena(w, 50, 50, 8, 8, 1, 1, 'grass');
    setStruct(w, 54, 54, 'house', 1, 1);
    evaluateCitySystems(w);
    expect(w.tiles[54][54].roadConnected).toBe(false);
    expect(w.tiles[54][54].missingUtility).toBe('road');
  });

  it('T1-F04-02: water shortage badge "water"', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass', 10);
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 30;
    civ.residents = 30;
    clearRectArena(w, 50, 50, 10, 10, 1, 1, 'grass', 10);
    setStruct(w, 51, 51, 'town_hall', 1, 2);
    placeCompletedRoad(
      w,
      [
        { x: 52, y: 51 },
        { x: 53, y: 51 },
        { x: 54, y: 51 },
        { x: 55, y: 51 },
      ],
      1
    );
    setStruct(w, 55, 52, 'house', 1, 2);
    evaluateCitySystems(w);
    expect(w.tiles[52][55].roadConnected).toBe(true);
    expect(w.tiles[52][55].watered).toBe(false);
    expect(w.tiles[52][55].missingUtility).toBe('water');
  });

  it('T1-F04-03: power shortage badge "power"', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass', 10);
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 45;
    civ.residents = 45;
    clearRectArena(w, 50, 50, 10, 10, 1, 1, 'grass', 10);
    setStruct(w, 51, 51, 'town_hall', 1, 3);
    placeCompletedRoad(
      w,
      [
        { x: 52, y: 51 },
        { x: 53, y: 51 },
        { x: 54, y: 51 },
        { x: 55, y: 51 },
      ],
      1,
      'street',
      true
    );
    setStruct(w, 52, 52, 'aqueduct', 1, 3);
    setStruct(w, 55, 52, 'house', 1, 3);
    evaluateCitySystems(w);
    expect(w.tiles[52][55].roadConnected).toBe(true);
    expect(w.tiles[52][55].watered).toBe(true);
    expect(w.tiles[52][55].powered).toBe(false);
    expect(w.tiles[52][55].missingUtility).toBe('power');
  });

  it('T1-F04-04: job shortage badge "job"', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass', 10);
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 60;
    civ.residents = 60;
    clearRectArena(w, 50, 50, 10, 10, 1, 1, 'grass', 10);
    setStruct(w, 51, 51, 'town_hall', 1, 3);
    setStruct(w, 52, 52, 'aqueduct', 1, 3);
    setStruct(w, 53, 52, 'power_plant', 1, 3);
    placeCompletedRoad(
      w,
      [
        { x: 52, y: 51 },
        { x: 53, y: 51 },
        { x: 54, y: 51 },
        { x: 55, y: 51 },
        { x: 56, y: 51 },
      ],
      1,
      'street',
      true
    );
    setStruct(w, 54, 50, 'apartment', 1, 3);
    setStruct(w, 55, 50, 'apartment', 1, 3);
    setStruct(w, 56, 50, 'apartment', 1, 3);
    const reports = evaluateCitySystems(w);
    expect(reports.get(civ.id)!.jobsAvailable).toBeLessThan(reports.get(civ.id)!.workforce);
    expect(w.tiles[50][54].roadConnected).toBe(true);
    expect(w.tiles[50][54].watered).toBe(true);
    expect(w.tiles[50][54].powered).toBe(true);
    expect(w.tiles[50][54].missingUtility).toBe('job');
  });

  it('T1-F04-05: job shortage clears to "none" when supplied', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass', 10);
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 60;
    civ.residents = 60;
    clearRectArena(w, 50, 50, 12, 10, 1, 1, 'grass', 10);
    setStruct(w, 51, 51, 'town_hall', 1, 3);
    setStruct(w, 52, 52, 'aqueduct', 1, 3);
    setStruct(w, 53, 52, 'power_plant', 1, 3);
    placeCompletedRoad(
      w,
      [
        { x: 52, y: 51 },
        { x: 53, y: 51 },
        { x: 54, y: 51 },
        { x: 55, y: 51 },
        { x: 56, y: 51 },
        { x: 57, y: 51 },
        { x: 58, y: 51 },
      ],
      1,
      'street',
      true
    );
    setStruct(w, 54, 50, 'apartment', 1, 3);
    evaluateCitySystems(w);
    expect(w.tiles[50][54].missingUtility).toBe('job');

    setStruct(w, 54, 52, 'factory', 1, 3);
    setStruct(w, 55, 52, 'office_tower', 1, 3);
    setStruct(w, 56, 52, 'factory', 1, 3);
    setStruct(w, 57, 52, 'office_tower', 1, 3);
    evaluateCitySystems(w);
    expect(w.tiles[50][54].missingUtility).toBe('none');
  });

  // === F5: Placement Invariants ===
  it('T1-F05-01: autoZoneGridRoads defaults to false', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearRectArena(w, 45, 45, 7, 7, 1, 1, 'grass');
    expect(w.autoZoneGridRoads).toBe(false);
    const coords = w.computeDragTiles('zone_res', { x: 46, y: 46 }, { x: 50, y: 50 });
    w.applyToolToTiles('zone_res', coords);
    expect(w.autoZoneGridRoads).toBe(false);
    const roadCount = coords.filter((c) => w.tiles[c.y][c.x].structure === 'road').length;
    expect(roadCount).toBe(0);
    expect(coords.every((c) => w.tiles[c.y][c.x].zone === 'residential')).toBe(true);
  });

  it('T1-F05-02: direct overwrite without deleting first', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearRectArena(w, 50, 50, 8, 4, 1, 1, 'grass');
    setStruct(w, 50, 51, 'house', 1, 2);
    setStruct(w, 51, 51, 'farm', 1, 2);
    const villaCoords = w.computeDragTiles('civ_villa', { x: 52, y: 51 }, { x: 53, y: 52 });
    w.applyToolToTiles('civ_villa', villaCoords);
    expect(w.tiles[52][52].structure).toBe('villa');

    const res = w.applyToolToTiles(
      'civ_road',
      w.computeDragTiles('civ_road', { x: 50, y: 51 }, { x: 54, y: 51 })
    );
    expect(res.appliedCount).toBe(5);
    expect(w.tiles[51][50].structure).toBe('road');
    expect(w.tiles[51][51].structure).toBe('road');
    expect(w.tiles[51][52].structure).toBe('road');
    expect(w.tiles[52][52].multiTileOrigin ?? null).toBeNull();
    expect(w.tiles[52][52].structure).toBe('none');
  });

  it('T1-F05-03: protected structures resist overwrite', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 50, 50, 12, 12, 1, 1, 'grass');
    setStruct(w, 50, 50, 'town_hall', 1, 3);
    setStruct(w, 52, 50, 'wonder', 1, 3);
    const histHouse = setStruct(w, 54, 50, 'house', 1, 3);
    histHouse.historic = true;
    const megaRes = w.applyToolToTiles('civ_solar_colossus', [{ x: 56, y: 50 }]);
    expect(megaRes.appliedCount).toBe(1);

    for (const target of [
      { x: 50, y: 50 },
      { x: 52, y: 50 },
      { x: 54, y: 50 },
      { x: 56, y: 50 },
      { x: 57, y: 51 },
    ]) {
      expect(w.applyToolToTiles('civ_road', [target]).appliedCount).toBe(0);
      expect(w.applyToolToTiles('civ_house', [target]).appliedCount).toBe(0);
    }
    expect(w.tiles[50][50].structure).toBe('town_hall');
    expect(w.tiles[50][52].structure).toBe('wonder');
    expect(w.tiles[50][54].historic).toBe(true);
    expect(w.tiles[50][56].structure).toBe('solar_colossus');
  });

  it('T1-F05-04: underground waterPipe / subwayTunnel / hasSubwayStation preserved', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 50, 50, 5, 5, 1, 1, 'grass');
    const rt = setStruct(w, 52, 52, 'road', 1, 3);
    rt.roadStyle = 'street';
    rt.waterPipe = true;
    rt.subwayTunnel = true;
    rt.hasSubwayStation = true;

    w.activeRoadStyle = 'bus_tram';
    w.applyToolToTiles('civ_road', [{ x: 52, y: 52 }]);
    expect(w.tiles[52][52].waterPipe).toBe(true);
    expect(w.tiles[52][52].subwayTunnel).toBe(true);
    expect(w.tiles[52][52].hasSubwayStation).toBe(true);

    w.applyToolToTiles('civ_house', [{ x: 52, y: 52 }]);
    expect(w.tiles[52][52].structure).toBe('house');
    expect(w.tiles[52][52].waterPipe).toBe(true);
    expect(w.tiles[52][52].subwayTunnel).toBe(true);
  });

  it('T1-F05-05: 4x4 single-side perimeter road propagation', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 48, 48, 10, 10, 1, 1, 'grass', 10);
    setStruct(w, 49, 49, 'town_hall', 1, 3);
    setStruct(w, 50, 49, 'aqueduct', 1, 3);
    setStruct(w, 51, 49, 'power_plant', 1, 3);
    setStruct(w, 52, 49, 'transit_depot', 1, 3);
    placeCompletedRoad(
      w,
      [
        { x: 49, y: 50 },
        { x: 50, y: 50 },
        { x: 51, y: 50 },
        { x: 52, y: 50 },
        { x: 53, y: 50 },
      ],
      1,
      'street',
      true
    );
    const empCoords = w.computeDragTiles('civ_emporium', { x: 50, y: 51 }, { x: 53, y: 54 });
    expect(empCoords.length).toBe(16);
    const res = w.applyToolToTiles('civ_emporium', empCoords);
    expect(res.appliedCount).toBe(1);
    expect(w.tiles[51][50].multiTileSize).toEqual({ w: 4, h: 4 });

    evaluateCitySystems(w);
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const cell = w.tiles[51 + dy][50 + dx];
        expect(cell.roadConnected).toBe(true);
        expect(cell.watered).toBe(true);
        expect(cell.powered).toBe(true);
        expect(cell.transitCoverage).toBeGreaterThan(0);
      }
    }
  });

  // === F6: Ferry Network & Terminals ===
  it('T1-F06-01: dedicated ferry_terminal placement', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 2;
    clearRectArena(w, 45, 45, 6, 6, 1, 1, 'grass');
    carveWaterChannel(w, 48, 45, 3, 6);
    const res = w.applyToolToTiles('civ_ferry_terminal', [{ x: 47, y: 47 }]);
    expect(res.appliedCount).toBe(1);
    expect(w.tiles[47][47].structure).toBe('ferry_terminal');
  });

  it('T1-F06-02: ferry line pairing across water', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 2;
    clearRectArena(w, 40, 45, 22, 6, 1, 1, 'grass');
    carveWaterChannel(w, 44, 45, 14, 6);
    setStruct(w, 43, 47, 'ferry_terminal', 1, 2);
    setStruct(w, 58, 47, 'ferry_terminal', 1, 2);
    evaluateCitySystems(w);
    const ferryLines = w.transitLines.filter((l) => l.civId === 1 && l.mode === 'ferry');
    expect(ferryLines.length).toBeGreaterThanOrEqual(1);
    expect(ferryLines[0].path?.length ?? 0).toBeGreaterThanOrEqual(10);
  });

  it('T1-F06-03: ferry transit integration with bus/rail/metro', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.getChosenCiv().era = 2;
    clearRectArena(w, 36, 44, 26, 7, 1, 1, 'grass');
    carveWaterChannel(w, 44, 44, 14, 7);
    setStruct(w, 38, 47, 'town_hall', 1, 3);
    placeCompletedRoad(
      w,
      [
        { x: 39, y: 47 },
        { x: 40, y: 47 },
        { x: 41, y: 47 },
        { x: 42, y: 46 },
        { x: 43, y: 46 },
      ],
      1
    );
    setStruct(w, 41, 46, 'house', 1, 3);
    setStruct(w, 42, 47, 'transit_depot', 1, 3);
    // A routable bus destination (a depot with nowhere to go no longer produces a pathless ghost bus line).
    setStruct(w, 39, 46, 'train_station', 1, 3);
    setStruct(w, 43, 47, 'ferry_terminal', 1, 3);
    setStruct(w, 58, 47, 'ferry_terminal', 1, 3);
    evaluateCitySystems(w);
    const ferryLine = w.transitLines.find((l) => l.civId === 1 && l.mode === 'ferry');
    expect(ferryLine?.isTransferHub).toBe(true);
    expect(w.tiles[47][43].transferHub).toBe(true);
    expect(w.tiles[46][41].transitCoverage).toBeGreaterThanOrEqual(68);
  });

  it('T1-F06-04: physical ferry unit spawns & sails route', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.getChosenCiv().era = 2;
    clearRectArena(w, 40, 45, 22, 6, 1, 1, 'grass');
    carveWaterChannel(w, 44, 45, 14, 6);
    setStruct(w, 42, 47, 'town_hall', 1, 2);
    setStruct(w, 43, 47, 'ferry_terminal', 1, 2);
    setStruct(w, 58, 47, 'ferry_terminal', 1, 2);
    w.units = [];
    w.stepWorldTick();
    for (let i = 0; i < 20; i++) w.stepRealtime(0.25);
    const ferries = w.units.filter((u) => u.civId === 1 && u.role === 'ferry');
    expect(ferries.length).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(ferries[0].x) && Number.isFinite(ferries[0].y)).toBe(true);
  });

  it('T1-F06-05: archipelago_realms island-to-island ferry link', () => {
    const w = createIsolatedWorld('archipelago_realms', 2026);
    w.infiniteMana = true;
    w.getChosenCiv().era = 2;
    // Carve two clean islands separated by open water inside archipelago_realms
    clearRectArena(w, 40, 60, 26, 7, 1, 1, 'grass');
    carveWaterChannel(w, 46, 60, 14, 7);
    setStruct(w, 43, 63, 'town_hall', 1, 2);
    placeCompletedRoad(w, [{ x: 44, y: 63 }], 1);
    setStruct(w, 44, 62, 'house', 1, 2);
    setStruct(w, 45, 63, 'ferry_terminal', 1, 2);
    setStruct(w, 60, 63, 'ferry_terminal', 1, 2);
    placeCompletedRoad(w, [{ x: 61, y: 63 }], 1);
    setStruct(w, 62, 63, 'house', 1, 2);
    evaluateCitySystems(w);
    expect(w.transitLines.some((l) => l.civId === 1 && l.mode === 'ferry')).toBe(true);
    expect(w.tiles[62][44].transitCoverage).toBeGreaterThan(0);
    expect(w.tiles[63][62].transitCoverage).toBeGreaterThan(0);
  });

  // === F7: 2x2 Cargo Seaports & Container Ships ===
  it('T1-F07-01: 2x2 Cargo Seaport coastal placement', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 2;
    clearRectArena(w, 40, 40, 8, 8, 1, 1, 'grass');
    carveWaterChannel(w, 44, 40, 4, 8);
    const res = w.applyToolToTiles('civ_cargo_seaport', [{ x: 42, y: 42 }]);
    expect(res.appliedCount).toBe(1);
    for (const [x, y] of [
      [42, 42],
      [43, 42],
      [42, 43],
      [43, 43],
    ]) {
      const cell = w.tiles[y][x];
      expect(cell.structure).toBe('cargo_seaport');
      expect(cell.multiTileSize).toEqual({ w: 2, h: 2 });
      expect(cell.multiTileOrigin).toEqual({ x: 42, y: 42 });
    }
  });

  it('T1-F07-02: surplus industrial goods export to Gold/t', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 20;
    civ.residents = 20;
    clearRectArena(w, 40, 40, 12, 10, 1, 1, 'grass');
    carveWaterChannel(w, 48, 40, 4, 10);
    setStruct(w, 41, 41, 'town_hall', 1, 3);
    placeCompletedRoad(
      w,
      [
        { x: 42, y: 41 },
        { x: 43, y: 41 },
        { x: 44, y: 41 },
        { x: 45, y: 41 },
        { x: 46, y: 41 },
      ],
      1,
      'street',
      true
    );
    setStruct(w, 42, 40, 'aqueduct', 1, 3);
    setStruct(w, 43, 40, 'power_plant', 1, 3);
    expect(w.applyToolToTiles('civ_cargo_seaport', [{ x: 46, y: 42 }]).appliedCount).toBe(1);
    for (let dx = 0; dx < 3; dx++) {
      for (let dy = 0; dy < 3; dy++) {
        setStruct(w, 42 + dx, 43 + dy, 'factory', 1, 3);
      }
    }
    const reports = evaluateCitySystems(w);
    const sys = reports.get(civ.id)!;
    const seaportRep = computeSeaportExportReport(w, civ, sys.goodsProduced, sys.goodsDemanded);
    const econ = computeEconomyBreakdown(w, civ);
    expect(sys.goodsProduced).toBeGreaterThan(sys.goodsDemanded);
    expect(seaportRep.exportedGoods).toBeGreaterThan(0);
    expect(econ.goldPerTick).toBeGreaterThan(0);
  });

  it('T1-F07-03: seaport increases treasury Gold per tick', () => {
    const setupWorld = (withPort: boolean) => {
      const w = createIsolatedWorld();
      w.infiniteMana = true;
      clearFullMap(w, null, 1, 'grass');
      for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
      const civ = w.getChosenCiv();
      civ.era = 2;
      civ.population = 20;
      civ.residents = 20;
      civ.gold = 100;
      civ.food = 500;
      clearRectArena(w, 40, 40, 12, 10, 1, 1, 'grass');
      carveWaterChannel(w, 48, 40, 4, 10);
      setStruct(w, 41, 41, 'town_hall', 1, 3);
      placeCompletedRoad(
        w,
        [
          { x: 42, y: 41 },
          { x: 43, y: 41 },
          { x: 44, y: 41 },
          { x: 45, y: 41 },
          { x: 46, y: 41 },
        ],
        1,
        'street',
        true
      );
      setStruct(w, 42, 40, 'aqueduct', 1, 3);
      setStruct(w, 43, 40, 'power_plant', 1, 3);
      for (let dx = 0; dx < 3; dx++) {
        for (let dy = 0; dy < 3; dy++) {
          setStruct(w, 42 + dx, 43 + dy, 'factory', 1, 3);
        }
      }
      if (withPort) {
        w.applyToolToTiles('civ_cargo_seaport', [{ x: 46, y: 42 }]);
      }
      return w;
    };

    const wNoPort = setupWorld(false);
    const wWithPort = setupWorld(true);
    wNoPort.stepWorldTick();
    wWithPort.stepWorldTick();
    expect(wWithPort.getChosenCiv().gold).toBeGreaterThan(wNoPort.getChosenCiv().gold);
  });

  it('T1-F07-04: cargo_ship container ship dispatch', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.getChosenCiv().era = 2;
    clearRectArena(w, 40, 40, 22, 12, 1, 1, 'grass');
    carveWaterChannel(w, 48, 40, 14, 12);
    setStruct(w, 41, 41, 'town_hall', 1, 3);
    placeCompletedRoad(w, [{ x: 42, y: 41 }, { x: 43, y: 41 }, { x: 44, y: 41 }, { x: 45, y: 41 }, { x: 46, y: 41 }], 1);
    setStruct(w, 43, 43, 'factory', 1, 3);
    w.applyToolToTiles('civ_cargo_seaport', [{ x: 46, y: 42 }]);
    w.units = [];
    w.stepWorldTick();
    for (let i = 0; i < 16; i++) w.stepRealtime(0.25);
    const ships = w.units.filter((u) => u.civId === 1 && u.role === 'cargo_ship');
    expect(ships.length).toBeGreaterThanOrEqual(1);
  });

  it('T1-F07-05: seaport road/water/power single-side sync', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass', 10);
    w.getChosenCiv().era = 2;
    clearRectArena(w, 40, 40, 10, 10, 1, 1, 'grass', 10);
    carveWaterChannel(w, 48, 40, 2, 10);
    setStruct(w, 41, 42, 'town_hall', 1, 3);
    setStruct(w, 42, 41, 'aqueduct', 1, 3);
    setStruct(w, 43, 41, 'power_plant', 1, 3);
    placeCompletedRoad(
      w,
      [
        { x: 42, y: 42 },
        { x: 43, y: 42 },
        { x: 44, y: 42 },
        { x: 45, y: 42 },
      ],
      1,
      'street',
      true
    );
    expect(w.applyToolToTiles('civ_cargo_seaport', [{ x: 46, y: 42 }]).appliedCount).toBe(1);
    evaluateCitySystems(w);
    for (const [x, y] of [
      [46, 42],
      [47, 42],
      [46, 43],
      [47, 43],
    ]) {
      const cell = w.tiles[y][x];
      expect(cell.roadConnected).toBe(true);
      expect(cell.watered).toBe(true);
      expect(cell.powered).toBe(true);
    }
  });

  // === F8: Navigable Canals & Drawbridges ===
  it('T1-F08-01: diggable canal on dry land', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 2;
    clearRectArena(w, 40, 40, 8, 5, 1, 1, 'grass');
    carveWaterChannel(w, 40, 40, 2, 5);
    const coords = w.computeDragTiles('civ_canal', { x: 42, y: 42 }, { x: 45, y: 42 });
    const res = w.applyToolToTiles('civ_canal', coords);
    expect(res.appliedCount).toBe(4);
    expect(coords.every((c) => w.tiles[c.y][c.x].structure === 'canal')).toBe(true);
    expect(coords.every((c) => isNavigableWater(w.tiles[c.y][c.x]))).toBe(true);
  });

  it('T1-F08-02: drawbridge dual passability', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 2;
    clearRectArena(w, 40, 40, 7, 5, 1, 1, 'grass');
    carveWaterChannel(w, 43, 40, 1, 5);
    placeCompletedRoad(w, [{ x: 42, y: 42 }, { x: 44, y: 42 }], 1);
    const res = w.applyToolToTiles('civ_drawbridge', [{ x: 43, y: 42 }]);
    expect(res.appliedCount).toBe(1);
    const t = w.tiles[42][43];
    expect(t.structure).toBe('drawbridge');
    expect(isRoadPassable(t)).toBe(true);
    expect(isNavigableWater(t)).toBe(true);
  });

  it('T1-F08-03: road network conducts across drawbridge', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass', 10);
    w.getChosenCiv().era = 2;
    clearRectArena(w, 40, 40, 9, 5, 1, 1, 'grass', 10);
    carveWaterChannel(w, 44, 40, 1, 5);
    setStruct(w, 41, 42, 'town_hall', 1, 3);
    setStruct(w, 42, 41, 'aqueduct', 1, 3);
    setStruct(w, 43, 41, 'power_plant', 1, 3);
    placeCompletedRoad(
      w,
      [
        { x: 42, y: 42 },
        { x: 43, y: 42 },
        { x: 45, y: 42 },
        { x: 46, y: 42 },
      ],
      1,
      'street',
      true
    );
    expect(w.applyToolToTiles('civ_drawbridge', [{ x: 44, y: 42 }]).appliedCount).toBe(1);
    w.tiles[42][44].waterPipe = true;
    setStruct(w, 47, 42, 'house', 1, 3);
    evaluateCitySystems(w);
    expect(w.tiles[42][47].roadConnected).toBe(true);
    expect(w.tiles[42][47].watered).toBe(true);
    expect(w.tiles[42][47].powered).toBe(true);
  });

  it('T1-F08-04: ferries & cargo ships navigate through canal + drawbridge', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.getChosenCiv().era = 2;
    clearRectArena(w, 40, 40, 16, 7, 1, 1, 'grass');
    carveWaterChannel(w, 40, 40, 3, 7);
    carveWaterChannel(w, 53, 40, 3, 7);
    const canalCoords = Array.from({ length: 10 }, (_, i) => ({ x: 43 + i, y: 43 }));
    expect(w.applyToolToTiles('civ_canal', canalCoords).appliedCount).toBe(10);
    expect(w.applyToolToTiles('civ_drawbridge', [{ x: 48, y: 43 }]).appliedCount).toBe(1);
    // Dry shoreline terminals adjacent to West & East bays
    expect(w.applyToolToTiles('civ_ferry_terminal', [{ x: 43, y: 41 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_ferry_terminal', [{ x: 52, y: 41 }]).appliedCount).toBe(1);
    evaluateCitySystems(w);
    const ferryLine = w.transitLines.find((l) => l.civId === 1 && l.mode === 'ferry');
    expect(ferryLine).toBeDefined();
    expect(ferryLine!.path?.some((p) => p.x === 48 && p.y === 43)).toBe(true);
  });

  it('T1-F08-05: canal & drawbridge survive save/load round-trip', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.getChosenCiv().era = 2;
    clearRectArena(w, 40, 40, 16, 7, 1, 1, 'grass');
    carveWaterChannel(w, 40, 40, 3, 7);
    carveWaterChannel(w, 53, 40, 3, 7);
    w.applyToolToTiles(
      'civ_canal',
      Array.from({ length: 10 }, (_, i) => ({ x: 43 + i, y: 43 }))
    );
    w.applyToolToTiles('civ_drawbridge', [{ x: 48, y: 43 }]);
    w.applyToolToTiles('civ_ferry_terminal', [{ x: 43, y: 41 }]);
    w.applyToolToTiles('civ_ferry_terminal', [{ x: 52, y: 41 }]);
    evaluateCitySystems(w);

    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[43][45].structure).toBe('canal');
    expect(loaded.tiles[43][48].structure).toBe('drawbridge');
    expect(isNavigableWater(loaded.tiles[43][48])).toBe(true);
    expect(isRoadPassable(loaded.tiles[43][48])).toBe(true);
    expect(loaded.transitLines.some((l) => l.mode === 'ferry')).toBe(true);
  });

  // === F9: Living Seasons Visuals ===
  it('T1-F09-01: season cycle across months 1-12', () => {
    const w = createIsolatedWorld();
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    w.units = [];
    w.civs[0].capital = { x: 20, y: 20 };
    w.civs[0].cities = [{ x: 20, y: 20 }];
    setStruct(w, 20, 20, 'town_hall', 1, 1);
    w.month = 1;
    w.season = w.getSeasonForMonth(1);
    const seen: Array<{ month: number; season: Season }> = [{ month: w.month, season: w.season }];
    for (let i = 0; i < 11; i++) {
      w.stepWorldTick();
      seen.push({ month: w.month, season: w.season });
    }
    expect(seen.slice(0, 3).every((s) => s.season === 'Spring')).toBe(true);
    expect(seen.slice(3, 6).every((s) => s.season === 'Summer')).toBe(true);
    expect(seen.slice(6, 9).every((s) => s.season === 'Autumn')).toBe(true);
    expect(seen.slice(9, 12).every((s) => s.season === 'Winter')).toBe(true);
  }, 15_000);

  it('T1-F09-02: restoreFromSnapshot syncs season from month', () => {
    const w = createIsolatedWorld();
    w.month = 11;
    w.season = 'Winter';
    const snap = w.toSnapshot();
    const w2 = new WorldState('living_pantheon', 2026, true);
    w2.restoreFromSnapshot(snap, true);
    expect(w2.month).toBe(11);
    expect(w2.season).toBe('Winter');
  });

  it('T1-F09-03: Living Seasons season label & HUD modifier contract', () => {
    const w = createIsolatedWorld();
    const seasons: Season[] = ['Spring', 'Summer', 'Autumn', 'Winter'];
    const labels = seasons.map((s) => getSeasonalModifiers(s).label);
    expect(new Set(labels).size).toBe(4);
    for (const s of seasons) {
      const mod = getSeasonalModifiers(s);
      expect(typeof mod.label).toBe('string');
      expect(mod.label.length).toBeGreaterThan(4);
      expect(Number.isFinite(mod.powerDemandMult) && mod.powerDemandMult > 0).toBe(true);
      expect(Number.isFinite(mod.harvestMult) && mod.harvestMult > 0).toBe(true);
    }
    for (let m = 1; m <= 12; m++) {
      expect(seasons).toContain(w.getSeasonForMonth(m));
    }
  });

  it('T1-F09-04: seasonal canvas render contract (Winter snow, Spring blossoms, Autumn foliage)', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 40, 40, 8, 8, 1, 1, 'grass');
    const house = setStruct(w, 41, 41, 'house', 1, 3);
    const market = setStruct(w, 42, 41, 'market', 1, 3);
    const factory = setStruct(w, 43, 41, 'factory', 1, 3);
    const park = setStruct(w, 44, 41, 'park', 1, 3);

    for (const season of ['Winter', 'Spring', 'Autumn'] as const) {
      w.season = season;
      const mock = createMockCtx();
      for (const [t, fn] of [
        [house, renderResidentialArchitecture],
        [market, renderCommercialArchitecture],
        [factory, renderIndustrialArchitecture],
        [park, renderLandmarkFaithDefenseArchitecture],
      ] as const) {
        const ac = makeArchCtx(mock.ctx, w, t, t.structure);
        expect(fn(ac)).toBe(true);
        drawUrbanLotApronAndPocketInfill(mock.ctx, w, t, 640, 360, TILE_W, TILE_H, 1, 0, 0, 5);
      }
      drawMiniTree(mock.ctx, 640, 360, 6, 1, season, 3);
      if (season === 'Winter') {
        const proj = makeLotProjector(640, 360, TILE_W, TILE_H, 1, 1);
        drawSnowRoofOverlay(mock.ctx, proj, 0.1, 0.1, 0.9, 0.9, -12, 1);
      }
      expect(mock.fillCalls).toBeGreaterThan(0);
      expect(mock.saveDepth).toBe(0);
      expect(mock.nonFiniteArgs).toEqual([]);
      if (season === 'Winter') {
        expect(mock.fillStyles.some((c) => c.includes('248, 250, 252') || c === '#cbd5e1' || c === '#f8fafc')).toBe(true);
      } else if (season === 'Spring') {
        expect(mock.fillStyles).toContain('#f472b6');
      } else if (season === 'Autumn') {
        expect(mock.fillStyles).toContain('#f59e0b');
      }
    }
  });

  it('T1-F09-05: Architecture ArchLotContext accepts seasonal & festival state', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 40, 40, 8, 8, 1, 1, 'grass');
    carveWaterChannel(w, 44, 40, 4, 8);
    const house = setStruct(w, 41, 41, 'house', 1, 3);
    const market = setStruct(w, 41, 42, 'market', 1, 3);
    const factory = setStruct(w, 41, 43, 'factory', 1, 3);
    w.applyToolToTiles('civ_cargo_seaport', [{ x: 42, y: 42 }]);
    const seaport = w.tiles[42][42];

    for (const season of ['Winter', 'Autumn'] as const) {
      w.season = season;
      const mock = createMockCtx();
      expect(
        renderResidentialArchitecture(
          makeArchCtx(mock.ctx, w, house, 'house', { festivalActive: true, deityAspect: 'sun_architect' })
        )
      ).toBe(true);
      expect(
        renderCommercialArchitecture(
          makeArchCtx(mock.ctx, w, market, 'market', { festivalActive: true, deityAspect: 'sun_architect' })
        )
      ).toBe(true);
      expect(
        renderIndustrialArchitecture(
          makeArchCtx(mock.ctx, w, factory, 'factory', { festivalActive: true, deityAspect: 'sun_architect' })
        )
      ).toBe(true);
      const portCtx = makeArchCtx(mock.ctx, w, seaport, 'cargo_seaport', {
        mw: 2,
        mh: 2,
        festivalActive: true,
        deityAspect: 'sun_architect',
      });
      expect(renderLandmarkFaithDefenseArchitecture(portCtx)).toBe(true);
      renderCargoSeaportLot(portCtx);
      renderFerryTerminalLot(makeArchCtx(mock.ctx, w, house, 'ferry_terminal', { festivalActive: true }));
      drawMultiTileLotMicroProps(mock.ctx, portCtx.proj, 2, 2, 1, 'cargo_seaport', 0, 7, portCtx.facing, {
        season,
        timeSec: 4,
        festivalActive: true,
        deityAspect: 'sun_architect',
      });
      expect(mock.saveDepth).toBe(0);
      expect(mock.nonFiniteArgs).toEqual([]);
    }
  });
});

describe('IsoPantheon Expansion E2E — Tier 1: Feature Coverage F10–F18 (45 tests)', () => {
  // === F10: Seasonal Gameplay Modifiers ===
  it('T1-F10-01: pure getSeasonalModifiers contract', () => {
    const winter = getSeasonalModifiers('Winter');
    const summer = getSeasonalModifiers('Summer');
    expect(winter.powerDemandMult).toBeGreaterThanOrEqual(1.28);
    expect(summer.harvestMult).toBeGreaterThanOrEqual(1.3);
    for (const s of ['Spring', 'Summer', 'Autumn', 'Winter'] as const) {
      const m = getSeasonalModifiers(s);
      expect(Number.isFinite(m.powerDemandMult) && m.powerDemandMult > 0).toBe(true);
      expect(Number.isFinite(m.harvestMult) && m.harvestMult > 0).toBe(true);
      expect(Number.isFinite(m.waterDemandMult) && m.waterDemandMult > 0).toBe(true);
      expect(Number.isFinite(m.growthMult) && m.growthMult > 0).toBe(true);
    }
  });

  it('T1-F10-02: Winter power demand spike in simulation', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 30;
    civ.residents = 30;
    clearRectArena(w, 45, 45, 8, 8, 1, 1, 'grass');
    setStruct(w, 46, 46, 'town_hall', 1, 3);
    setStruct(w, 47, 46, 'power_plant', 1, 3);
    placeCompletedRoad(w, [{ x: 46, y: 47 }, { x: 47, y: 47 }, { x: 48, y: 47 }, { x: 49, y: 47 }], 1, 'street', true);
    setStruct(w, 48, 46, 'apartment', 1, 3);
    setStruct(w, 49, 46, 'factory', 1, 3);

    w.month = 1;
    w.season = 'Spring';
    w.dayTime = 0.28;
    const springPower = evaluateCitySystems(w).get(civ.id)!.powerDemand!;

    w.month = 11;
    w.season = 'Winter';
    const winterPower = evaluateCitySystems(w).get(civ.id)!.powerDemand!;

    expect(winterPower).toBeGreaterThanOrEqual(springPower * 1.28);
  });

  it('T1-F10-03: Summer harvest surge increases Food/t', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    const civ = w.getChosenCiv();
    civ.population = 12;
    civ.residents = 12;
    clearRectArena(w, 45, 45, 8, 8, 1, 1, 'fertile');
    setStruct(w, 46, 46, 'town_hall', 1, 2);
    placeCompletedRoad(w, [{ x: 47, y: 46 }, { x: 48, y: 46 }, { x: 49, y: 46 }, { x: 50, y: 46 }], 1);
    for (let x = 47; x <= 50; x++) setStruct(w, x, 47, 'farm', 1, 2);

    w.month = 1;
    w.season = 'Spring';
    const springFood = computeEconomyBreakdown(w, civ).foodPerTick;

    w.month = 5;
    w.season = 'Summer';
    const summerFood = computeEconomyBreakdown(w, civ).foodPerTick;

    w.month = 8;
    w.season = 'Autumn';
    const autumnFood = computeEconomyBreakdown(w, civ).foodPerTick;

    w.month = 11;
    w.season = 'Winter';
    const winterFood = computeEconomyBreakdown(w, civ).foodPerTick;

    expect(summerFood).toBeGreaterThanOrEqual(springFood * 1.18);
    expect(summerFood).toBeGreaterThan(autumnFood);
    expect(autumnFood).toBeGreaterThan(springFood);
    expect(springFood).toBeGreaterThan(winterFood);
  });

  it('T1-F10-04: Spring & Autumn distinct gameplay modifiers', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    const civ = w.getChosenCiv();
    const spring = getSeasonalModifiers('Spring');
    const autumn = getSeasonalModifiers('Autumn');
    expect(spring).not.toEqual(autumn);
    expect(spring.growthMult).toBeGreaterThan(autumn.growthMult);
    expect(autumn.harvestMult).toBeGreaterThan(spring.harvestMult);

    w.month = 1;
    w.season = 'Spring';
    const econSpring = computeEconomyBreakdown(w, civ);
    w.month = 8;
    w.season = 'Autumn';
    const econAutumn = computeEconomyBreakdown(w, civ);
    expect(Number.isFinite(econSpring.foodPerTick) && econSpring.foodPerTick > 0).toBe(true);
    expect(Number.isFinite(econAutumn.foodPerTick) && econAutumn.foodPerTick > 0).toBe(true);
  });

  it('T1-F10-05: seasonal modifier consistency across stepWorldTick', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    w.units = [];
    const civ = w.getChosenCiv();
    const cap = { x: 20, y: 20 };
    civ.capital = cap;
    civ.cities = [cap];
    civ.population = 20;
    civ.residents = 20;
    setStruct(w, cap.x, cap.y, 'town_hall', 1, 2);
    placeCompletedRoad(w, [{ x: cap.x + 1, y: cap.y }], 1, 'street', true);
    setStruct(w, cap.x + 2, cap.y, 'farm', 1, 2);
    setStruct(w, cap.x + 2, cap.y + 1, 'farm', 1, 2);
    setStruct(w, cap.x + 2, cap.y + 2, 'farm', 1, 2);
    setStruct(w, cap.x + 3, cap.y, 'farm', 1, 2);
    civ.food = 400;
    w.month = 0;

    const foodBySeason = new Map<Season, number[]>();
    const powerMultBySeason = new Map<Season, number>();
    for (let i = 0; i < 12; i++) {
      w.stepWorldTick();
      const econ = computeEconomyBreakdown(w, civ);
      const list = foodBySeason.get(w.season) ?? [];
      list.push(econ.foodPerTick);
      foodBySeason.set(w.season, list);
      powerMultBySeason.set(w.season, getSeasonalModifiers(w.season).powerDemandMult);
    }
    const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const summerAvg = avg(foodBySeason.get('Summer')!);
    expect(summerAvg).toBeGreaterThan(avg(foodBySeason.get('Spring')!));
    expect(summerAvg).toBeGreaterThan(avg(foodBySeason.get('Autumn')!));
    expect(summerAvg).toBeGreaterThan(avg(foodBySeason.get('Winter')!));
    expect(powerMultBySeason.get('Winter')!).toBeGreaterThan(powerMultBySeason.get('Summer')!);
    expect(powerMultBySeason.get('Winter')!).toBeGreaterThan(powerMultBySeason.get('Autumn')!);
    expect(powerMultBySeason.get('Winter')!).toBeGreaterThan(powerMultBySeason.get('Spring')!);
  }, 15_000);

  // === F11: Nightlife Cityscape Visuals ===
  it('T1-F11-01: dayTime advances via stepRealtime', () => {
    const w = createIsolatedWorld();
    w.autoCycleDay = true;
    w.dayTime = 0.28;
    w.stepRealtime(10);
    expect(w.dayTime).toBeCloseTo(0.42, 4);
  });

  it('T1-F11-02: autoCycleDay = false locks time of day', () => {
    const w = createIsolatedWorld();
    w.autoCycleDay = false;
    w.dayTime = 0.96;
    w.stepRealtime(10);
    expect(w.dayTime).toBe(0.96);
  });

  it('T1-F11-03: rush hour phase transitions across 24h cycle', () => {
    expect(getRushHourPhase(0.28).id).toBe('morning_rush');
    expect(getRushHourPhase(0.5).id).toBe('midday_freight');
    expect(getRushHourPhase(0.72).id).toBe('evening_rush');
    expect(getRushHourPhase(0.96).id).toBe('quiet_night');
  });

  it('T1-F11-04: nightlife cityscape canvas rendering (neon, streetlamps, headlights)', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    w.dayTime = 0.96;
    clearRectArena(w, 36, 36, 10, 10, 1, 1, 'grass');
    placeCompletedRoad(
      w,
      [
        { x: 38, y: 40 },
        { x: 39, y: 40 },
        { x: 40, y: 40 },
        { x: 41, y: 40 },
        { x: 42, y: 40 },
      ],
      1,
      'tree_avenue'
    );
    const office = setStruct(w, 40, 39, 'office_tower', 1, 3);
    const emp = setStruct(w, 41, 39, 'emporium', 1, 3);
    w.transitLines = [
      {
        id: 'bus_night',
        civId: 1,
        mode: 'bus',
        from: { x: 38, y: 40 },
        to: { x: 42, y: 40 },
        path: [
          { x: 38, y: 40 },
          { x: 39, y: 40 },
          { x: 40, y: 40 },
          { x: 41, y: 40 },
          { x: 42, y: 40 },
        ],
        riders: 18,
      },
    ];

    const nightFactor = getNightModifiers(0.96).nightFactor;
    const mock = createMockCtx();
    const camPos = tileToWorld(40, 40, 0);
    const cam = { x: camPos.x, y: camPos.y, zoom: 1.2, rotation: 0 as const };

    expect(
      renderCommercialArchitecture(makeArchCtx(mock.ctx, w, office, 'office_tower', { z: 1.2, nightFactor }))
    ).toBe(true);
    expect(
      renderCommercialArchitecture(makeArchCtx(mock.ctx, w, emp, 'emporium', { z: 1.2, nightFactor }))
    ).toBe(true);
    drawBuildingTechAndSignage(mock.ctx, 640, 360, TILE_W * 1.2, TILE_H * 1.2, 42, 1.2, 4, nightFactor, 8, {
      neonSign: true,
      rooftopBillboard: true,
      solarRoof: true,
      seed: 3,
    });
    drawRoadCurvesAndSpecialInfra(
      mock.ctx,
      w,
      w.tiles[40][40],
      640,
      360,
      TILE_W * 1.2,
      TILE_H * 1.2,
      1.2,
      0,
      true,
      true,
      true,
      true,
      0.3,
      0.22,
      '#64748b',
      '#334155',
      nightFactor,
      8
    );
    drawContinuousTransitAndPedestrians(mock.ctx, w, cam, 1280, 720, nightFactor, 8);

    expect(mock.gradientCalls).toBeGreaterThan(0);
    expect(mock.fillStyles.some((c) => c === '#fef9c3' || c === '#fde68a' || c === '#fecaca')).toBe(true);
    expect(mock.nonFiniteArgs).toEqual([]);
    expect(mock.saveDepth).toBe(0);
  });

  it('T1-F11-05: night factor smooth dusk/night/dawn curve', () => {
    expect(getNightModifiers(0.28).nightFactor).toBe(0);
    expect(getNightModifiers(0.76).nightFactor).toBeGreaterThan(0);
    expect(getNightModifiers(0.76).nightFactor).toBeLessThan(getNightModifiers(0.96).nightFactor);
    expect(getNightModifiers(0.96).nightFactor).toBeGreaterThanOrEqual(0.78);
    expect(getNightModifiers(0.14).nightFactor).toBeGreaterThan(0);
  });

  // === F12: Night Modifiers & Procedural Music ===
  it('T1-F12-01: pure getNightModifiers(dayTime) contract', () => {
    const day = getNightModifiers(0.28);
    const night = getNightModifiers(0.96);
    expect(day.isNight).toBe(false);
    expect(day.powerDemandMult).toBe(1);
    expect(night.isNight).toBe(true);
    expect(night.nightFactor).toBeGreaterThan(0.5);
    expect(night.powerDemandMult).toBeGreaterThan(1.0);
    expect(night.commercialNightMult).toBeGreaterThan(1.0);
  });

  it('T1-F12-02: night-time power & commercial/nightlife shifts in sim', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 24;
    civ.residents = 24;
    civ.ordinances.night_markets = true;
    clearRectArena(w, 45, 45, 8, 8, 1, 1, 'grass');
    setStruct(w, 46, 46, 'town_hall', 1, 3);
    setStruct(w, 46, 47, 'power_plant', 1, 3);
    setStruct(w, 46, 45, 'aqueduct', 1, 3);
    placeCompletedRoad(w, [{ x: 47, y: 46 }, { x: 48, y: 46 }, { x: 49, y: 46 }, { x: 50, y: 46 }], 1, 'street', true);
    setStruct(w, 48, 47, 'tavern', 1, 3);
    setStruct(w, 49, 47, 'emporium', 1, 3);

    w.season = 'Spring';
    w.dayTime = 0.28;
    const daySys = evaluateCitySystems(w).get(civ.id)!;
    const dayEcon = computeEconomyBreakdown(w, civ);

    w.dayTime = 0.96;
    const nightSys = evaluateCitySystems(w).get(civ.id)!;
    const nightEcon = computeEconomyBreakdown(w, civ);

    expect(nightEcon.goldPerTick).toBeGreaterThan(dayEcon.goldPerTick);
    expect(nightSys.powerDemand!).toBeGreaterThan(daySys.powerDemand!);
  });

  it('T1-F12-03: SoundEngine master volume & sfx mute', () => {
    const sound = new SoundEngine();
    sound.setMasterVolume(0.4);
    sound.setSfxMuted(false);
    expect(sound.masterVolume).toBeCloseTo(0.4, 5);
    expect(sound.sfxMuted).toBe(false);
  });

  it('T1-F12-04: SoundEngine has no background music API (music removed)', () => {
    const sound = new SoundEngine() as unknown as Record<string, unknown>;
    expect(sound.updateMusic).toBeUndefined();
    expect(sound.setMusicMuted).toBeUndefined();
  });

  it('T1-F12-05: SoundEngine.muted legacy toggle compatibility', () => {
    const sound = new SoundEngine();
    sound.muted = true;
    expect(() => {
      sound.playClick();
    }).not.toThrow();
    expect(sound.muted).toBe(true);
  });

  // === F13: Map-Edge Regional Connections ===
  it('T1-F13-01: map-edge Highway detection (N/E)', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.getChosenCiv().era = 2;
    const edgeX = MAP_SIZE - 1;
    clearRectArena(w, 60, 0, 5, 6, 1, 1, 'grass');
    clearRectArena(w, edgeX - 5, 60, 6, 5, 1, 1, 'grass');
    placeCompletedRoad(w, [{ x: 62, y: 0 }, { x: edgeX, y: 62 }], 1, 'highway');
    const conns = scanBorderConnections(w.tiles);
    expect(conns).toContainEqual(expect.objectContaining({ side: 'N', x: 62, y: 0, kind: 'highway', civId: 1 }));
    expect(conns).toContainEqual(expect.objectContaining({ side: 'E', x: edgeX, y: 62, kind: 'highway', civId: 1 }));
  });

  it('T1-F13-02: map-edge Rail & Sea Lane detection (W/S)', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.getChosenCiv().era = 2;
    const edgeY = MAP_SIZE - 1;
    clearRectArena(w, 0, 48, 6, 5, 1, 1, 'grass');
    setStruct(w, 0, 50, 'rail_track', 1, 3);
    clearRectArena(w, 62, edgeY - 3, 5, 4, 1, 1, 'grass');
    setStruct(w, 64, edgeY, 'canal', 1, 3);
    const conns = scanBorderConnections(w.tiles);
    expect(conns).toContainEqual(expect.objectContaining({ side: 'W', x: 0, y: 50, kind: 'rail', civId: 1 }));
    expect(conns.some((c) => c.side === 'S' && c.x === 64 && c.y === edgeY && c.kind === 'sea')).toBe(true);
  });

  it('T1-F13-03: off-map Power & Goods export contracts', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    const civ = w.getChosenCiv();
    civ.era = 3;
    civ.population = 24;
    civ.residents = 24;
    civ.food = 500;
    civ.stone = 500;
    clearRectArena(w, 0, 65, 16, 6, 1, 1, 'grass');
    setStruct(w, 8, 68, 'town_hall', 1, 3);
    setStruct(w, 7, 67, 'power_plant', 1, 3);
    setStruct(w, 8, 67, 'power_plant', 1, 3);
    for (let dx = 0; dx < 3; dx++) {
      for (let dy = 0; dy < 3; dy++) {
        setStruct(w, 10 + dx, 65 + dy, 'factory', 1, 3);
      }
    }
    placeCompletedRoad(
      w,
      Array.from({ length: 10 }, (_, x) => ({ x, y: 68 })),
      1,
      'highway'
    );
    w.stepWorldTick();
    const exports = w.neighborContracts.filter(
      (c) => c.active && (c.kind === 'export_power' || c.kind === 'export_goods')
    );
    expect(exports.length).toBeGreaterThanOrEqual(1);
    expect(exports.some((c) => c.goldDeltaPerTick > 0)).toBe(true);
  });

  it('T1-F13-04: off-map Food & Stone import contracts', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.food = 5;
    civ.stone = 5;
    civ.gold = 200;
    civ.population = 12;
    civ.residents = 12;
    clearRectArena(w, 0, 66, 12, 5, 1, 1, 'grass');
    setStruct(w, 6, 68, 'town_hall', 1, 3);
    for (let x = 0; x <= 5; x++) {
      setStruct(w, x, 68, 'rail_track', 1, 3);
    }
    w.stepWorldTick();
    const imports = w.neighborContracts.filter(
      (c) => c.active && (c.kind === 'import_food' || c.kind === 'import_stone')
    );
    expect(imports.length).toBeGreaterThanOrEqual(1);
    expect(imports.some((c) => c.ratePerTick > 0)).toBe(true);
  });

  it('T1-F13-05: border link tourism & growth bonus on economy breakdown', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 20;
    civ.residents = 20;
    civ.food = 500;
    civ.stone = 500;
    clearRectArena(w, 0, 66, 12, 5, 1, 1, 'grass');
    setStruct(w, 8, 68, 'town_hall', 1, 3);
    placeCompletedRoad(
      w,
      [
        { x: 5, y: 68 },
        { x: 6, y: 68 },
        { x: 7, y: 68 },
      ],
      1,
      'street'
    );
    setStruct(w, 6, 67, 'tavern', 1, 3);
    setStruct(w, 7, 67, 'emporium', 1, 3);
    evaluateCitySystems(w);
    w.borderConnections = scanBorderConnections(w.tiles);
    const econNoBorder = computeEconomyBreakdown(w, civ);

    placeCompletedRoad(
      w,
      [
        { x: 0, y: 68 },
        { x: 1, y: 68 },
        { x: 2, y: 68 },
        { x: 3, y: 68 },
        { x: 4, y: 68 },
      ],
      1,
      'highway'
    );
    w.borderConnections = scanBorderConnections(w.tiles);
    expect(w.borderConnections.length).toBeGreaterThanOrEqual(1);
    const econWithBorder = computeEconomyBreakdown(w, civ);
    expect(econWithBorder.goldPerTick).toBeGreaterThan(econNoBorder.goldPerTick);
  });

  // === F14: Interactive Mayor/Deity Dilemmas ===
  it("T1-F14-01: milestone triggers World's Fair dilemma", () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 50;
    civ.residents = 50;
    for (let i = 0; i < 5 && w.pendingDilemmas.length === 0; i++) {
      w.stepWorldTick();
    }
    const d = w.pendingDilemmas.find((x) => x.kind === 'worlds_fair');
    expect(d).toBeDefined();
    expect(d!.choices.length).toBeGreaterThanOrEqual(2);
  });

  it('T1-F14-02: maritime milestone triggers Merchant Armada dilemma', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 16; // < 28 so worlds_fair and grand_festival do not shadow merchant_armada
    civ.residents = 16;
    civ.food = 500;
    clearRectArena(w, 0, 40, 12, 8, 1, 1, 'grass');
    carveWaterChannel(w, 0, 42, 6, 4);
    setStruct(w, 8, 42, 'town_hall', 1, 3);
    w.applyToolToTiles('civ_cargo_seaport', [{ x: 6, y: 42 }]);
    for (let i = 0; i < 5 && !w.pendingDilemmas.some((x) => x.kind === 'merchant_armada'); i++) {
      w.stepWorldTick();
    }
    expect(w.pendingDilemmas.some((x) => x.kind === 'merchant_armada')).toBe(true);
  });

  it('T1-F14-03: culture/pantheon milestone triggers Grand Festival dilemma', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    const civ = w.getChosenCiv();
    civ.era = 2; // < 3 so worlds_fair does not shadow grand_festival
    civ.population = 30; // >= 28
    civ.residents = 30;
    civ.health = 75; // >= 65
    civ.food = 500;
    w.faith = 360;
    setStruct(w, 20, 20, 'town_hall', 1, 2);
    setStruct(w, 21, 20, 'shrine', 1, 2);
    setStruct(w, 22, 20, 'amphitheater', 1, 2);
    setStruct(w, 23, 20, 'tavern', 1, 2);
    for (let i = 0; i < 5 && !w.pendingDilemmas.some((x) => x.kind === 'grand_festival'); i++) {
      w.stepWorldTick();
    }
    expect(w.pendingDilemmas.some((x) => x.kind === 'grand_festival')).toBe(true);
  });

  it('T1-F14-04: resolveCivicDilemma applies chosen outcome', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 50;
    civ.residents = 50;
    w.stepWorldTick();
    const d = w.pendingDilemmas[0];
    expect(d).toBeDefined();
    const chronicleBefore = w.chronicle.length;
    const res = w.resolveCivicDilemma(d.id, d.choices[0].id);
    expect(res).toBe(true);
    expect(w.pendingDilemmas.some((x) => x.id === d.id)).toBe(false);
    expect(w.chronicle.length).toBeGreaterThan(chronicleBefore);
  });

  it('T1-F14-05: pending & resolved dilemmas persist in Snapshot', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    w.units = [];
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 50;
    civ.residents = 50;
    civ.health = 75;
    civ.food = 500;
    setStruct(w, 20, 20, 'town_hall', 1, 3);
    w.stepWorldTick(); // triggers worlds_fair
    const dResolved = w.pendingDilemmas[0];
    expect(dResolved?.id).toBe('worlds_fair');
    expect(w.resolveCivicDilemma(dResolved.id, dResolved.choices[1].id)).toBe(true);

    w.stepWorldTick(); // triggers grand_festival
    const dPending = w.pendingDilemmas[0];
    expect(dPending?.id).toBe('grand_festival');

    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.pendingDilemmas.some((x) => x.id === dPending.id)).toBe(true);
    expect(loaded.resolvedDilemmaIds).toContain(dResolved.id);
    loaded.stepWorldTick();
    expect(loaded.pendingDilemmas.some((x) => x.id === dResolved.id)).toBe(false);
  }, 15_000);

  // === F15: Cross-Civilization Residency & Economy ===
  it('T1-F15-01: isNonHostileRelation predicate', () => {
    expect(isNonHostileRelation('neutral')).toBe(true);
    expect(isNonHostileRelation('trade')).toBe(true);
    expect(isNonHostileRelation('alliance')).toBe(true);
    expect(isNonHostileRelation('war')).toBe(false);
  });

  it('T1-F15-02: cross-civ road & rail commuting', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.civs[2].isAlive = false;
    const civ1 = w.civs[0];
    const civ2 = w.civs[1];
    civ1.era = 2;
    civ2.era = 2;
    civ1.population = 50;
    civ1.residents = 50;
    civ2.population = 8;
    civ2.residents = 8;
    w.setDiplomacy(1, 2, 'neutral');

    clearRectArena(w, 40, 40, 10, 6, 1, 1, 'grass');
    clearRectArena(w, 50, 40, 10, 6, 2, 1, 'grass');
    setStruct(w, 41, 42, 'town_hall', 1, 3);
    for (let x = 42; x <= 44; x++) setStruct(w, x, 41, 'apartment', 1, 3);
    setStruct(w, 43, 43, 'train_station', 1, 3);
    setStruct(w, 58, 42, 'town_hall', 2, 3);
    for (let x = 55; x <= 57; x++) setStruct(w, x, 41, 'factory', 2, 3);
    setStruct(w, 56, 43, 'train_station', 2, 3);
    placeCompletedRoad(
      w,
      Array.from({ length: 16 }, (_, i) => ({ x: 42 + i, y: 42 })),
      1
    );
    for (let x = 50; x <= 57; x++) w.tiles[42][x].ownerCivId = 2;
    for (let x = 44; x <= 55; x++) {
      setStruct(w, x, 43, 'rail_track', x < 50 ? 1 : 2, 3);
    }

    const reports = evaluateCitySystems(w);
    const c1 = reports.get(1)!.crossCivLabor!;
    const c2 = reports.get(2)!.crossCivLabor!;
    expect(c1.residentsWorkingAbroad).toBeGreaterThan(0);
    expect(c2.foreignWorkersIn).toBeGreaterThan(0);
    expect(c1.roadCommuters + c1.railCommuters).toBeGreaterThan(0);
  });

  it('T1-F15-03: cross-civ ferry commuting across sea', () => {
    const w = createIsolatedWorld('twin_continents', 2026);
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.civs[2].isAlive = false;
    const civ1 = w.civs[0];
    const civ2 = w.civs[1];
    civ1.era = 2;
    civ2.era = 2;
    civ1.population = 50;
    civ1.residents = 50;
    civ2.population = 8;
    civ2.residents = 8;
    w.setDiplomacy(1, 2, 'trade');

    carveWaterChannel(w, 56, 52, 14, 7);
    setStruct(w, 53, 55, 'town_hall', 1, 3);
    placeCompletedRoad(w, [{ x: 54, y: 55 }], 1);
    setStruct(w, 54, 54, 'apartment', 1, 3);
    setStruct(w, 55, 55, 'ferry_terminal', 1, 3);

    setStruct(w, 72, 55, 'town_hall', 2, 3);
    placeCompletedRoad(w, [{ x: 71, y: 55 }], 2);
    for (let y = 53; y <= 56; y++) {
      if (y !== 55) setStruct(w, 72, y, 'factory', 2, 3);
    }
    setStruct(w, 70, 55, 'ferry_terminal', 2, 3);

    const reports = evaluateCitySystems(w);
    expect(reports.get(1)!.crossCivLabor!.ferryCommuters).toBeGreaterThan(0);
    expect(reports.get(2)!.crossCivLabor!.foreignWorkersIn).toBeGreaterThan(0);
  });

  it('T1-F15-04: cross-civ shared labor & wage/tax economy', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.civs[2].isAlive = false;
    const civ1 = w.civs[0];
    const civ2 = w.civs[1];
    civ1.era = 2;
    civ2.era = 2;
    civ1.population = 50;
    civ1.residents = 50;
    civ2.population = 8;
    civ2.residents = 8;
    w.setDiplomacy(1, 2, 'alliance');

    setStruct(w, 41, 42, 'town_hall', 1, 3);
    for (let x = 42; x <= 44; x++) setStruct(w, x, 41, 'apartment', 1, 3);
    setStruct(w, 58, 42, 'town_hall', 2, 3);
    for (let x = 55; x <= 57; x++) setStruct(w, x, 41, 'factory', 2, 3);
    placeCompletedRoad(
      w,
      Array.from({ length: 16 }, (_, i) => ({ x: 42 + i, y: 42 })),
      1
    );
    for (let x = 50; x <= 57; x++) w.tiles[42][x].ownerCivId = 2;

    const reports = evaluateCitySystems(w);
    w.stepWorldTick();
    const c1 = reports.get(1)!.crossCivLabor!;
    expect(c1.sharedLaborPool).toBeGreaterThan(0);
    expect(c1.netWageTaxGold).not.toBe(0);
  });

  it('T1-F15-05: war blocks all cross-civ commuting & labor', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.civs[2].isAlive = false;
    const civ1 = w.civs[0];
    const civ2 = w.civs[1];
    civ1.era = 2;
    civ2.era = 2;
    civ1.population = 50;
    civ1.residents = 50;
    civ2.population = 8;
    civ2.residents = 8;
    w.setDiplomacy(1, 2, 'alliance');
    setStruct(w, 41, 42, 'town_hall', 1, 3);
    setStruct(w, 42, 41, 'apartment', 1, 3);
    setStruct(w, 58, 42, 'town_hall', 2, 3);
    for (let x = 55; x <= 57; x++) setStruct(w, x, 41, 'factory', 2, 3);
    placeCompletedRoad(
      w,
      Array.from({ length: 16 }, (_, i) => ({ x: 42 + i, y: 42 })),
      1
    );
    for (let x = 50; x <= 57; x++) w.tiles[42][x].ownerCivId = 2;
    expect(evaluateCitySystems(w).get(1)!.crossCivLabor!.residentsWorkingAbroad).toBeGreaterThan(0);

    w.setDiplomacy(1, 2, 'war');
    const reports = evaluateCitySystems(w);
    expect(reports.get(1)!.crossCivLabor!.residentsWorkingAbroad).toBe(0);
    expect(reports.get(2)!.crossCivLabor!.foreignWorkersIn).toBe(0);
    expect(reports.get(1)!.crossCivLabor!.roadCommuters).toBe(0);
    expect(reports.get(1)!.crossCivLabor!.railCommuters).toBe(0);
    expect(reports.get(1)!.crossCivLabor!.ferryCommuters).toBe(0);
  });

  // === F16: Patron Deity Aspects & Festivals ===
  it('T1-F16-01: select each of 4 Patron Deity Aspects', () => {
    for (const aspect of DEITY_ASPECT_ORDER) {
      const w = createIsolatedWorld();
      w.infiniteMana = true;
      expect(DEITY_ASPECT_DEFS[aspect].id).toBe(aspect);
      expect(w.selectDeityAspect(aspect)).toBe(true);
      expect(w.deityAspect).toBe(aspect);
      expect(w.deityPerkTier).toBeGreaterThanOrEqual(1);
    }
  });

  it('T1-F16-02: unlockable passive perk tiers', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.selectDeityAspect('sun_architect');
    expect(w.deityPerkTier).toBe(1);
    const tier1Mod = getDeityModifiers('sun_architect', 1);
    w.getChosenCiv().era = 3;
    w.stepWorldTick();
    expect(w.deityPerkTier).toBeGreaterThan(1);
    expect(getDeityModifiers('sun_architect', w.deityPerkTier).faithRateMult).toBeGreaterThan(
      tier1Mod.faithRateMult
    );
  });

  it('T1-F16-03: aspect switching with Faith cost & chronicle log', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = false;
    w.faith = 400;
    expect(w.selectDeityAspect('sun_architect')).toBe(true);
    const faithBefore = w.faith;
    const res = w.selectDeityAspect('ocean_sovereign');
    expect(res).toBe(true);
    expect(w.deityAspect).toBe('ocean_sovereign');
    expect(w.faith).toBeLessThan(faithBefore);
    expect(w.chronicle.some((e) => e.text.includes('Ocean Sovereign'))).toBe(true);
  });

  it('T1-F16-04: trigger Street Festival & spawn parade_float', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = false;
    w.faith = 300;
    w.getChosenCiv().gold = 200;
    w.selectDeityAspect('sun_architect');
    const res = w.triggerStreetFestival();
    expect(res).toBe(true);
    expect(w.activeFestivalTimer).toBeGreaterThan(0);
    expect(w.units.some((u) => u.civId === 1 && u.role === 'parade_float')).toBe(true);
    expect(w.effects.some((e) => e.type === 'fireworks')).toBe(true);
  });

  it('T1-F16-05: Deity Aspect & festival state round-trip', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = false;
    w.faith = 300;
    w.selectDeityAspect('sun_architect');
    expect(w.triggerStreetFestival()).toBe(true);
    const tierBefore = w.deityPerkTier;
    const timerBefore = w.activeFestivalTimer;
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.deityAspect).toBe('sun_architect');
    expect(loaded.deityPerkTier).toBe(tierBefore);
    expect(loaded.activeFestivalTimer).toBe(timerBefore);
  });

  // === F17: Bespoke 3x3-4x4 Era Mega-Wonders ===
  it('T1-F17-01: MEGA_WONDER_DEFS & getFixedMultiTileDims', () => {
    expect(MEGA_WONDER_ORDER.length).toBeGreaterThanOrEqual(4);
    const dimsList = MEGA_WONDER_ORDER.map((id) => getFixedMultiTileDims(id));
    expect(dimsList).toContainEqual({ w: 3, h: 3 });
    expect(dimsList).toContainEqual({ w: 4, h: 4 });
    for (const id of MEGA_WONDER_ORDER) {
      const def = MEGA_WONDER_DEFS[id];
      expect(isMegaWonder(def.type)).toBe(true);
      expect(def.minEra).toBeGreaterThanOrEqual(2);
      expect(DEITY_ASPECT_ORDER).toContain(def.favoredAspect);
    }
  });

  it('T1-F17-02: place 3x3 Era Mega-Wonder', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 45, 45, 5, 5, 1, 1, 'grass');
    const mega3Tool = `civ_${MEGA_WONDER_DEFS.solar_colossus.type}` as ToolId;
    const res = w.applyToolToTiles(mega3Tool, [{ x: 46, y: 46 }]);
    expect(res.appliedCount).toBe(1);
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        const cell = w.tiles[46 + dy][46 + dx];
        expect(cell.structure).toBe('solar_colossus');
        expect(cell.multiTileSize).toEqual({ w: 3, h: 3 });
        expect(cell.multiTileOrigin).toEqual({ x: 46, y: 46 });
      }
    }
  });

  it('T1-F17-03: place 4x4 Era Mega-Wonder', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 45, 45, 6, 6, 1, 1, 'grass');
    const mega4Tool = `civ_${MEGA_WONDER_DEFS.world_tree_sanctum.type}` as ToolId;
    const res = w.applyToolToTiles(mega4Tool, [{ x: 46, y: 46 }]);
    expect(res.appliedCount).toBe(1);
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const cell = w.tiles[46 + dy][46 + dx];
        expect(cell.structure).toBe('world_tree_sanctum');
        expect(cell.multiTileSize).toEqual({ w: 4, h: 4 });
        expect(cell.multiTileOrigin).toEqual({ x: 46, y: 46 });
      }
    }
  });

  it('T1-F17-04: Deity affinity synergy bonus on Mega-Wonder', () => {
    const setupPreview = (aspect: DeityAspectId | null) => {
      const w = createIsolatedWorld();
      w.infiniteMana = false;
      seedStockpiles(w, 1);
      w.getChosenCiv().era = 3;
      clearRectArena(w, 45, 45, 5, 5, 1, 1, 'grass');
      if (aspect) w.selectDeityAspect(aspect);
      const tool = `civ_${MEGA_WONDER_DEFS.solar_colossus.type}` as ToolId;
      return w.previewToolDetails(tool, w.computeDragTiles(tool, { x: 46, y: 46 }, { x: 46, y: 46 }));
    };
    const noMatch = setupPreview(null);
    const match = setupPreview(MEGA_WONDER_DEFS.solar_colossus.favoredAspect);
    expect(match.woodCost).toBeLessThan(noMatch.woodCost);
    expect(match.stoneCost).toBeLessThan(noMatch.stoneCost);
    expect(match.goldCost).toBeLessThan(noMatch.goldCost);
    expect(match.totalFaith).toBeLessThan(noMatch.totalFaith);
  });

  it('T1-F17-05: Mega-Wonder combat capture & victory tracking', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 45, 45, 5, 5, 1, 1, 'grass');
    expect(w.applyToolToTiles('civ_solar_colossus', [{ x: 46, y: 46 }]).appliedCount).toBe(1);
    const v = w.evaluateVictories(true);
    expect(v.some((p) => p.type === 'wonder' && p.current >= 1)).toBe(true);

    handleStructureDefeatedInCombat(w, 47, 47, 2, false);
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        const cell = w.tiles[46 + dy][46 + dx];
        expect(cell.structure).toBe('solar_colossus');
        expect(cell.ownerCivId).toBe(2);
        expect(cell.multiTileOrigin).toEqual({ x: 46, y: 46 });
      }
    }
  });

  // === F18: Modern Web, Port 5189 & Snapshot Compatibility ===
  it('T1-F18-01: dev port 5189 & canonical grid dimensions across M1-M3', async () => {
    const fsMod = await getNodeFs();
    const pkg = JSON.parse(fsMod.readFileSync(`${REPO_ROOT_PATH}package.json`, 'utf8')) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.dev).toContain('--port 5189');
    expect(MAP_SIZE).toBe(256);
    expect(TILE_W).toBe(48);
    expect(TILE_H).toBe(24);
    const settledFiles = [
      ...(await listTsFiles('src/sim')),
      ...(await listTsFiles('src/render/architecture')),
      `${REPO_ROOT_PATH}src/audio.ts`,
      `${REPO_ROOT_PATH}src/types.ts`,
      `${REPO_ROOT_PATH}src/render/routeQuery.ts`,
      `${REPO_ROOT_PATH}src/render/urbanFabric.ts`,
      `${REPO_ROOT_PATH}src/render/buildingDetails.ts`,
    ];
    for (const file of settledFiles) {
      const content = fsMod.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/localhost:(?!5189)\d{4}|--port\s+(?!5189)\d{4}/);
    }
  });

  it('T1-F18-02: legacy v1-v5 snapshot backward compatibility', () => {
    const w = createIsolatedWorld();
    const snap = w.toSnapshot() as unknown as Record<string, unknown>;
    snap.version = 5;
    delete snap.borderConnections;
    delete snap.activeDilemma;
    delete snap.resolvedDilemmaIds;
    delete snap.deityAspect;
    delete snap.festivalTimer;
    delete snap.festivalCooldown;
    if (Array.isArray(snap.civs)) {
      for (const c of snap.civs as Array<Record<string, unknown>>) {
        delete c.deityAspect;
        delete c.deityPerkTier;
        delete c.deitySwitchCooldown;
        delete c.festivalTimer;
        delete c.festivalCooldown;
        delete c.neighborContracts;
        delete c.crossCivLabor;
      }
    }
    const loaded = WorldState.deserialize(JSON.stringify(snap));
    expect(loaded.deityAspect).toBeNull();
    expect(Array.isArray(loaded.neighborContracts)).toBe(true);
    expect(Array.isArray(loaded.pendingDilemmas)).toBe(true);
  });

  it('T1-F18-03: v6 snapshot full round-trip fidelity', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.getChosenCiv().era = 3;
    w.month = 11;
    w.season = 'Winter';
    w.dayTime = 0.96;
    clearRectArena(w, 0, 40, 14, 10, 1, 1, 'grass');
    carveWaterChannel(w, 0, 44, 4, 4);
    w.applyToolToTiles('civ_canal', [{ x: 4, y: 45 }, { x: 5, y: 45 }]);
    w.applyToolToTiles('civ_drawbridge', [{ x: 5, y: 45 }]);
    w.applyToolToTiles('civ_ferry_terminal', [{ x: 4, y: 43 }]);
    w.applyToolToTiles('civ_cargo_seaport', [{ x: 6, y: 43 }]);
    placeCompletedRoad(w, [{ x: 0, y: 41 }, { x: 1, y: 41 }], 1, 'highway');
    w.applyToolToTiles('civ_solar_colossus', [{ x: 8, y: 41 }]);
    w.selectDeityAspect('ocean_sovereign');
    w.triggerStreetFestival();
    w.borderConnections = scanBorderConnections(w.tiles);

    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.toSnapshot().version).toBeGreaterThanOrEqual(6);
    expect(loaded.season).toBe('Winter');
    expect(loaded.dayTime).toBeCloseTo(0.96, 4);
    expect(loaded.deityAspect).toBe('ocean_sovereign');
    expect(loaded.activeFestivalTimer).toBeGreaterThan(0);
    expect(loaded.borderConnections.length).toBeGreaterThan(0);
  });

  it('T1-F18-04: dilemma contract & headless routeQuery overlay across F6/F7/F8/F13/F15', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.setDiplomacy(1, 2, 'trade');
    const civ = w.getChosenCiv();
    civ.era = 3;
    civ.population = 50;
    civ.residents = 50;
    clearRectArena(w, 0, 40, 22, 10, 1, 1, 'grass');
    carveWaterChannel(w, 6, 43, 8, 4);
    setStruct(w, 2, 42, 'town_hall', 1, 3);
    const ft1 = setStruct(w, 5, 44, 'ferry_terminal', 1, 3);
    setStruct(w, 14, 44, 'ferry_terminal', 2, 3);
    placeCompletedRoad(w, [{ x: 0, y: 42 }, { x: 1, y: 42 }], 1, 'highway');
    w.borderConnections = scanBorderConnections(w.tiles);
    evaluateCitySystems(w);

    const dilemma = evaluateMilestoneDilemma(w, civ, w.borderConnections, []);
    expect(dilemma).not.toBeNull();
    expect(dilemma!.id.length).toBeGreaterThan(0);
    expect(dilemma!.title.length).toBeGreaterThan(0);
    expect(dilemma!.description.length).toBeGreaterThan(0);
    expect(dilemma!.choices.length).toBeGreaterThanOrEqual(2);

    w.pendingDilemmas = [dilemma!];
    w.activeDilemma = dilemma;
    const restored = WorldState.deserialize(w.serialize());
    expect(restored.activeDilemma?.id).toBe(dilemma!.id);
    expect(restored.pendingDilemmas.length).toBe(1);

    expect(canInspectRoutesOnTile(ft1)).toBe(true);
    const links = computeRouteQueryLinks(w, ft1);
    expect(links.length).toBeGreaterThan(0);
    const mock = createMockCtx();
    drawRouteQueryOverlay(mock.ctx, w, { x: 5, y: 44, zoom: 1, rotation: 0 }, 1280, 720, { x: 5, y: 44 }, 2.5);
    expect(mock.strokeCalls).toBeGreaterThan(0);
    expect(mock.saveDepth).toBe(0);
    expect(mock.nonFiniteArgs).toEqual([]);
  });

  it('T1-F18-05: landmark, Mega-Wonder & era-gating unlock contracts', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = false;
    const civ = w.getChosenCiv();
    civ.era = 1;
    civ.population = 10;

    expect(getLandmarkUnlockStatus(w, civ, 'spaceport').unlocked).toBe(false);
    expect(getLandmarkUnlockStatus(w, civ, 'mayors_manor').unlocked).toBe(false);
    const colossusLocked = getMegaWonderUnlockStatus(w, civ, 'solar_colossus', null);
    expect(colossusLocked.unlocked).toBe(false);
    expect(colossusLocked.reason).toContain('Requires');

    civ.era = 3;
    expect(getLandmarkUnlockStatus(w, civ, 'spaceport').unlocked).toBe(true);
    expect(getMegaWonderUnlockStatus(w, civ, 'world_tree_sanctum', 'verdant_shepherd')).toEqual(
      expect.objectContaining({ unlocked: true, affinityDiscount: 0.2 })
    );

    w.infiniteMana = true;
    civ.era = 1;
    expect(getLandmarkUnlockStatus(w, civ, 'spaceport').unlocked).toBe(true);
    expect(getMegaWonderUnlockStatus(w, civ, 'world_tree_sanctum', null).unlocked).toBe(true);
  });
});

describe('IsoPantheon Expansion E2E — Tier 2: Boundary, Corner Cases & Negative Tests (90 tests)', () => {
  // === F1 Boundaries ===
  it('T2-F01-01: out-of-bounds drag endpoint is rejected/clamped within [0, MAP_SIZE-1]', () => {
    const w = createIsolatedWorld();
    const edge = MAP_SIZE - 2;
    const oobCoords = w.computeDragTiles('civ_apartment', { x: edge, y: edge }, { x: MAP_SIZE + 7, y: MAP_SIZE + 7 });
    expect(oobCoords).toEqual([]);
    const edgeCoords = w.computeDragTiles('civ_world_tree_sanctum', { x: edge, y: edge }, { x: edge, y: edge });
    expect(edgeCoords.length).toBe(4);
    expect(edgeCoords.every((c) => c.x >= 0 && c.x < MAP_SIZE && c.y >= 0 && c.y < MAP_SIZE)).toBe(true);
  });

  it('T2-F01-02: negative coordinates end returns empty array', () => {
    const w = createIsolatedWorld();
    const coords = w.computeDragTiles('civ_road', { x: 2, y: 2 }, { x: -3, y: -1 });
    expect(coords).toEqual([]);
  });

  it('T2-F01-03: reverse drag (end < start) for 4x4', () => {
    const w = createIsolatedWorld();
    const coords = w.computeDragTiles('civ_emporium', { x: 33, y: 33 }, { x: 30, y: 30 });
    expect(coords.length).toBe(16);
    expect(Math.min(...coords.map((c) => c.x))).toBe(30);
    expect(Math.max(...coords.map((c) => c.x))).toBe(33);
    expect(Math.min(...coords.map((c) => c.y))).toBe(30);
    expect(Math.max(...coords.map((c) => c.y))).toBe(33);
  });

  it('T2-F01-04: oversized 10x10 building drag clamped to max 4x4 (16 tiles)', () => {
    const w = createIsolatedWorld();
    const coords = w.computeDragTiles('civ_factory', { x: 20, y: 20 }, { x: 30, y: 30 });
    expect(coords.length).toBe(16);
  });

  it('T2-F01-05: civ_road blockGrid ring limit & hollow interior', () => {
    const w = createIsolatedWorld();
    const coords = w.computeDragTiles('civ_road', { x: 0, y: 0 }, { x: 40, y: 40 }, { blockGrid: true });
    expect(coords.length).toBeGreaterThan(0);
    expect(coords.length).toBeLessThanOrEqual(128);
    expect(coords).not.toContainEqual({ x: 20, y: 20 });
  });

  // === F2 Boundaries ===
  it('T2-F02-01: empty coords = [] returns zeroed preview without throwing', () => {
    const w = createIsolatedWorld();
    const d = w.previewToolDetails('civ_house', []);
    expect(d.validTiles).toBe(0);
    expect(d.totalFaith).toBe(0);
    expect(d.woodCost).toBe(0);
    expect(d.stoneCost).toBe(0);
    expect(d.goldCost).toBe(0);
    expect(d.housingDelta).toBe(0);
    expect(d.jobsDelta).toBe(0);
  });

  it('T2-F02-02: invalid water site for land building reports Blocked', () => {
    const w = createIsolatedWorld();
    carveWaterChannel(w, 40, 40, 2, 2);
    const d = w.previewToolDetails('civ_house', [{ x: 40, y: 40 }]);
    expect(d.validTiles).toBe(0);
    expect(d.housingDelta).toBe(0);
    expect(d.label.toLowerCase()).toContain('blocked');
  });

  it('T2-F02-03: infiniteMana = true zeroes displayed costs', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 2;
    clearRectArena(w, 39, 39, 3, 3, 1, 1, 'grass');
    const d = w.previewToolDetails('civ_wonder', [{ x: 40, y: 40 }]);
    expect(d.totalFaith).toBe(0);
    expect(d.woodCost).toBe(0);
    expect(d.stoneCost).toBe(0);
    expect(d.goldCost).toBe(0);
    expect(d.validTiles).toBe(1);
  });

  it('T2-F02-04: era-locked road style preview reports Requires', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = false;
    w.getChosenCiv().era = 1;
    w.activeRoadStyle = 'highway';
    clearRectArena(w, 39, 39, 3, 3, 1, 1, 'grass');
    const d = w.previewToolDetails('civ_road', [{ x: 40, y: 40 }]);
    expect(d.validTiles).toBe(0);
    expect(d.label).toContain('Requires');
  });

  it('T2-F02-05: non-build command tools (inspect, pan) return zeroed details', () => {
    const w = createIsolatedWorld();
    for (const tool of ['inspect', 'pan'] as const) {
      const d = w.previewToolDetails(tool, [{ x: 24, y: 68 }]);
      expect(d.validTiles).toBe(0);
      expect(d.totalFaith).toBe(0);
      expect(d.woodCost).toBe(0);
      expect(d.housingDelta).toBe(0);
      expect(d.jobsDelta).toBe(0);
    }
  });

  // === F3 Boundaries ===
  it('T2-F03-01: non-service buildings return null service radius', () => {
    expect(getStructureServiceRadius('house')).toBeNull();
    expect(getStructureServiceRadius('road')).toBeNull();
    expect(getStructureServiceRadius('none')).toBeNull();
  });

  it('T2-F03-02: minimum budget clamp (50%)', () => {
    const w = createIsolatedWorld();
    w.setDepartmentBudget(1, 'firePolice', 10);
    expect(getStructureServiceRadius('fire_station', w.getChosenCiv())).toBe(6);
  });

  it('T2-F03-03: maximum budget clamp (150%)', () => {
    const w = createIsolatedWorld();
    w.setDepartmentBudget(1, 'firePolice', 300);
    expect(getStructureServiceRadius('fire_station', w.getChosenCiv())).toBe(18);
  });

  it('T2-F03-04: undefined civ falls back to 100% budget', () => {
    expect(getStructureServiceRadius('fire_station', undefined)).toBe(12);
  });

  it('T2-F03-05: service structures at map corner (0, 0) evaluate without OOB errors', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearRectArena(w, 0, 0, 5, 5, 1, 1, 'grass');
    setStruct(w, 0, 0, 'hospital', 1, 3);
    setStruct(w, 0, 1, 'recycling_center', 1, 3);
    setStruct(w, 2, 2, 'house', 1, 3);
    expect(() => evaluateCitySystems(w)).not.toThrow();
    expect(w.tiles[2][2].sanitationCoverage).toBe(true);
    expect(Number.isFinite(w.tiles[2][2].landValue)).toBe(true);
  });

  // === F4 Boundaries ===
  it('T2-F04-01: incomplete blueprint (buildProgress < 100) delays missingUtility until complete', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearRectArena(w, 50, 50, 6, 6, 1, 1, 'grass');
    const h = setStruct(w, 52, 52, 'house', 1, 1);
    h.buildProgress = 12;
    expect(() => evaluateCitySystems(w)).not.toThrow();
    expect(h.missingUtility).toBe('none');
    h.buildProgress = 100;
    evaluateCitySystems(w);
    expect(h.missingUtility).toBe('road');
  });

  it('T2-F04-02: early Era I (era = 1, pop = 8) exempts water/power', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass', 10);
    const civ = w.getChosenCiv();
    civ.era = 1;
    civ.population = 8;
    civ.residents = 8;
    clearRectArena(w, 50, 50, 8, 8, 1, 1, 'grass', 10);
    setStruct(w, 51, 51, 'town_hall', 1, 1);
    placeCompletedRoad(w, [{ x: 52, y: 51 }, { x: 53, y: 51 }], 1);
    setStruct(w, 52, 52, 'farm', 1, 1);
    const h = setStruct(w, 53, 52, 'house', 1, 1);
    evaluateCitySystems(w);
    expect(h.roadConnected).toBe(true);
    expect(h.missingUtility).toBe('none');
  });

  it('T2-F04-03: utility priority order road > water > power > job', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass', 10);
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 60;
    civ.residents = 60;
    clearRectArena(w, 50, 50, 10, 10, 1, 1, 'grass', 10);
    setStruct(w, 51, 51, 'town_hall', 1, 3);
    const h = setStruct(w, 55, 52, 'house', 1, 3);

    evaluateCitySystems(w);
    expect(h.missingUtility).toBe('road');

    placeCompletedRoad(
      w,
      [
        { x: 52, y: 51 },
        { x: 53, y: 51 },
        { x: 54, y: 51 },
        { x: 55, y: 51 },
      ],
      1
    );
    evaluateCitySystems(w);
    expect(h.missingUtility).toBe('water');

    setStruct(w, 52, 52, 'aqueduct', 1, 3);
    for (let x = 52; x <= 55; x++) w.tiles[51][x].waterPipe = true;
    evaluateCitySystems(w);
    expect(h.missingUtility).toBe('power');

    setStruct(w, 53, 52, 'power_plant', 1, 3);
    evaluateCitySystems(w);
    expect(h.missingUtility).toBe('job');
  });

  it('T2-F04-04: multi-tile 4x4 partial starvation syncs across all 16 cells', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass', 10);
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 50;
    civ.residents = 50;
    clearRectArena(w, 48, 48, 10, 10, 1, 1, 'grass', 10);
    setStruct(w, 49, 50, 'town_hall', 1, 3);
    placeCompletedRoad(w, [{ x: 50, y: 50 }], 1);
    const aptCoords = w.computeDragTiles('civ_apartment', { x: 50, y: 51 }, { x: 53, y: 54 });
    expect(w.applyToolToTiles('civ_apartment', aptCoords).appliedCount).toBe(1);
    evaluateCitySystems(w);
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        expect(w.tiles[51 + dy][50 + dx].missingUtility).toBe('water');
      }
    }
  });

  it('T2-F04-05: rival building power/water shortage does not leak across borders', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass', 10);
    w.civs[0].era = 2;
    w.civs[0].population = 45;
    w.civs[1].era = 2;
    w.civs[1].population = 45;
    w.civs[1].residents = 45;

    setStruct(w, 49, 50, 'town_hall', 1, 3);
    setStruct(w, 49, 51, 'power_plant', 1, 3);
    setStruct(w, 49, 49, 'aqueduct', 1, 3);
    placeCompletedRoad(w, [{ x: 50, y: 50 }], 1, 'street', true);
    setStruct(w, 51, 50, 'town_hall', 2, 3);
    placeCompletedRoad(w, [{ x: 52, y: 50 }], 2);
    const rivalHouse = setStruct(w, 52, 51, 'house', 2, 3);

    evaluateCitySystems(w);
    expect(w.tiles[50][50].powered).toBe(true);
    expect(rivalHouse.powered).toBe(false);
    expect(rivalHouse.missingUtility).toBe('water');
  });

  // === F5 Boundaries ===
  it('T2-F05-01: partial overlap with historic tile aborts 4x4 placement', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 50, 50, 4, 4, 1, 1, 'grass');
    const hist = setStruct(w, 52, 52, 'house', 1, 3);
    hist.historic = true;
    const coords = w.computeDragTiles('civ_apartment', { x: 50, y: 50 }, { x: 53, y: 53 });
    const res = w.applyToolToTiles('civ_apartment', coords);
    expect(res.appliedCount).toBe(0);
    expect(w.tiles[52][52].structure).toBe('house');
  });

  it('T2-F05-02: partial overlap with rival structure aborts 2x2 placement', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 2;
    clearRectArena(w, 50, 50, 4, 4, 1, 1, 'grass');
    setStruct(w, 51, 51, 'house', 2, 3);
    const coords = w.computeDragTiles('civ_bank', { x: 50, y: 50 }, { x: 51, y: 51 });
    const res = w.applyToolToTiles('civ_bank', coords);
    expect(res.appliedCount).toBe(0);
    expect(w.tiles[51][51].structure).toBe('house');
    expect(w.tiles[51][51].ownerCivId).toBe(2);
  });

  it('T2-F05-03: smite_clear strips a buried waterPipe first, then removes the road and its subway station in one click', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 50, 50, 3, 3, 1, 1, 'grass');
    const t = setStruct(w, 50, 50, 'road', 1, 3);
    t.hasSubwayStation = true;
    t.waterPipe = true;

    expect(w.applyToolToTiles('smite_clear', [{ x: 50, y: 50 }]).appliedCount).toBe(1);
    expect(t.waterPipe).toBe(false);
    expect(t.structure).toBe('road');

    // Changed from the old station-first sequence: the station no longer costs its own click (road bug fix).
    expect(w.applyToolToTiles('smite_clear', [{ x: 50, y: 50 }]).appliedCount).toBe(1);
    expect(t.hasSubwayStation).toBe(false);
    expect(t.structure).toBe('none');
  });

  it('T2-F05-04: sole town_hall protected from smite_clear', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    const hall = setStruct(w, 50, 50, 'town_hall', 1, 1);
    const res = w.applyToolToTiles('smite_clear', [{ x: 50, y: 50 }]);
    expect(res.appliedCount).toBe(0);
    expect(hall.structure).toBe('town_hall');
  });

  it('T2-F05-05: 4x4 on uneven elevation (1 and 2) rejected', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 2;
    clearRectArena(w, 50, 50, 4, 4, 1, 1, 'grass');
    w.tiles[52][52].elevation = 2;
    const coords = w.computeDragTiles('civ_factory', { x: 50, y: 50 }, { x: 53, y: 53 });
    expect(w.applyToolToTiles('civ_factory', coords).appliedCount).toBe(0);
  });

  // === F6 Boundaries ===
  it('T2-F06-01: ferry distance < 4 tiles rejected', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    clearRectArena(w, 40, 45, 10, 5, 1, 1, 'grass');
    carveWaterChannel(w, 44, 45, 2, 5);
    setStruct(w, 43, 47, 'ferry_terminal', 1, 2);
    setStruct(w, 46, 47, 'ferry_terminal', 1, 2); // d = 3 < 4
    evaluateCitySystems(w);
    expect(w.transitLines.filter((l) => l.mode === 'ferry').length).toBe(0);
  });

  it('T2-F06-02: ferry distance > 105 tiles rejected', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    carveWaterChannel(w, 10, 59, 106, 3);
    setStruct(w, 9, 60, 'ferry_terminal', 1, 2);
    setStruct(w, 116, 60, 'ferry_terminal', 1, 2); // d = 107 > 105
    evaluateCitySystems(w);
    expect(w.transitLines.filter((l) => l.mode === 'ferry').length).toBe(0);
  });

  it('T2-F06-03: ferry terminal on landlocked tile (no adjacent water) rejected', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 2;
    clearRectArena(w, 50, 50, 5, 5, 1, 1, 'grass');
    expect(w.applyToolToTiles('civ_ferry_terminal', [{ x: 52, y: 52 }]).appliedCount).toBe(0);
  });

  it('T2-F06-04: fixed bridge blocks ferry pathing', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    carveWaterChannel(w, 45, 49, 11, 3);
    for (let y = 49; y <= 51; y++) {
      setStruct(w, 50, y, 'bridge', 1, 2);
    }
    setStruct(w, 44, 50, 'ferry_terminal', 1, 2);
    setStruct(w, 56, 50, 'ferry_terminal', 1, 2);
    evaluateCitySystems(w);
    expect(w.transitLines.filter((l) => l.mode === 'ferry').length).toBe(0);
  });

  it('T2-F06-05: destroying one ferry_terminal tears down line cleanly', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    clearRectArena(w, 40, 45, 22, 6, 1, 1, 'grass');
    carveWaterChannel(w, 44, 45, 14, 6);
    setStruct(w, 43, 47, 'ferry_terminal', 1, 2);
    setStruct(w, 58, 47, 'ferry_terminal', 1, 2);
    w.stepWorldTick();
    expect(w.transitLines.filter((l) => l.mode === 'ferry').length).toBeGreaterThanOrEqual(1);

    expect(w.applyToolToTiles('smite_clear', [{ x: 58, y: 47 }]).appliedCount).toBe(1);
    evaluateCitySystems(w);
    expect(() => w.stepRealtime(0.25)).not.toThrow();
    expect(w.transitLines.filter((l) => l.mode === 'ferry').length).toBe(0);
  });

  // === F7 Boundaries ===
  it('T2-F07-01: landlocked 2x2 Cargo Seaport rejected', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 2;
    clearRectArena(w, 50, 50, 6, 6, 1, 1, 'grass');
    expect(w.applyToolToTiles('civ_cargo_seaport', [{ x: 52, y: 52 }]).appliedCount).toBe(0);
  });

  it('T2-F07-02: deepwater-only 2x2 Cargo Seaport rejected', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 2;
    carveWaterChannel(w, 50, 50, 6, 6);
    expect(w.applyToolToTiles('civ_cargo_seaport', [{ x: 52, y: 52 }]).appliedCount).toBe(0);
  });

  it('T2-F07-03: zero goods surplus yields 0 export Gold', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 120;
    civ.residents = 120;
    clearRectArena(w, 40, 40, 10, 8, 1, 1, 'grass');
    carveWaterChannel(w, 46, 40, 4, 8);
    setStruct(w, 41, 42, 'town_hall', 1, 3);
    placeCompletedRoad(w, [{ x: 42, y: 42 }, { x: 43, y: 42 }], 1);
    setStruct(w, 42, 41, 'emporium', 1, 3);
    setStruct(w, 43, 41, 'emporium', 1, 3);
    w.applyToolToTiles('civ_cargo_seaport', [{ x: 44, y: 42 }]);
    const sys = evaluateCitySystems(w).get(1)!;
    const rep = computeSeaportExportReport(w, civ, sys.goodsProduced, sys.goodsDemanded);
    expect(rep.exportedGoods).toBe(0);
    expect(rep.goldPerTick).toBe(0);
  });

  it('T2-F07-04: naval blockade halts Seaport exports', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 20;
    civ.residents = 20;
    clearRectArena(w, 40, 40, 12, 10, 1, 1, 'grass');
    carveWaterChannel(w, 48, 40, 6, 10);
    setStruct(w, 41, 42, 'town_hall', 1, 3);
    placeCompletedRoad(w, [{ x: 42, y: 42 }, { x: 43, y: 42 }, { x: 44, y: 42 }, { x: 45, y: 42 }], 1);
    for (let dx = 0; dx < 3; dx++) setStruct(w, 42 + dx, 44, 'factory', 1, 3);
    w.applyToolToTiles('civ_cargo_seaport', [{ x: 46, y: 42 }]);
    let sys = evaluateCitySystems(w).get(1)!;
    expect(computeSeaportExportReport(w, civ, sys.goodsProduced, sys.goodsDemanded).goldPerTick).toBeGreaterThan(0);

    w.setDiplomacy(1, 3, 'war');
    w.spawnUnit({
      role: 'warship',
      civId: 3,
      x: 49,
      y: 43,
      tx: 49,
      ty: 43,
      state: 'combat',
      homeX: 49,
      homeY: 43,
      carryType: 'none',
      carryAmount: 0,
      hp: 200,
      maxHp: 200,
      attack: 20,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });
    w.stepWorldTick();
    sys = evaluateCitySystems(w).get(1)!;
    expect(w.tiles[42][46].blockaded).toBe(true);
    expect(computeSeaportExportReport(w, civ, sys.goodsProduced, sys.goodsDemanded).goldPerTick).toBe(0);
  });

  it('T2-F07-05: insufficient resources blocks Seaport build', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = false;
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.wood = 0;
    civ.stone = 0;
    civ.gold = 0;
    clearRectArena(w, 40, 40, 8, 8, 1, 1, 'grass');
    carveWaterChannel(w, 44, 40, 4, 8);
    const res = w.applyToolToTiles('civ_cargo_seaport', [{ x: 42, y: 42 }]);
    expect(res.appliedCount).toBe(0);
    expect(res.reason && res.reason.length > 0).toBe(true);
  });

  // === F8 Boundaries ===
  it('T2-F08-01: canal blocked on elevation >= 3 mountain', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearRectArena(w, 50, 50, 2, 2, 1, 3, 'mountain');
    expect(w.applyToolToTiles('civ_canal', [{ x: 50, y: 50 }]).appliedCount).toBe(0);
  });

  it('T2-F08-02: canal blocked on lava and water', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearRectArena(w, 50, 50, 2, 2, 1, 4, 'lava');
    carveWaterChannel(w, 52, 50, 2, 2);
    expect(w.applyToolToTiles('civ_canal', [{ x: 50, y: 50 }]).appliedCount).toBe(0);
    expect(w.applyToolToTiles('civ_canal', [{ x: 52, y: 50 }]).appliedCount).toBe(0);
  });

  it('T2-F08-03: drawbridge blocked on dry non-canal land', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearRectArena(w, 50, 50, 3, 3, 1, 1, 'grass');
    expect(w.applyToolToTiles('civ_drawbridge', [{ x: 51, y: 51 }]).appliedCount).toBe(0);
  });

  it('T2-F08-04: canal protected from rival overwrite', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearRectArena(w, 50, 50, 3, 3, 1, 1, 'grass');
    expect(w.applyToolToTiles('civ_canal', [{ x: 50, y: 50 }]).appliedCount).toBe(1);
    w.setChosenCiv(2);
    expect(w.applyToolToTiles('civ_road', [{ x: 50, y: 50 }]).appliedCount).toBe(0);
    expect(w.tiles[50][50].structure).toBe('canal');
  });

  it('T2-F08-05: drawbridge under smite_clear reverts cleanly', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    carveWaterChannel(w, 50, 50, 1, 1);
    expect(w.applyToolToTiles('civ_drawbridge', [{ x: 50, y: 50 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('smite_clear', [{ x: 50, y: 50 }]).appliedCount).toBe(1);
    expect(isRoadPassable(w.tiles[50][50])).toBe(false);
    expect(w.tiles[50][50].structure).toBe('none');
  });

  // === F9 Boundaries ===
  it('T2-F09-01: out-of-range month normalized in WorldState.getSeasonForMonth', () => {
    const w = createIsolatedWorld();
    expect(['Spring', 'Summer', 'Autumn', 'Winter']).toContain(w.getSeasonForMonth(0));
    expect(['Spring', 'Summer', 'Autumn', 'Winter']).toContain(w.getSeasonForMonth(13));
    expect(w.getSeasonForMonth(0)).toBe('Spring');
    expect(w.getSeasonForMonth(13)).toBe('Winter');
  });

  it('T2-F09-02: rapid 4-season year rollover stability across 24 ticks', () => {
    const w = createIsolatedWorld();
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    w.units = [];
    w.civs[0].capital = { x: 20, y: 20 };
    w.civs[0].cities = [{ x: 20, y: 20 }];
    setStruct(w, 20, 20, 'town_hall', 1, 1);
    for (let i = 0; i < 24; i++) w.stepWorldTick();
    expect(w.year).toBe(3);
    expect(w.month).toBe(1);
    expect(w.season).toBe('Spring');
  }, 15_000);

  it('T2-F09-03: Winter snow rendering does not corrupt tile.terrain', () => {
    const w = createIsolatedWorld();
    clearRectArena(w, 50, 50, 1, 1, 1, 1, 'grass');
    w.month = 11;
    w.stepWorldTick();
    expect(w.season).toBe('Winter');
    w.stepWorldTick();
    w.stepWorldTick();
    expect(w.season).toBe('Spring');
    expect(w.tiles[50][50].terrain).toBe('grass');
  });

  it('T2-F09-04: volcanic_caldera lava tiles remain intact in Winter', () => {
    const w = createIsolatedWorld('volcanic_caldera', 2026);
    const lavaCoords: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        if (w.tiles[y][x].terrain === 'lava') lavaCoords.push({ x, y });
      }
    }
    expect(lavaCoords.length).toBeGreaterThan(0);
    w.month = 11;
    w.stepWorldTick();
    expect(w.season).toBe('Winter');
    for (const c of lavaCoords) {
      expect(w.tiles[c.y][c.x].terrain).toBe('lava');
      expect(w.tiles[c.y][c.x].elevation).toBe(4);
    }
  });

  it('T2-F09-05: M3 render at minimum zoom 0.3 in Winter emits zero NaNs/throws', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    w.season = 'Winter';
    clearRectArena(w, 60, 60, 12, 12, 1, 1, 'grass');
    carveWaterChannel(w, 60, 60, 3, 12);
    w.applyToolToTiles('civ_world_tree_sanctum', [{ x: 64, y: 62 }]);
    w.applyToolToTiles('civ_cargo_seaport', [{ x: 63, y: 67 }]);
    const house = setStruct(w, 68, 62, 'house', 1, 3);
    const office = setStruct(w, 69, 62, 'office_tower', 1, 3);
    const factory = setStruct(w, 70, 62, 'factory', 1, 3);
    placeCompletedRoad(w, [{ x: 68, y: 63 }, { x: 69, y: 63 }, { x: 70, y: 63 }], 1, 'street');

    const mock = createMockCtx();
    const z = 0.3;
    const camPos = tileToWorld(65, 64, 0);
    const cam = { x: camPos.x, y: camPos.y, zoom: z, rotation: 0 as const };
    renderResidentialArchitecture(makeArchCtx(mock.ctx, w, house, 'house', { z }));
    renderCommercialArchitecture(makeArchCtx(mock.ctx, w, office, 'office_tower', { z }));
    renderIndustrialArchitecture(makeArchCtx(mock.ctx, w, factory, 'factory', { z }));
    renderLandmarkFaithDefenseArchitecture(
      makeArchCtx(mock.ctx, w, w.tiles[67][63], 'cargo_seaport', { z, mw: 2, mh: 2 })
    );
    renderLandmarkFaithDefenseArchitecture(
      makeArchCtx(mock.ctx, w, w.tiles[62][64], 'world_tree_sanctum', { z, mw: 4, mh: 4 })
    );
    drawUrbanLotApronAndPocketInfill(mock.ctx, w, house, 640, 360, TILE_W * z, TILE_H * z, z, 0, 0, 1);
    drawRoadCurvesAndSpecialInfra(
      mock.ctx,
      w,
      w.tiles[63][68],
      640,
      360,
      TILE_W * z,
      TILE_H * z,
      z,
      0,
      true,
      true,
      false,
      false,
      0.3,
      0.22,
      '#64748b',
      '#334155',
      0,
      1
    );
    drawContinuousTransitAndPedestrians(mock.ctx, w, cam, 1280, 720, 0, 1);

    expect(mock.nonFiniteArgs).toEqual([]);
    expect(mock.saveDepth).toBe(0);
  });

  // === F10 Boundaries ===
  it('T2-F10-01: 0-farm city in Summer does not multiply non-existent farm yield', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    const civ = w.getChosenCiv();
    setStruct(w, 40, 40, 'town_hall', 1, 2);
    w.season = 'Spring';
    const springEcon = computeEconomyBreakdown(w, civ);
    w.season = 'Summer';
    const summerEcon = computeEconomyBreakdown(w, civ);
    expect(springEcon.counts.farms).toBe(0);
    expect(summerEcon.counts.farms).toBe(0);
    expect(summerEcon.foodPerTick).toBe(springEcon.foodPerTick);
  });

  it('T2-F10-02: Winter power spike pushes borderline grid over 100% powerLoadPct', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass', 10);
    const civ = w.getChosenCiv();
    civ.era = 1; // powerCapacity = 45 + 12 = 57
    civ.population = 45;
    civ.residents = 45;
    clearRectArena(w, 40, 40, 26, 8, 1, 1, 'grass', 10);
    setStruct(w, 41, 41, 'town_hall', 1, 1);
    setStruct(w, 42, 41, 'power_plant', 1, 1);
    setStruct(w, 43, 41, 'aqueduct', 1, 1);
    placeCompletedRoad(
      w,
      Array.from({ length: 22 }, (_, i) => ({ x: 41 + i, y: 42 })),
      1,
      'street',
      true
    );
    // Enough industrial/commercial/high-density buildings so Spring load is ~85-95% of 57, pushing > 100% in Winter
    for (let i = 0; i < 15; i++) {
      setStruct(w, 44 + i, 41, i % 2 === 0 ? 'factory' : 'apartment', 1, 1);
    }

    w.season = 'Spring';
    w.dayTime = 0.28;
    const springSys = evaluateCitySystems(w).get(civ.id)!;

    w.season = 'Winter';
    const winterSys = evaluateCitySystems(w).get(civ.id)!;

    expect(springSys.powerLoadPct!).toBeLessThanOrEqual(100);
    expect(winterSys.powerLoadPct!).toBeGreaterThan(100);
    expect(winterSys.powerDemand!).toBeGreaterThan(winterSys.powerCapacity!);

    // Verify unpowered grid sets missingUtility === 'power'
    w.tiles[41][42].structure = 'none';
    civ.era = 2;
    evaluateCitySystems(w);
    expect(w.tiles[41][44].powered).toBe(false);
    expect(w.tiles[41][44].missingUtility).toBe('power');
  });

  it('T2-F10-03: invalid/fallback season string returns finite positive defaults', () => {
    const m = getSeasonalModifiers('Invalid' as Season);
    expect(Number.isFinite(m.powerDemandMult) && m.powerDemandMult > 0).toBe(true);
    expect(Number.isFinite(m.harvestMult) && m.harvestMult > 0).toBe(true);
    expect(Number.isFinite(m.waterDemandMult) && m.waterDemandMult > 0).toBe(true);
    expect(Number.isFinite(m.growthMult) && m.growthMult > 0).toBe(true);
  });

  it('T2-F10-04: stepWorldTick food floor >= 0 in Winter famine', () => {
    const w = createIsolatedWorld();
    const civ = w.getChosenCiv();
    civ.food = 1;
    civ.population = 100;
    civ.residents = 100;
    w.month = 11;
    w.stepWorldTick();
    expect(Number.isFinite(civ.food)).toBe(true);
    expect(civ.food).toBeGreaterThanOrEqual(0);
  });

  it('T2-F10-05: seasonal multipliers preserve Spring baseline', () => {
    const spring = getSeasonalModifiers('Spring');
    const summer = getSeasonalModifiers('Summer');
    expect(spring.powerDemandMult).toBe(1);
    expect(spring.harvestMult).toBe(1.1);
    expect(summer.harvestMult).toBeGreaterThan(spring.harvestMult);
  });

  // === F11 Boundaries ===
  it('T2-F11-01: dayTime wraps cleanly around 1.0', () => {
    const w = createIsolatedWorld();
    w.autoCycleDay = true;
    w.dayTime = 0.99;
    w.stepRealtime(2.0);
    expect(w.dayTime).toBeGreaterThanOrEqual(0);
    expect(w.dayTime).toBeLessThan(0.1);
  });

  it('T2-F11-02: negative or 0 dt in stepRealtime is ignored', () => {
    const w = createIsolatedWorld();
    w.autoCycleDay = true;
    w.dayTime = 0.5;
    w.stepRealtime(0);
    w.stepRealtime(-5);
    expect(w.dayTime).toBe(0.5);
  });

  it('T2-F11-03: midnight boundary dayTime = 0.0 vs 0.999', () => {
    expect(getRushHourPhase(0.0).id).toBe('quiet_night');
    expect(getRushHourPhase(0.999).id).toBe('quiet_night');
    expect(getNightModifiers(0.0).isNight).toBe(true);
    expect(getNightModifiers(0.999).isNight).toBe(true);
  });

  it('T2-F11-04: unlit/construction-state apartment at night renders safely without lit window glow', () => {
    const w = createIsolatedWorld();
    clearRectArena(w, 40, 40, 4, 4, 1, 1, 'grass');
    const apt = setStruct(w, 41, 41, 'apartment', 1, 3);
    apt.buildProgress = 20;
    w.dayTime = 0.96;
    const nightFactor = getNightModifiers(0.96).nightFactor;
    const mock = createMockCtx();
    const ac = makeArchCtx(mock.ctx, w, apt, 'apartment', {
      litWin: false,
      nightFactor,
    });
    expect(renderResidentialArchitecture(ac)).toBe(true);
    expect(
      mock.fillStyles.some((s) => /254,\s*240,\s*138|253,\s*224,\s*71|#fef08a|#fde68a|#fef9c3|#fde047/i.test(s))
    ).toBe(false);
    expect(mock.nonFiniteArgs).toEqual([]);
    expect(mock.saveDepth).toBe(0);

    const litMock = createMockCtx();
    const litAc = makeArchCtx(litMock.ctx, w, apt, 'apartment', {
      litWin: true,
      nightFactor,
    });
    expect(renderResidentialArchitecture(litAc)).toBe(true);
    expect(litMock.fillStyles.some((s) => /254,\s*240,\s*138/.test(s))).toBe(true);
    expect(litMock.nonFiniteArgs).toEqual([]);
    expect(litMock.saveDepth).toBe(0);
  });

  it('T2-F11-05: large dt = 20 sub-steps cleanly with finite units', () => {
    const w = createIsolatedWorld();
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    w.units = w.units.filter((u) => u.civId === 1);
    expect(w.units.length).toBeGreaterThan(0);
    w.autoCycleDay = true;
    w.stepRealtime(20);
    expect(w.dayTime).toBeGreaterThanOrEqual(0);
    expect(w.dayTime).toBeLessThan(1);
    for (const u of w.units) {
      expect(Number.isFinite(u.x) && Number.isFinite(u.y) && Number.isFinite(u.hp)).toBe(true);
    }
  }, 15_000);

  // === F12 Boundaries ===
  it('T2-F12-01: setMasterVolume out-of-range clamping', () => {
    const sound = new SoundEngine();
    sound.setMasterVolume(-2);
    expect(sound.masterVolume).toBe(0);
    sound.setMasterVolume(5);
    expect(sound.masterVolume).toBe(1);
  });

  it('T2-F12-02: setMasterVolume(NaN) safety', () => {
    const sound = new SoundEngine();
    sound.setMasterVolume(0.6);
    sound.setMasterVolume(Number.NaN);
    expect(Number.isFinite(sound.masterVolume)).toBe(true);
    expect(sound.masterVolume).toBeGreaterThanOrEqual(0);
    expect(sound.masterVolume).toBeLessThanOrEqual(1);
  });

  it('T2-F12-03: sfxMuted toggles independently of master mute', () => {
    const sound = new SoundEngine();
    sound.setSfxMuted(false);
    expect(sound.sfxMuted).toBe(false);
    sound.setSfxMuted(true);
    expect(sound.sfxMuted).toBe(true);
    expect(sound.muted).toBe(false);
  });

  it('T2-F12-04: getNightModifiers out-of-range dayTime (-0.2, 1.4)', () => {
    for (const t of [-0.2, 1.4]) {
      const m = getNightModifiers(t);
      expect(Number.isFinite(m.nightFactor)).toBe(true);
      expect(m.nightFactor).toBeGreaterThanOrEqual(0);
      expect(m.nightFactor).toBeLessThanOrEqual(1);
      expect(Number.isFinite(m.powerDemandMult)).toBe(true);
    }
  });

  it('T2-F12-05: night commercial boost with 0 commercial buildings is finite >= 0', () => {
    const w = createIsolatedWorld();
    clearFullMap(w, null, 1, 'grass');
    const civ = w.getChosenCiv();
    setStruct(w, 40, 40, 'town_hall', 1, 3);
    w.dayTime = 0.96;
    const econ = computeEconomyBreakdown(w, civ);
    expect(Number.isFinite(econ.goldPerTick)).toBe(true);
    expect(econ.goldPerTick).toBeGreaterThanOrEqual(0);
  });

  // === F13 Boundaries ===
  it('T2-F13-01: interior road at x=1, y=50 is NOT detected as border', () => {
    const w = createIsolatedWorld();
    clearFullMap(w, null, 1, 'grass');
    placeCompletedRoad(w, [{ x: 1, y: 50 }], 1, 'highway');
    const conns = scanBorderConnections(w.tiles);
    expect(conns.some((c) => c.x === 1 && c.y === 50)).toBe(false);
  });

  it('T2-F13-02: non-highway street road at border x=0 does not register highway link', () => {
    const w = createIsolatedWorld();
    clearFullMap(w, null, 1, 'grass');
    placeCompletedRoad(w, [{ x: 0, y: 50 }], 1, 'street');
    const conns = scanBorderConnections(w.tiles);
    expect(conns.some((c) => c.x === 0 && c.y === 50 && c.kind === 'highway')).toBe(false);
  });

  it('T2-F13-03: unowned border stub or balanced city yields zero active contracts', () => {
    const w = createIsolatedWorld();
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    const civ = w.getChosenCiv();
    civ.food = 100;
    civ.stone = 100;
    civ.population = 10;
    placeCompletedRoad(w, [{ x: 0, y: 10 }], 1, 'highway');
    w.tiles[10][0].ownerCivId = null; // unowned border stub
    w.stepWorldTick();
    expect(w.neighborContracts.filter((c) => c.active).length).toBe(0);
  });

  it('T2-F13-04: lava or mountain on border ignored for sea/road connections', () => {
    const w = createIsolatedWorld();
    clearFullMap(w, null, 1, 'grass');
    w.tiles[0][0].elevation = 4;
    w.tiles[0][0].terrain = 'lava';
    w.tiles[0][0].ownerCivId = 1;
    w.tiles[0][5].elevation = 3;
    w.tiles[0][5].terrain = 'mountain';
    w.tiles[0][5].ownerCivId = 1;
    const conns = scanBorderConnections(w.tiles);
    expect(conns.some((c) => (c.x === 0 && c.y === 0) || (c.x === 5 && c.y === 0))).toBe(false);
  });

  it('T2-F13-05: severing border tile revokes active export contract', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    const civ = w.getChosenCiv();
    civ.era = 3;
    civ.population = 20;
    civ.residents = 20;
    civ.food = 500;
    civ.stone = 500;
    clearRectArena(w, 0, 66, 12, 6, 1, 1, 'grass');
    setStruct(w, 6, 68, 'town_hall', 1, 3);
    setStruct(w, 6, 67, 'power_plant', 1, 3);
    placeCompletedRoad(
      w,
      [
        { x: 0, y: 68 },
        { x: 1, y: 68 },
        { x: 2, y: 68 },
        { x: 3, y: 68 },
        { x: 4, y: 68 },
        { x: 5, y: 68 },
      ],
      1,
      'highway'
    );
    w.stepWorldTick();
    expect(w.neighborContracts.some((c) => c.active)).toBe(true);

    expect(w.applyToolToTiles('smite_clear', [{ x: 0, y: 68 }]).appliedCount).toBe(1);
    w.stepWorldTick();
    expect(w.neighborContracts.filter((c) => c.active).length).toBe(0);
  });

  // === F14 Boundaries ===
  it('T2-F14-01: invalid dilemmaId in resolveCivicDilemma returns false', () => {
    const w = createIsolatedWorld();
    const goldBefore = w.getChosenCiv().gold;
    expect(w.resolveCivicDilemma('nonexistent', 'choice_a')).toBe(false);
    expect(w.getChosenCiv().gold).toBe(goldBefore);
  });

  it('T2-F14-02: invalid choiceId keeps dilemma pending', () => {
    const w = createIsolatedWorld();
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 50;
    civ.residents = 50;
    w.stepWorldTick();
    const d = w.pendingDilemmas[0];
    expect(d).toBeDefined();
    expect(w.resolveCivicDilemma(d.id, 'bad_choice')).toBe(false);
    expect(w.pendingDilemmas.some((x) => x.id === d.id)).toBe(true);
  });

  it('T2-F14-03: double-resolution of same dilemma is a no-op', () => {
    const w = createIsolatedWorld();
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 50;
    civ.residents = 50;
    w.stepWorldTick();
    const d = w.pendingDilemmas[0];
    expect(w.resolveCivicDilemma(d.id, d.choices[1].id)).toBe(true);
    const goldAfter = civ.gold;
    expect(w.resolveCivicDilemma(d.id, d.choices[1].id)).toBe(false);
    expect(civ.gold).toBe(goldAfter);
  });

  it('T2-F14-04: resolved milestone dilemma does not spam on subsequent ticks', () => {
    const w = createIsolatedWorld();
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    w.units = [];
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 50;
    civ.residents = 50;
    civ.health = 75;
    civ.food = 500;
    civ.capital = { x: 20, y: 20 };
    civ.cities = [{ x: 20, y: 20 }];
    setStruct(w, 20, 20, 'town_hall', 1, 3);
    w.stepWorldTick();
    expect(w.resolveCivicDilemma('worlds_fair', 'trade_expo')).toBe(true);
    for (let i = 0; i < 10; i++) w.stepWorldTick();
    expect(w.pendingDilemmas.some((x) => x.kind === 'worlds_fair')).toBe(false);
  }, 15_000);

  it('T2-F14-05: resolution when treasury gold is 0 clamps gold >= 0', () => {
    const w = createIsolatedWorld();
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 50;
    civ.residents = 50;
    w.stepWorldTick();
    civ.gold = 0;
    const d = w.pendingDilemmas.find((x) => x.id === 'worlds_fair')!;
    expect(d).toBeDefined();
    // Unaffordable options are blocked (no free partial rewards); the free options still resolve.
    const knowledge0 = civ.knowledge;
    expect(w.resolveCivicDilemma(d.id, 'host_grand_pavilion')).toBe(false);
    expect(civ.gold).toBe(0);
    expect(civ.knowledge).toBe(knowledge0);
    const res = w.resolveCivicDilemma(d.id, 'civic_scholarship');
    expect(res).toBe(true);
    expect(Number.isFinite(civ.gold)).toBe(true);
    expect(civ.gold).toBeGreaterThanOrEqual(0);
  });

  // === F15 Boundaries ===
  it('T2-F15-01: unconnected alliance civs yield 0 commuters', () => {
    const w = createIsolatedWorld('twin_continents', 2026);
    clearFullMap(w, null, 1, 'grass');
    carveWaterChannel(w, 55, 0, 18, MAP_SIZE);
    w.setDiplomacy(1, 2, 'alliance');
    w.civs[0].population = 50;
    w.civs[1].population = 10;
    setStruct(w, 30, 50, 'town_hall', 1, 3);
    setStruct(w, 90, 50, 'town_hall', 2, 3);
    setStruct(w, 91, 50, 'factory', 2, 3);
    const reports = evaluateCitySystems(w);
    const c1 = reports.get(1)!.crossCivLabor!;
    expect(c1.roadCommuters).toBe(0);
    expect(c1.railCommuters).toBe(0);
    expect(c1.ferryCommuters).toBe(0);
  });

  it('T2-F15-02: gate rules block war commuters while allowing trade/alliance', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.civs[2].isAlive = false;
    w.civs[0].era = 2;
    w.civs[0].population = 50;
    w.civs[0].residents = 50;
    w.civs[1].era = 2;
    w.civs[1].population = 8;
    w.civs[1].residents = 8;

    setStruct(w, 41, 42, 'town_hall', 1, 3);
    setStruct(w, 42, 41, 'apartment', 1, 3);
    setStruct(w, 48, 42, 'town_hall', 2, 3);
    for (let x = 49; x <= 51; x++) setStruct(w, x, 41, 'factory', 2, 3);
    placeCompletedRoad(
      w,
      [
        { x: 42, y: 42 },
        { x: 43, y: 42 },
        { x: 44, y: 42 },
        { x: 46, y: 42 },
        { x: 47, y: 42 },
      ],
      1
    );
    w.tiles[42][46].ownerCivId = 2;
    w.tiles[42][47].ownerCivId = 2;
    setStruct(w, 45, 42, 'gate', 1, 3);

    w.setDiplomacy(1, 2, 'trade');
    expect(evaluateCitySystems(w).get(1)!.crossCivLabor!.roadCommuters).toBeGreaterThan(0);

    w.setDiplomacy(1, 2, 'war');
    expect(evaluateCitySystems(w).get(1)!.crossCivLabor!.roadCommuters).toBe(0);
  });

  it('T2-F15-03: dead rival civ (isAlive = false) excluded from cross-civ labor', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.civs[2].isAlive = false;
    w.civs[0].era = 2;
    w.civs[0].population = 50;
    w.civs[1].era = 2;
    w.civs[1].population = 8;
    w.setDiplomacy(1, 2, 'alliance');
    setStruct(w, 41, 42, 'town_hall', 1, 3);
    setStruct(w, 42, 41, 'apartment', 1, 3);
    setStruct(w, 46, 42, 'town_hall', 2, 3);
    setStruct(w, 47, 41, 'factory', 2, 3);
    placeCompletedRoad(
      w,
      [
        { x: 42, y: 42 },
        { x: 43, y: 42 },
        { x: 44, y: 42 },
        { x: 45, y: 42 },
      ],
      1
    );
    w.tiles[42][45].ownerCivId = 2;
    w.civs[1].isAlive = false;
    expect(evaluateCitySystems(w).get(1)!.crossCivLabor!.residentsWorkingAbroad).toBe(0);
  });

  it('T2-F15-04: sudden war declaration mid-tick immediately severs labor', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.civs[2].isAlive = false;
    w.civs[0].era = 2;
    w.civs[0].population = 50;
    w.civs[0].residents = 50;
    w.civs[1].era = 2;
    w.civs[1].population = 8;
    w.civs[1].residents = 8;
    w.setDiplomacy(1, 2, 'trade');
    setStruct(w, 41, 42, 'town_hall', 1, 3);
    setStruct(w, 42, 41, 'apartment', 1, 3);
    setStruct(w, 47, 42, 'town_hall', 2, 3);
    for (let x = 48; x <= 50; x++) setStruct(w, x, 41, 'factory', 2, 3);
    placeCompletedRoad(
      w,
      [
        { x: 42, y: 42 },
        { x: 43, y: 42 },
        { x: 44, y: 42 },
        { x: 45, y: 42 },
        { x: 46, y: 42 },
      ],
      1
    );
    w.tiles[42][45].ownerCivId = 2;
    w.tiles[42][46].ownerCivId = 2;
    expect(evaluateCitySystems(w).get(1)!.crossCivLabor!.residentsWorkingAbroad).toBeGreaterThan(0);

    w.setDiplomacy(1, 2, 'war');
    const r = evaluateCitySystems(w).get(1)!.crossCivLabor!;
    expect(r.residentsWorkingAbroad).toBe(0);
    expect(r.netWageTaxGold).toBe(0);
  });

  it('T2-F15-05: cross-civ commuters do NOT leak power/water ownership', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass', 10);
    w.civs[0].era = 2;
    w.civs[1].era = 2;
    w.civs[1].population = 45;
    w.civs[1].residents = 45;
    w.setDiplomacy(1, 2, 'alliance');
    setStruct(w, 41, 42, 'town_hall', 1, 3);
    setStruct(w, 41, 43, 'power_plant', 1, 3);
    setStruct(w, 41, 41, 'aqueduct', 1, 3);
    placeCompletedRoad(w, [{ x: 42, y: 42 }, { x: 43, y: 42 }], 1, 'street', true);
    placeCompletedRoad(w, [{ x: 44, y: 42 }, { x: 45, y: 42 }], 2);
    setStruct(w, 46, 42, 'town_hall', 2, 3);
    const civ2House = setStruct(w, 45, 43, 'house', 2, 3);
    evaluateCitySystems(w);
    expect(civ2House.powered).toBe(false);
    expect(civ2House.watered).toBe(false);
  });

  // === F16 Boundaries ===
  it('T2-F16-01: re-selecting already active Deity Aspect returns false without spending Faith', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = false;
    w.faith = 200;
    expect(w.selectDeityAspect('sun_architect')).toBe(true);
    const faithAfterFirst = w.faith;
    expect(w.selectDeityAspect('sun_architect')).toBe(false);
    expect(w.faith).toBe(faithAfterFirst);
  });

  it('T2-F16-02: aspect switch rejected during cooldown (non-sandbox)', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = false;
    w.faith = 500;
    expect(w.selectDeityAspect('sun_architect')).toBe(true);
    expect(w.selectDeityAspect('ocean_sovereign')).toBe(true);
    expect(w.selectDeityAspect('forge_titan')).toBe(false);
    expect(w.deityAspect).toBe('ocean_sovereign');
  });

  it('T2-F16-03: Street Festival rejected on low Faith or cooldown/active', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = false;
    w.faith = 0;
    expect(w.triggerStreetFestival()).toBe(false);
    w.faith = 300;
    expect(w.triggerStreetFestival()).toBe(true);
    const floatCount = w.units.filter((u) => u.civId === 1 && u.role === 'parade_float').length;
    expect(w.triggerStreetFestival()).toBe(false);
    expect(w.units.filter((u) => u.civId === 1 && u.role === 'parade_float').length).toBe(floatCount);
  });

  it('T2-F16-04: invalid Deity Aspect ID rejected cleanly', () => {
    const w = createIsolatedWorld();
    expect(w.selectDeityAspect('invalid_god' as DeityAspectId)).toBe(false);
    expect(w.deityAspect).toBeNull();
  });

  it('T2-F16-05: festival timer expires cleanly and clears parade_float units', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    w.units = [];
    const civ = w.getChosenCiv();
    civ.capital = { x: 20, y: 20 };
    civ.cities = [{ x: 20, y: 20 }];
    setStruct(w, 20, 20, 'town_hall', 1, 1);
    placeCompletedRoad(w, [{ x: 21, y: 20 }, { x: 22, y: 20 }], 1);
    w.selectDeityAspect('sun_architect');
    expect(w.triggerStreetFestival()).toBe(true);
    expect(w.units.filter((u) => u.civId === 1 && u.role === 'parade_float').length).toBeGreaterThan(0);
    expect(w.activeFestivalTimer).toBe(STREET_FESTIVAL_DURATION_TICKS);
    for (let i = 0; i < STREET_FESTIVAL_DURATION_TICKS; i++) w.stepWorldTick();
    expect(w.activeFestivalTimer).toBe(0);
    expect(w.units.filter((u) => u.civId === 1 && u.role === 'parade_float').length).toBe(0);
  }, 15_000);

  // === F17 Boundaries ===
  it('T2-F17-01: Mega-Wonder blocked below required Era', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = false;
    seedStockpiles(w, 1);
    const civ = w.getChosenCiv();
    civ.era = 1;
    clearRectArena(w, 45, 45, 5, 5, 1, 1, 'grass');
    const status = getMegaWonderUnlockStatus(w, civ, 'titan_foundry', null);
    expect(status.unlocked).toBe(false);
    expect(status.reason).toContain('Requires');
    expect(w.applyToolToTiles('civ_titan_foundry', [{ x: 46, y: 46 }]).appliedCount).toBe(0);
  });

  it('T2-F17-02: Mega-Wonder 4x4 blocked by edge clipping near MAP_SIZE border', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, MAP_SIZE - 4, MAP_SIZE - 4, 4, 4, 1, 1, 'grass');
    expect(w.applyToolToTiles('civ_world_tree_sanctum', [{ x: MAP_SIZE - 2, y: MAP_SIZE - 2 }]).appliedCount).toBe(0);
  });

  it('T2-F17-03: Mega-Wonder cannot be overwritten by civ_road drag', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 44, 44, 8, 8, 1, 1, 'grass');
    expect(w.applyToolToTiles('civ_solar_colossus', [{ x: 46, y: 46 }]).appliedCount).toBe(1);
    const roadDrag = w.computeDragTiles('civ_road', { x: 45, y: 47 }, { x: 50, y: 47 });
    w.applyToolToTiles('civ_road', roadDrag);
    for (let dx = 0; dx < 3; dx++) {
      expect(w.tiles[47][46 + dx].structure).toBe('solar_colossus');
    }
  });

  it('T2-F17-04: 4x4 Mega-Wonder housing counted 1x (never 16x)', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.getChosenCiv().era = 3;
    expect(w.applyToolToTiles('civ_world_tree_sanctum', [{ x: 46, y: 46 }]).appliedCount).toBe(1);
    w.recalculatePopAndCap();
    expect(w.getChosenCiv().housingCap).toBe(STRUCTURE_DEFS.world_tree_sanctum.housing);
  });

  it('T2-F17-05: duplicate unique Mega-Wonder blocked for same civ', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 44, 44, 18, 8, 1, 1, 'grass');
    expect(w.applyToolToTiles('civ_solar_colossus', [{ x: 45, y: 45 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_solar_colossus', [{ x: 55, y: 45 }]).appliedCount).toBe(0);
  });

  // === F18 Boundaries ===
  it('T2-F18-01: corrupt JSON or empty object rejected in WorldState.deserialize', () => {
    expect(() => WorldState.deserialize('{bad json')).toThrow();
    expect(() => WorldState.deserialize('{}')).toThrow();
  });

  it('T2-F18-02: legacy 84x84 snapshot migration expands to 128x128 with +22 offset', () => {
    const base = createIsolatedWorld();
    const snap = base.toSnapshot();
    const legacyTiles = snap.tiles.slice(0, 84).map((row, y) =>
      row.slice(0, 84).map((t, x) => ({ ...t, x, y }))
    );
    legacyTiles[30][30] = {
      ...legacyTiles[30][30],
      structure: 'house',
      ownerCivId: 1,
      historic: true,
      waterPipe: true,
      subwayTunnel: true,
      buildProgress: 100,
    };
    const v5Legacy: Record<string, unknown> = {
      ...snap,
      version: 5,
      tiles: legacyTiles,
      civs: snap.civs.map((c) => {
        const copy = { ...c } as Record<string, unknown>;
        copy.capital = { x: 30, y: 30 };
        copy.cities = [{ x: 30, y: 30 }];
        delete copy.deityAspect;
        delete copy.deityPerkTier;
        delete copy.neighborContracts;
        delete copy.crossCivLabor;
        return copy;
      }),
    };
    delete v5Legacy.borderConnections;
    delete v5Legacy.activeDilemma;
    delete v5Legacy.resolvedDilemmaIds;
    delete v5Legacy.deityAspect;
    delete v5Legacy.festivalTimer;
    delete v5Legacy.festivalCooldown;

    const loaded = WorldState.deserialize(JSON.stringify(v5Legacy));
    const offset = Math.floor((MAP_SIZE - 84) / 2);
    expect(loaded.tiles.length).toBe(MAP_SIZE);
    expect(loaded.tiles[30 + offset][30 + offset].structure).toBe('house');
    expect(loaded.tiles[30 + offset][30 + offset].historic).toBe(true);
    expect(loaded.tiles[30 + offset][30 + offset].waterPipe).toBe(true);
    expect(loaded.tiles[30 + offset][30 + offset].subwayTunnel).toBe(true);
    expect(loaded.deityAspect).toBeNull();
    expect(Array.isArray(loaded.neighborContracts)).toBe(true);
    expect(Array.isArray(loaded.pendingDilemmas)).toBe(true);
  });

  it('T2-F18-03: legacy v1-v5 snapshot missing expansion fields restores safely', () => {
    const w = createIsolatedWorld();
    const snap = w.toSnapshot() as unknown as Record<string, unknown>;
    snap.version = 4;
    delete snap.borderConnections;
    delete snap.activeDilemma;
    delete snap.resolvedDilemmaIds;
    delete snap.deityAspect;
    delete snap.festivalTimer;
    delete snap.festivalCooldown;
    for (const c of snap.civs as Array<Record<string, unknown>>) {
      delete c.deityAspect;
      delete c.deityPerkTier;
      delete c.deitySwitchCooldown;
      delete c.festivalTimer;
      delete c.festivalCooldown;
      delete c.neighborContracts;
      delete c.crossCivLabor;
    }
    const loaded = WorldState.deserialize(JSON.stringify(snap));
    expect(loaded.deityAspect).toBeNull();
    expect(loaded.neighborContracts).toEqual([]);
    expect(loaded.pendingDilemmas).toEqual([]);
  });

  it('T2-F18-04: TOOL_DEFS structural invariants & safe previewToolDetails across all tools', () => {
    const w = createIsolatedWorld();
    clearRectArena(w, 40, 40, 4, 4, 1, 1, 'grass');
    const allTools = Object.keys(TOOL_DEFS) as ToolId[];
    expect(allTools.length).toBeGreaterThanOrEqual(40);
    const seenShortcuts = new Set<string>();
    for (const toolId of allTools) {
      const def = TOOL_DEFS[toolId];
      expect(def.id).toBe(toolId);
      expect(def.label.length).toBeGreaterThan(0);
      expect(def.category.length).toBeGreaterThan(0);
      if (def.shortcut) {
        const key = def.shortcut.toUpperCase();
        expect(seenShortcuts.has(key)).toBe(false);
        seenShortcuts.add(key);
      }
      const preview = w.previewToolDetails(toolId, [{ x: 41, y: 41 }]);
      expect(Number.isFinite(preview.totalFaith)).toBe(true);
      expect(Number.isFinite(preview.validTiles)).toBe(true);
    }
  });

  it('T2-F18-05: non-dismissible activeDilemma guard persists across ticks and rejects invalid choices', () => {
    const w = createIsolatedWorld();
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 50;
    civ.residents = 50;
    w.stepWorldTick();
    const active = w.activeDilemma;
    expect(active).not.toBeNull();

    // Stepping ticks while activeDilemma is unresolved preserves it without overwriting or dismissing
    w.stepWorldTick();
    w.stepWorldTick();
    expect(w.activeDilemma?.id).toBe(active!.id);

    // Invalid/empty choiceId fails without dismissing activeDilemma
    expect(w.resolveCivicDilemma(active!.id, '')).toBe(false);
    expect(w.resolveCivicDilemma(active!.id, 'invalid_option')).toBe(false);
    expect(w.activeDilemma?.id).toBe(active!.id);
  });
});

describe('IsoPantheon Expansion E2E — Tier 3: Pairwise Cross-Feature Combinations (24 tests)', () => {
  it('T3-01 (F1xF3): 3D ghost preview + service-radius ring synchronization', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    const civ = w.getChosenCiv();
    w.setDepartmentBudget(civ.id, 'firePolice', 150);
    clearRectArena(w, 45, 45, 28, 25, 1, 1, 'grass');
    setStruct(w, 65, 50, 'house', 1, 3);
    setStruct(w, 69, 50, 'house', 1, 3);

    const coords = w.computeDragTiles('civ_fire', { x: 50, y: 50 }, { x: 50, y: 50 });
    const details = w.previewToolDetails('civ_fire', coords);
    const radius = getStructureServiceRadius('fire_station', civ);
    expect(coords).toEqual([{ x: 50, y: 50 }]);
    expect(details.validTiles).toBe(1);
    expect(radius).toBe(18);

    expect(w.applyToolToTiles('civ_fire', coords).appliedCount).toBe(1);
    w.tiles[50][50].buildProgress = 100;
    evaluateCitySystems(w);
    expect(w.tiles[50][65].fireCoverage).toBe(true);
    expect(w.tiles[50][69].fireCoverage).toBe(false);
  });

  it('T3-02 (F1xF5): dragging 4x4 ghost over 1x1 houses with autoZoneGridRoads = false', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 45, 45, 6, 6, 1, 1, 'grass');
    setStruct(w, 46, 46, 'house', 1, 3);
    setStruct(w, 47, 46, 'house', 1, 3);
    setStruct(w, 46, 47, 'house', 1, 3);
    setStruct(w, 47, 47, 'house', 1, 3);

    const coords = w.computeDragTiles('civ_apartment', { x: 46, y: 46 }, { x: 49, y: 49 });
    const preview = w.previewToolDetails('civ_apartment', coords);
    const res = w.applyToolToTiles('civ_apartment', coords);
    expect(w.autoZoneGridRoads).toBe(false);
    expect(coords.length).toBe(16);
    expect(preview.validTiles).toBe(16);
    expect(res.appliedCount).toBe(1);
    expect(coords.every((c) => w.tiles[c.y][c.x].structure === 'apartment')).toBe(true);
    expect(coords.some((c) => w.tiles[c.y][c.x].structure === 'road')).toBe(false);
  });

  it('T3-03 (F2xF5): cost/bed/job preview on protected historic vs unprotected house', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = false;
    clearRectArena(w, 45, 45, 6, 4, 1, 1, 'grass');
    setStruct(w, 46, 46, 'house', 1, 2);
    const hist = setStruct(w, 48, 46, 'house', 1, 2);
    hist.historic = true;

    const pFree = w.previewToolDetails('civ_road', [{ x: 46, y: 46 }]);
    const pProtected = w.previewToolDetails('civ_road', [{ x: 48, y: 46 }]);
    expect(pFree.validTiles).toBe(1);
    expect(pProtected.validTiles).toBe(0);
    expect(pProtected.label.toLowerCase()).toContain('blocked');
  });

  it('T3-04 (F2xF17): cost/bed/job preview for 3x3 & 4x4 Mega-Wonder under matching Deity & Era lock', () => {
    const setup = (aspect: DeityAspectId | null, era: 1 | 3) => {
      const w = createIsolatedWorld();
      w.infiniteMana = false;
      seedStockpiles(w, 1);
      w.getChosenCiv().era = era;
      clearRectArena(w, 45, 45, 6, 6, 1, 1, 'grass');
      if (aspect) w.selectDeityAspect(aspect);
      return w;
    };

    const wLocked = setup(null, 1);
    const lockPreview = wLocked.previewToolDetails(
      'civ_solar_colossus',
      wLocked.computeDragTiles('civ_solar_colossus', { x: 46, y: 46 }, { x: 46, y: 46 })
    );
    expect(lockPreview.validTiles).toBe(0);
    expect(lockPreview.label).toContain('Requires');

    const wBase = setup(null, 3);
    const wSynergy = setup('sun_architect', 3);
    const pBase = wBase.previewToolDetails(
      'civ_solar_colossus',
      wBase.computeDragTiles('civ_solar_colossus', { x: 46, y: 46 }, { x: 46, y: 46 })
    );
    const pSyn = wSynergy.previewToolDetails(
      'civ_solar_colossus',
      wSynergy.computeDragTiles('civ_solar_colossus', { x: 46, y: 46 }, { x: 46, y: 46 })
    );
    expect(pBase.validTiles).toBe(9);
    expect(pSyn.validTiles).toBe(9);
    expect(pSyn.woodCost).toBeLessThan(pBase.woodCost);
    expect(pSyn.totalFaith).toBeLessThan(pBase.totalFaith);

    const p4 = wBase.previewToolDetails(
      'civ_world_tree_sanctum',
      wBase.computeDragTiles('civ_world_tree_sanctum', { x: 46, y: 46 }, { x: 46, y: 46 })
    );
    expect(p4.validTiles).toBe(16);
  });

  it('T3-05 (F3xF4): service coverage updates + road removal triggers road problem badge', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    clearRectArena(w, 45, 45, 10, 8, 1, 1, 'grass');
    setStruct(w, 46, 46, 'town_hall', 1, 1);
    setStruct(w, 47, 46, 'fire_station', 1, 1);
    placeCompletedRoad(
      w,
      [
        { x: 46, y: 47 },
        { x: 47, y: 47 },
        { x: 48, y: 47 },
        { x: 49, y: 47 },
        { x: 50, y: 47 },
      ],
      1
    );
    setStruct(w, 50, 46, 'house', 1, 1);

    evaluateCitySystems(w);
    expect(w.tiles[46][50].fireCoverage).toBe(true);
    expect(w.tiles[46][50].missingUtility).not.toBe('road');

    w.applyToolToTiles('smite_clear', [
      { x: 48, y: 47 },
      { x: 49, y: 47 },
      { x: 50, y: 47 },
    ]);
    evaluateCitySystems(w);
    expect(w.tiles[46][50].roadConnected).toBe(false);
    expect(w.tiles[46][50].missingUtility).toBe('road');
  });

  it('T3-06 (F4xF10): borderline power grid in Spring hits Winter power demand spike', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass', 10);
    const civ = w.getChosenCiv();
    civ.era = 1; // powerCapacity = 57
    civ.population = 45;
    civ.residents = 45;
    clearRectArena(w, 45, 45, 24, 6, 1, 1, 'grass', 10);
    setStruct(w, 45, 45, 'town_hall', 1, 1);
    setStruct(w, 46, 45, 'power_plant', 1, 1);
    setStruct(w, 47, 45, 'aqueduct', 1, 1);
    placeCompletedRoad(
      w,
      Array.from({ length: 18 }, (_, i) => ({ x: 46 + i, y: 46 })),
      1,
      'street',
      true
    );
    for (let i = 0; i < 15; i++) {
      setStruct(w, 48 + i, 45, i % 2 === 0 ? 'factory' : 'apartment', 1, 1);
    }

    w.month = 1;
    w.season = 'Spring';
    w.dayTime = 0.28;
    const springSys = evaluateCitySystems(w).get(1)!;
    expect(springSys.powerLoadPct!).toBeLessThanOrEqual(100);

    w.month = 11;
    w.season = 'Winter';
    const winterSys = evaluateCitySystems(w).get(1)!;
    expect(getSeasonalModifiers('Winter').powerDemandMult).toBeGreaterThanOrEqual(1.28);
    expect(winterSys.powerLoadPct!).toBeGreaterThan(100);
    expect(winterSys.powerDemand!).toBeGreaterThan(winterSys.powerCapacity!);
  });

  it('T3-07 (F4xF12): night power demand surge + night_markets ordinance', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 24;
    civ.residents = 24;
    civ.ordinances.night_markets = true;
    clearRectArena(w, 45, 45, 10, 8, 1, 1, 'grass');
    setStruct(w, 46, 46, 'town_hall', 1, 3);
    setStruct(w, 47, 46, 'power_plant', 1, 3);
    placeCompletedRoad(
      w,
      [
        { x: 47, y: 47 },
        { x: 48, y: 47 },
        { x: 49, y: 47 },
        { x: 50, y: 47 },
      ],
      1,
      'street',
      true
    );
    setStruct(w, 48, 46, 'tavern', 1, 3);
    setStruct(w, 49, 46, 'emporium', 1, 3);
    setStruct(w, 50, 46, 'market', 1, 3);

    w.dayTime = 0.28;
    const daySys = evaluateCitySystems(w).get(1)!;
    const dayEcon = computeEconomyBreakdown(w, civ);

    w.dayTime = 0.96;
    const nightSys = evaluateCitySystems(w).get(1)!;
    const nightEcon = computeEconomyBreakdown(w, civ);

    expect(nightEcon.goldPerTick).toBeGreaterThan(dayEcon.goldPerTick);
    expect(nightSys.powerDemand!).toBeGreaterThan(daySys.powerDemand! * 1.2);
  });

  it('T3-08 (F5xF8): dragging civ_road over drawbridge & adjacent canal preserves pipes/tunnels & passability', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 45, 45, 8, 5, 1, 1, 'grass');
    carveWaterChannel(w, 48, 47, 1, 1);
    expect(w.applyToolToTiles('civ_canal', [{ x: 48, y: 46 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_drawbridge', [{ x: 48, y: 47 }]).appliedCount).toBe(1);
    w.tiles[47][48].waterPipe = true;
    w.tiles[47][48].subwayTunnel = true;

    const drag = w.computeDragTiles('civ_road', { x: 47, y: 47 }, { x: 49, y: 47 });
    w.applyToolToTiles('civ_road', drag);
    expect(w.tiles[47][48].structure).toBe('drawbridge');
    expect(w.tiles[47][48].waterPipe).toBe(true);
    expect(w.tiles[47][48].subwayTunnel).toBe(true);
    expect(isRoadPassable(w.tiles[47][48])).toBe(true);
    expect(isNavigableWater(w.tiles[46][48])).toBe(true);
  });

  it('T3-09 (F6xF8): digging canal + drawbridge unlocks ferry transit between landlocked bays', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.getChosenCiv().era = 2;
    clearRectArena(w, 40, 40, 20, 9, 1, 1, 'grass');
    carveWaterChannel(w, 40, 40, 4, 9);
    carveWaterChannel(w, 56, 40, 4, 9);

    setStruct(w, 46, 41, 'town_hall', 1, 2);
    w.applyToolToTiles('civ_ferry_terminal', [{ x: 44, y: 42 }]);
    w.applyToolToTiles('civ_ferry_terminal', [{ x: 55, y: 42 }]);
    w.applyToolToTiles(
      'civ_canal',
      Array.from({ length: 12 }, (_, i) => ({ x: 44 + i, y: 44 }))
    );
    w.applyToolToTiles('civ_drawbridge', [{ x: 49, y: 44 }]);
    placeCompletedRoad(
      w,
      [
        { x: 47, y: 41 },
        { x: 48, y: 41 },
        { x: 49, y: 41 },
        { x: 49, y: 42 },
        { x: 49, y: 43 },
        { x: 49, y: 45 },
        { x: 49, y: 46 },
      ],
      1
    );
    setStruct(w, 48, 42, 'house', 1, 2);
    setStruct(w, 48, 46, 'house', 1, 2);

    evaluateCitySystems(w);
    const ferryLine = w.transitLines.find((l) => l.civId === 1 && l.mode === 'ferry');
    expect(ferryLine).toBeDefined();
    expect(ferryLine!.path?.some((p) => p.x === 49 && p.y === 44)).toBe(true);
    expect(w.tiles[42][48].roadConnected).toBe(true);
    expect(w.tiles[46][48].roadConnected).toBe(true);
  });

  it('T3-10 (F6xF15): cross-civ ferry line between Solaris (1) and Azurea (2) + war cutoff', () => {
    const w = createIsolatedWorld('twin_continents', 2026);
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.civs[2].isAlive = false;
    w.civs[0].era = 2;
    w.civs[0].population = 50;
    w.civs[0].residents = 50;
    w.civs[1].era = 2;
    w.civs[1].population = 8;
    w.civs[1].residents = 8;
    w.setDiplomacy(1, 2, 'trade');

    carveWaterChannel(w, 56, 52, 14, 7);
    setStruct(w, 53, 55, 'town_hall', 1, 3);
    placeCompletedRoad(w, [{ x: 54, y: 55 }], 1);
    for (let y = 53; y <= 56; y++) {
      if (y !== 55) setStruct(w, 54, y, 'apartment', 1, 3);
    }
    setStruct(w, 55, 55, 'ferry_terminal', 1, 3);

    setStruct(w, 72, 55, 'town_hall', 2, 3);
    placeCompletedRoad(w, [{ x: 71, y: 55 }], 2);
    for (let y = 53; y <= 56; y++) {
      if (y !== 55) setStruct(w, 72, y, 'factory', 2, 3);
    }
    setStruct(w, 70, 55, 'ferry_terminal', 2, 3);

    const rTrade = evaluateCitySystems(w);
    expect(rTrade.get(1)!.crossCivLabor!.ferryCommuters).toBeGreaterThan(0);
    expect(rTrade.get(2)!.crossCivLabor!.foreignWorkersIn).toBeGreaterThan(0);

    w.setDiplomacy(1, 2, 'war');
    const rWar = evaluateCitySystems(w);
    expect(rWar.get(1)!.crossCivLabor!.ferryCommuters).toBe(0);
    expect(rWar.get(2)!.crossCivLabor!.foreignWorkersIn).toBe(0);
  });

  it('T3-11 (F7xF8): inland 2x2 cargo_seaport placed beside sea-connected canal basin', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 20;
    civ.residents = 20;
    clearRectArena(w, 40, 40, 14, 8, 1, 1, 'grass');
    carveWaterChannel(w, 40, 40, 2, 8);
    w.applyToolToTiles(
      'civ_canal',
      Array.from({ length: 6 }, (_, i) => ({ x: 42 + i, y: 43 }))
    );
    w.applyToolToTiles('civ_canal', [
      { x: 46, y: 44 },
      { x: 47, y: 44 },
    ]);
    setStruct(w, 49, 40, 'town_hall', 1, 3);
    for (let dx = 0; dx < 3; dx++) setStruct(w, 49 + dx, 41, 'factory', 1, 3);

    const res = w.applyToolToTiles('civ_cargo_seaport', [{ x: 48, y: 43 }]);
    expect(res.appliedCount).toBe(1);
    w.units = [];
    w.stepWorldTick();
    w.stepRealtime(0.25);
    const sys = evaluateCitySystems(w).get(1)!;
    expect(computeSeaportExportReport(w, civ, sys.goodsProduced, sys.goodsDemanded).exportedGoods).toBeGreaterThan(0);
    expect(w.units.some((u) => u.civId === 1 && u.role === 'cargo_ship')).toBe(true);
  });

  it('T3-12 (F7xF10): cargo_seaport exports in Summer vs Winter under seasonal modifiers', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 20;
    civ.residents = 20;
    clearRectArena(w, 40, 40, 12, 8, 1, 1, 'grass');
    carveWaterChannel(w, 48, 40, 4, 8);
    setStruct(w, 41, 42, 'town_hall', 1, 3);
    placeCompletedRoad(w, [{ x: 42, y: 42 }, { x: 43, y: 42 }, { x: 44, y: 42 }, { x: 45, y: 42 }], 1);
    for (let dx = 0; dx < 3; dx++) setStruct(w, 42 + dx, 44, 'factory', 1, 3);
    w.applyToolToTiles('civ_cargo_seaport', [{ x: 46, y: 42 }]);

    w.month = 5;
    w.season = 'Summer';
    const sumSys = evaluateCitySystems(w).get(1)!;
    const sumPort = computeSeaportExportReport(w, civ, sumSys.goodsProduced, sumSys.goodsDemanded);
    const sumEcon = computeEconomyBreakdown(w, civ);

    w.month = 11;
    w.season = 'Winter';
    const winSys = evaluateCitySystems(w).get(1)!;
    const winPort = computeSeaportExportReport(w, civ, winSys.goodsProduced, winSys.goodsDemanded);
    const winEcon = computeEconomyBreakdown(w, civ);

    expect(sumPort.exportedGoods).toBeGreaterThan(0);
    expect(winPort.exportedGoods).toBeGreaterThan(0);
    expect(winSys.powerDemand!).toBeGreaterThan(sumSys.powerDemand!);
    expect(Number.isFinite(sumEcon.goldPerTick) && sumEcon.goldPerTick > 0).toBe(true);
    expect(Number.isFinite(winEcon.goldPerTick) && winEcon.goldPerTick > 0).toBe(true);
  });

  it('T3-13 (F7xF13): cargo_seaport + sea lane reaching 128x128 border unlocks maritime NeighborContract', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 20;
    civ.residents = 20;
    civ.food = 500;
    civ.stone = 500;
    clearRectArena(w, 0, 42, 16, 8, 1, 1, 'grass');
    carveWaterChannel(w, 0, 44, 8, 3);
    setStruct(w, 10, 44, 'town_hall', 1, 3);
    for (let dx = 0; dx < 3; dx++) setStruct(w, 10 + dx, 46, 'factory', 1, 3);
    w.applyToolToTiles('civ_cargo_seaport', [{ x: 8, y: 44 }]);
    w.stepWorldTick();
    expect(scanBorderConnections(w.tiles).some((b) => b.kind === 'sea' && b.side === 'W' && b.civId === 1)).toBe(
      true
    );
    expect(
      w.neighborContracts.some((c) => c.active && c.connectedBy === 'sea' && c.goldDeltaPerTick > 0)
    ).toBe(true);
  });

  it('T3-14 (F8xF13): canal dug to 128x128 map border creates a Sea Lane border link', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.getChosenCiv().era = 2;
    clearRectArena(w, 0, 58, 6, 5, 1, 1, 'grass');
    w.applyToolToTiles(
      'civ_canal',
      [0, 1, 2, 3, 4].map((x) => ({ x, y: 60 }))
    );
    const links = scanBorderConnections(w.tiles);
    expect(links).toContainEqual(expect.objectContaining({ side: 'W', x: 0, y: 60, kind: 'sea' }));
  });

  it('T3-15 (F9xF11): Winter + Night simultaneous M3 rendering emits zero NaNs & balanced save/restore', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    w.season = 'Winter';
    w.dayTime = 0.96;
    clearRectArena(w, 36, 36, 12, 12, 1, 1, 'grass');
    carveWaterChannel(w, 36, 36, 3, 12);
    placeCompletedRoad(w, [{ x: 40, y: 40 }, { x: 41, y: 40 }, { x: 42, y: 40 }], 1, 'tree_avenue');
    const apt = setStruct(w, 40, 39, 'apartment', 1, 3);
    const emp = setStruct(w, 41, 39, 'emporium', 1, 3);
    w.applyToolToTiles('civ_cargo_seaport', [{ x: 39, y: 42 }]);
    w.applyToolToTiles('civ_world_tree_sanctum', [{ x: 43, y: 42 }]);
    w.transitLines = [
      {
        id: 'bus_w_n',
        civId: 1,
        mode: 'bus',
        from: { x: 40, y: 40 },
        to: { x: 42, y: 40 },
        path: [
          { x: 40, y: 40 },
          { x: 41, y: 40 },
          { x: 42, y: 40 },
        ],
        riders: 12,
      },
    ];

    const nightFactor = getNightModifiers(0.96).nightFactor;
    const mock = createMockCtx();
    const camPos = tileToWorld(40, 40, 0);
    const cam = { x: camPos.x, y: camPos.y, zoom: 1.0, rotation: 0 as const };

    drawUrbanLotApronAndPocketInfill(mock.ctx, w, apt, 640, 360, TILE_W, TILE_H, 1, 0, nightFactor, 12);
    drawRoadCurvesAndSpecialInfra(
      mock.ctx,
      w,
      w.tiles[40][40],
      640,
      360,
      TILE_W,
      TILE_H,
      1,
      0,
      true,
      true,
      true,
      true,
      0.3,
      0.22,
      '#64748b',
      '#334155',
      nightFactor,
      12
    );
    expect(renderResidentialArchitecture(makeArchCtx(mock.ctx, w, apt, 'apartment', { nightFactor }))).toBe(true);
    expect(renderCommercialArchitecture(makeArchCtx(mock.ctx, w, emp, 'emporium', { nightFactor }))).toBe(true);
    expect(
      renderLandmarkFaithDefenseArchitecture(
        makeArchCtx(mock.ctx, w, w.tiles[42][39], 'cargo_seaport', { mw: 2, mh: 2, nightFactor })
      )
    ).toBe(true);
    expect(
      renderLandmarkFaithDefenseArchitecture(
        makeArchCtx(mock.ctx, w, w.tiles[42][43], 'world_tree_sanctum', { mw: 4, mh: 4, nightFactor })
      )
    ).toBe(true);
    drawContinuousTransitAndPedestrians(mock.ctx, w, cam, 1280, 720, nightFactor, 12);
    drawRouteQueryOverlay(mock.ctx, w, cam, 1280, 720, { x: 39, y: 42 }, 12);

    expect(mock.fillCalls).toBeGreaterThan(0);
    expect(mock.nonFiniteArgs).toEqual([]);
    expect(mock.saveDepth).toBe(0);
  });

  it('T3-16 (F10xF12): Winter + Night combined modifiers & procedural music', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    const civ = w.getChosenCiv();
    civ.era = 3;
    const sound = new SoundEngine();

    w.month = 0;
    w.season = 'Spring';
    w.dayTime = 0.28;
    const springDayPower = evaluateCitySystems(w).get(1)!.powerDemand!;

    w.month = 11;
    w.season = 'Winter';
    w.dayTime = 0.96;

    const sMod = getSeasonalModifiers('Winter');
    const nMod = getNightModifiers(0.96);
    const econ = computeEconomyBreakdown(w, civ);
    const winterNightPower = evaluateCitySystems(w).get(1)!.powerDemand!;
    expect(() => sound.playClick()).not.toThrow();
    expect(winterNightPower).toBeGreaterThan(springDayPower);
    expect(sMod.powerDemandMult * nMod.powerDemandMult).toBeGreaterThan(1.3);
    expect(Number.isFinite(econ.goldPerTick)).toBe(true);
  });

  it('T3-17 (F13xF14): map-edge connections + seaport triggers Merchant Armada dilemma', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 18; // < 28 so merchant_armada is not shadowed
    civ.residents = 18;
    civ.food = 500;
    clearRectArena(w, 0, 42, 16, 8, 1, 1, 'grass');
    carveWaterChannel(w, 0, 44, 6, 3);
    setStruct(w, 8, 43, 'town_hall', 1, 3);
    for (let dx = 0; dx < 3; dx++) setStruct(w, 9 + dx, 45, 'factory', 1, 3);
    placeCompletedRoad(
      w,
      Array.from({ length: 8 }, (_, x) => ({ x, y: 42 })),
      1,
      'highway'
    );
    w.applyToolToTiles('civ_cargo_seaport', [{ x: 6, y: 44 }]);

    for (let i = 0; i < 6 && !w.pendingDilemmas.some((d) => d.kind === 'merchant_armada'); i++) {
      w.stepWorldTick();
    }
    const d = w.pendingDilemmas.find((x) => x.kind === 'merchant_armada');
    expect(d).toBeDefined();
    const goldBefore = civ.gold;
    expect(w.resolveCivicDilemma(d!.id, 'free_port_tariff')).toBe(true);
    expect(civ.gold).toBeGreaterThan(goldBefore);
  });

  it('T3-18 (F14xF16): Grand Festival dilemma + active Patron Deity Street Festival', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    const civ = w.getChosenCiv();
    civ.era = 2; // < 3 so worlds_fair does not shadow grand_festival
    civ.population = 32;
    civ.residents = 32;
    civ.health = 75;
    civ.food = 500;
    w.faith = 400;
    setStruct(w, 20, 20, 'town_hall', 1, 2);
    placeCompletedRoad(w, [{ x: 21, y: 20 }], 1);
    setStruct(w, 22, 20, 'shrine', 1, 2);
    setStruct(w, 23, 20, 'amphitheater', 1, 2);
    setStruct(w, 24, 20, 'tavern', 1, 2);

    w.selectDeityAspect('sun_architect');
    expect(w.triggerStreetFestival()).toBe(true);

    for (let i = 0; i < 5 && !w.pendingDilemmas.some((d) => d.kind === 'grand_festival'); i++) {
      w.stepWorldTick();
    }
    const d = w.pendingDilemmas.find((x) => x.kind === 'grand_festival');
    expect(d).toBeDefined();
    expect(w.resolveCivicDilemma(d!.id, d!.choices[0].id)).toBe(true);
    expect(w.activeFestivalTimer).toBeGreaterThan(0);
    expect(w.units.some((u) => u.civId === 1 && u.role === 'parade_float')).toBe(true);
  });

  it('T3-19 (F15xF13): cross-civ border highway (Civ 1 -> Civ 2 -> map edge) + war severance', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.civs[2].isAlive = false;
    w.civs[0].era = 2;
    w.civs[0].population = 50;
    w.civs[0].residents = 50;
    w.civs[1].era = 2;
    w.civs[1].population = 8;
    w.civs[1].residents = 8;
    w.setDiplomacy(1, 2, 'trade');

    const edgeX = MAP_SIZE - 1;
    setStruct(w, edgeX - 17, 30, 'town_hall', 1, 3);
    setStruct(w, edgeX - 16, 29, 'apartment', 1, 3);
    setStruct(w, edgeX - 7, 30, 'town_hall', 2, 3);
    for (let x = edgeX - 8; x <= edgeX - 5; x++) setStruct(w, x, 29, 'factory', 2, 3);
    placeCompletedRoad(
      w,
      Array.from({ length: 17 }, (_, i) => ({ x: edgeX - 16 + i, y: 30 })),
      1,
      'highway'
    );
    for (let x = edgeX - 11; x <= edgeX; x++) w.tiles[30][x].ownerCivId = 2;

    const conns = scanBorderConnections(w.tiles);
    expect(conns).toContainEqual(expect.objectContaining({ side: 'E', x: edgeX, y: 30, kind: 'highway', civId: 2 }));
    expect(evaluateCitySystems(w).get(1)!.crossCivLabor!.residentsWorkingAbroad).toBeGreaterThan(0);

    w.setDiplomacy(1, 2, 'war');
    expect(evaluateCitySystems(w).get(1)!.crossCivLabor!.residentsWorkingAbroad).toBe(0);
  });

  it('T3-20 (F16xF17): Sun Architect + 3x3 Solar Colossus remains intact after aspect switch', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 45, 45, 5, 5, 1, 1, 'grass');
    expect(w.selectDeityAspect('sun_architect')).toBe(true);
    expect(w.applyToolToTiles('civ_solar_colossus', [{ x: 46, y: 46 }]).appliedCount).toBe(1);
    expect(w.selectDeityAspect('ocean_sovereign')).toBe(true);
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        expect(w.tiles[46 + dy][46 + dx].structure).toBe('solar_colossus');
      }
    }
  });

  it('T3-21 (F17xF5): overwriting 1x1 cottages to build 3x3 Mega-Wonder & overwrite protection', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 45, 45, 5, 5, 1, 1, 'grass');
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        setStruct(w, 46 + dx, 46 + dy, 'house', 1, 3);
      }
    }
    w.tiles[47][47].waterPipe = true;

    expect(w.applyToolToTiles('civ_solar_colossus', [{ x: 46, y: 46 }]).appliedCount).toBe(1);
    expect(w.tiles[47][47].waterPipe).toBe(true);
    expect(w.tiles[47][47].structure).toBe('solar_colossus');
    expect(w.applyToolToTiles('civ_road', [{ x: 47, y: 47 }]).appliedCount).toBe(0);
  });

  it('T3-22 (F17xF18): 4x4 Mega-Wonder save/load round-trip', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 45, 45, 6, 6, 1, 1, 'grass');
    expect(w.applyToolToTiles('civ_world_tree_sanctum', [{ x: 46, y: 46 }]).appliedCount).toBe(1);
    const loaded = WorldState.deserialize(w.serialize());
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const cell = loaded.tiles[46 + dy][46 + dx];
        expect(isMegaWonder(cell.structure)).toBe(true);
        expect(cell.multiTileSize).toEqual({ w: 4, h: 4 });
        expect(cell.multiTileOrigin).toEqual({ x: 46, y: 46 });
      }
    }
  });

  it('T3-23 (F6xF16): Ocean Sovereign Deity Aspect boosts maritime seaport throughput across tick', () => {
    const w = createIsolatedWorld('archipelago_realms', 2026);
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    w.units = [];
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 24;
    civ.residents = 24;
    civ.food = 500;
    clearRectArena(w, 40, 40, 20, 8, 1, 1, 'grass');
    carveWaterChannel(w, 46, 40, 8, 8);
    setStruct(w, 42, 42, 'town_hall', 1, 3);
    placeCompletedRoad(w, [{ x: 43, y: 42 }, { x: 44, y: 42 }], 1);
    for (let dx = 0; dx < 3; dx++) setStruct(w, 41 + dx, 44, 'factory', 1, 3);
    w.applyToolToTiles('civ_ferry_terminal', [{ x: 45, y: 43 }]);
    w.applyToolToTiles('civ_ferry_terminal', [{ x: 54, y: 43 }]);
    w.applyToolToTiles('civ_cargo_seaport', [{ x: 44, y: 41 }]);

    const baseGold = computeEconomyBreakdown(w, civ).goldPerTick;
    expect(w.selectDeityAspect('ocean_sovereign')).toBe(true);
    const deityGold = computeEconomyBreakdown(w, civ).goldPerTick;
    expect(deityGold).toBeGreaterThan(baseGold);
    w.stepWorldTick();
    expect(w.deityAspect).toBe('ocean_sovereign');
    expect(w.transitLines.some((l) => l.mode === 'ferry')).toBe(true);
  }, 15_000);

  it('T3-24 (F4xF15): cross-civ commuters alleviate job shortage badge', () => {
    const w = createIsolatedWorld();
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass', 10);
    w.civs[2].isAlive = false;
    w.civs[0].era = 2;
    w.civs[0].population = 60;
    w.civs[0].residents = 60;
    w.civs[1].era = 2;
    w.civs[1].population = 8;
    w.civs[1].residents = 8;
    w.setDiplomacy(1, 2, 'alliance');

    setStruct(w, 41, 42, 'town_hall', 1, 3);
    setStruct(w, 41, 41, 'aqueduct', 1, 3);
    setStruct(w, 41, 43, 'power_plant', 1, 3);
    const apt = setStruct(w, 42, 41, 'apartment', 1, 3);
    placeCompletedRoad(w, [{ x: 42, y: 42 }, { x: 43, y: 42 }, { x: 44, y: 42 }], 1, 'street', true);

    setStruct(w, 52, 42, 'town_hall', 2, 3);
    for (let x = 51; x <= 55; x++) setStruct(w, x, 41, 'factory', 2, 3);
    placeCompletedRoad(
      w,
      [
        { x: 46, y: 42 },
        { x: 47, y: 42 },
        { x: 48, y: 42 },
        { x: 49, y: 42 },
        { x: 50, y: 42 },
        { x: 51, y: 42 },
      ],
      2
    );

    evaluateCitySystems(w);
    expect(apt.missingUtility).toBe('job');

    placeCompletedRoad(w, [{ x: 45, y: 42 }], 1);
    const reports = evaluateCitySystems(w);
    expect(reports.get(1)!.crossCivLabor!.residentsWorkingAbroad).toBeGreaterThan(0);
    expect(apt.missingUtility).toBe('none');
  });
});

describe('IsoPantheon Expansion E2E — Tier 4: Real-World End-User Workload Scenarios (10 scenarios)', () => {
  it('T4-01: Tactile Metropolis Masterplan (4x4 zones, service rings, problem badges, overwrite + undo/redo)', () => {
    const w = createIsolatedWorld('living_pantheon', 2026);
    w.infiniteMana = false;
    clearFullMap(w, null, 1, 'grass', 10);
    const civ = w.getChosenCiv();
    civ.era = 3;
    civ.population = 50;
    civ.residents = 50;
    seedStockpiles(w, 1, { food: 400, wood: 900, stone: 900, gold: 900, knowledge: 600, faith: 450 });
    clearRectArena(w, 40, 40, 24, 24, 1, 1, 'grass', 10);

    expect(w.autoZoneGridRoads).toBe(false);
    setStruct(w, 41, 41, 'town_hall', 1, 3);
    placeCompletedRoad(
      w,
      Array.from({ length: 14 }, (_, i) => ({ x: 42 + i, y: 41 })),
      1,
      'street',
      true
    );
    placeCompletedRoad(
      w,
      Array.from({ length: 14 }, (_, i) => ({ x: 42 + i, y: 46 })),
      1,
      'street',
      true
    );
    placeCompletedRoad(
      w,
      [
        { x: 48, y: 42 },
        { x: 48, y: 43 },
        { x: 48, y: 44 },
        { x: 48, y: 45 },
      ],
      1,
      'street',
      true
    );

    const aptCoords = w.computeDragTiles('civ_apartment', { x: 44, y: 42 }, { x: 47, y: 45 });
    const offCoords = w.computeDragTiles('civ_office', { x: 49, y: 42 }, { x: 52, y: 45 });
    const aptPreview = w.previewToolDetails('civ_apartment', aptCoords);
    const offPreview = w.previewToolDetails('civ_office', offCoords);
    expect(aptPreview.validTiles).toBe(16);
    expect(aptPreview.housingDelta).toBeGreaterThan(0);
    expect(offPreview.validTiles).toBe(16);
    expect(offPreview.jobsDelta).toBeGreaterThan(0);

    expect(w.applyToolToTiles('civ_apartment', aptCoords).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_office', offCoords).appliedCount).toBe(1);

    setStruct(w, 43, 42, 'aqueduct', 1, 3);
    setStruct(w, 43, 43, 'power_plant', 1, 3);
    setStruct(w, 46, 47, 'hospital', 1, 3);
    setStruct(w, 47, 47, 'fire_station', 1, 3);
    setStruct(w, 48, 47, 'school', 1, 3);

    // Complete 4x4 construction sites
    for (const c of [...aptCoords, ...offCoords]) {
      w.tiles[c.y][c.x].buildProgress = 100;
    }

    expect(getStructureServiceRadius('hospital', civ)).toBe(10);
    expect(getStructureServiceRadius('fire_station', civ)).toBe(12);
    expect(getStructureServiceRadius('school', civ)).toBe(10);

    evaluateCitySystems(w);
    for (const c of [...aptCoords, ...offCoords]) {
      expect(w.tiles[c.y][c.x].missingUtility).toBe('none');
    }

    // Overwrite 1x1 house with bus_tram road preserving waterPipe & subwayTunnel, then undo/redo
    const h = setStruct(w, 43, 40, 'house', 1, 3);
    h.waterPipe = true;
    h.subwayTunnel = true;
    w.activeRoadStyle = 'bus_tram';
    expect(w.applyToolToTiles('civ_road', [{ x: 43, y: 40 }]).appliedCount).toBe(1);
    expect(w.tiles[40][43].structure).toBe('road');
    expect(w.tiles[40][43].waterPipe).toBe(true);
    expect(w.tiles[40][43].subwayTunnel).toBe(true);

    expect(w.undo().restored).toBe(true);
    expect(w.tiles[40][43].structure).toBe('house');
    expect(w.redo().restored).toBe(true);
    expect(w.tiles[40][43].structure).toBe('road');
  });

  it('T4-02: Archipelago Ferry & Canal Commerce (canal + drawbridge, ferries, 2x2 seaport exports)', () => {
    const w = createIsolatedWorld('archipelago_realms', 2026);
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 24;
    civ.residents = 24;
    clearRectArena(w, 40, 40, 24, 12, 1, 1, 'grass');
    carveWaterChannel(w, 40, 40, 4, 12);
    carveWaterChannel(w, 59, 40, 5, 12);

    w.applyToolToTiles(
      'civ_canal',
      Array.from({ length: 15 }, (_, i) => ({ x: 44 + i, y: 45 }))
    );
    w.applyToolToTiles('civ_drawbridge', [{ x: 51, y: 45 }]);
    setStruct(w, 50, 41, 'town_hall', 1, 3);
    placeCompletedRoad(
      w,
      [41, 42, 43, 44, 46, 47, 48, 49].map((y) => ({ x: 51, y })),
      1
    );
    setStruct(w, 52, 42, 'house', 1, 3);
    setStruct(w, 52, 49, 'house', 1, 3);
    w.applyToolToTiles('civ_ferry_terminal', [{ x: 44, y: 43 }]);
    w.applyToolToTiles('civ_ferry_terminal', [{ x: 58, y: 43 }]);
    w.applyToolToTiles('civ_cargo_seaport', [{ x: 45, y: 46 }]);
    for (let dx = 0; dx < 3; dx++) {
      for (let dy = 0; dy < 3; dy++) {
        setStruct(w, 48 + dx, 46 + dy, 'factory', 1, 3);
      }
    }

    evaluateCitySystems(w);
    w.units = [];
    for (let i = 0; i < 3; i++) w.stepWorldTick();
    for (let i = 0; i < 20; i++) w.stepRealtime(0.25);

    const ferryLine = w.transitLines.find((l) => l.civId === 1 && l.mode === 'ferry');
    expect(ferryLine).toBeDefined();
    expect(ferryLine!.path?.some((p) => p.x === 51 && p.y === 45)).toBe(true);
    expect(w.units.some((u) => u.civId === 1 && u.role === 'ferry')).toBe(true);
    expect(w.units.some((u) => u.civId === 1 && u.role === 'cargo_ship')).toBe(true);
    const sys = evaluateCitySystems(w).get(1)!;
    const portRep = computeSeaportExportReport(w, civ, sys.goodsProduced, sys.goodsDemanded);
    expect(portRep.exportedGoods).toBeGreaterThan(0);
    expect(portRep.goldPerTick).toBeGreaterThan(0);
    expect(w.tiles[42][52].roadConnected).toBe(true);
    expect(w.tiles[49][52].roadConnected).toBe(true);
  }, 15_000);

  it('T4-03: Four-Season & Day-Night Cycle (12 months + 24h loop + night_markets + SoundEngine)', async () => {
    const w = createIsolatedWorld('living_pantheon', 2026);
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    w.units = [];
    const civ = w.getChosenCiv();
    civ.era = 3;
    civ.population = 24;
    civ.residents = 24;
    civ.food = 400;
    civ.ordinances.night_markets = true;
    civ.capital = { x: 20, y: 20 };
    civ.cities = [{ x: 20, y: 20 }];
    setStruct(w, 20, 20, 'town_hall', 1, 3);
    placeCompletedRoad(w, [{ x: 21, y: 20 }, { x: 22, y: 20 }, { x: 23, y: 20 }], 1, 'street', true);
    setStruct(w, 21, 21, 'house', 1, 3);
    setStruct(w, 22, 19, 'farm', 1, 3);
    setStruct(w, 23, 19, 'farm', 1, 3);
    setStruct(w, 22, 21, 'power_plant', 1, 3);
    setStruct(w, 23, 21, 'tavern', 1, 3);
    setStruct(w, 24, 20, 'emporium', 1, 3);
    const sound = new SoundEngine();

    w.month = 0;
    const seasonFood = new Map<Season, number>();
    for (let i = 0; i < 12; i++) {
      w.stepWorldTick();
      const econ = computeEconomyBreakdown(w, civ);
      seasonFood.set(w.season, Math.max(seasonFood.get(w.season) ?? 0, econ.foodPerTick));
      if (i % 4 === 3) await new Promise<void>((r) => setTimeout(r, 0));
    }
    expect(seasonFood.size).toBe(4);
    expect(seasonFood.get('Summer')!).toBeGreaterThanOrEqual(seasonFood.get('Spring')! * 1.18);
    expect(getSeasonalModifiers('Winter').powerDemandMult).toBeGreaterThanOrEqual(1.28);

    w.autoCycleDay = true;
    w.dayTime = 0;
    sound.setMasterVolume(0.5);
    sound.setSfxMuted(false);
    for (let i = 0; i < 75; i++) {
      w.stepRealtime(1.0);
    }
    w.dayTime = 0.28;
    const dayEcon = computeEconomyBreakdown(w, civ);
    const dayPower = evaluateCitySystems(w).get(1)!.powerDemand!;
    w.dayTime = 0.96;
    const nightEcon = computeEconomyBreakdown(w, civ);
    const nightPower = evaluateCitySystems(w).get(1)!.powerDemand!;
    expect(nightEcon.goldPerTick).toBeGreaterThan(dayEcon.goldPerTick);
    expect(nightPower).toBeGreaterThan(dayPower);
  }, 35_000);

  it('T4-04: Continental Highway, Rail & Regional Contracts (border links, contracts, dilemma + save)', () => {
    const w = createIsolatedWorld('living_pantheon', 2026);
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    for (const c of w.civs) if (c.id !== 1) c.isAlive = false;
    w.units = [];
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 48;
    civ.residents = 48;
    civ.food = 5;
    civ.stone = 5;
    civ.gold = 300;
    clearRectArena(w, 0, 65, 28, 63, 1, 1, 'grass');
    setStruct(w, 24, 68, 'town_hall', 1, 3);
    setStruct(w, 23, 67, 'power_plant', 1, 3);
    setStruct(w, 24, 67, 'power_plant', 1, 3);
    for (let dx = 0; dx < 3; dx++) setStruct(w, 25 + dx, 67, 'factory', 1, 3);

    placeCompletedRoad(
      w,
      Array.from({ length: 24 }, (_, x) => ({ x, y: 68 })),
      1,
      'highway'
    );
    setStruct(w, 24, 70, 'train_station', 1, 3);
    for (let y = 71; y < MAP_SIZE; y++) {
      setStruct(w, 24, y, 'rail_track', 1, 3);
    }

    for (let i = 0; i < 6; i++) w.stepWorldTick();
    const conns = scanBorderConnections(w.tiles);
    expect(conns.some((c) => c.kind === 'highway' && c.side === 'W')).toBe(true);
    expect(conns.some((c) => c.kind === 'rail' && c.side === 'S')).toBe(true);
    expect(w.neighborContracts.some((c) => c.active && c.kind.startsWith('export_'))).toBe(true);
    expect(w.neighborContracts.some((c) => c.active && c.kind.startsWith('import_'))).toBe(true);

    const d = w.pendingDilemmas[0];
    expect(d).toBeDefined();
    expect(w.resolveCivicDilemma(d.id, d.choices[0].id)).toBe(true);
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.resolvedDilemmaIds).toContain(d.id);
    loaded.stepWorldTick();
    expect(loaded.pendingDilemmas.some((x) => x.id === d.id)).toBe(false);
  }, 15_000);

  it('T4-05: Cross-Civilization Alliance, Commuting & War Cutoff (alliance -> war -> neutral)', () => {
    const w = createIsolatedWorld('twin_continents', 2026);
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass', 10);
    w.civs[2].isAlive = false;
    w.civs[0].era = 2;
    w.civs[0].population = 55;
    w.civs[0].residents = 55;
    w.civs[1].era = 2;
    w.civs[1].population = 8;
    w.civs[1].residents = 8;
    w.setDiplomacy(1, 2, 'alliance');

    carveWaterChannel(w, 56, 52, 14, 7);
    setStruct(w, 53, 55, 'town_hall', 1, 3);
    setStruct(w, 53, 54, 'aqueduct', 1, 3);
    setStruct(w, 53, 56, 'power_plant', 1, 3);
    placeCompletedRoad(w, [{ x: 54, y: 55 }], 1, 'street', true);
    const apt = setStruct(w, 54, 54, 'apartment', 1, 3);
    setStruct(w, 55, 55, 'ferry_terminal', 1, 3);

    setStruct(w, 72, 55, 'town_hall', 2, 3);
    placeCompletedRoad(w, [{ x: 71, y: 55 }], 2);
    for (let y = 53; y <= 56; y++) {
      if (y !== 55) setStruct(w, 72, y, 'factory', 2, 3);
    }
    setStruct(w, 70, 55, 'ferry_terminal', 2, 3);

    let r = evaluateCitySystems(w);
    expect(r.get(1)!.crossCivLabor!.ferryCommuters).toBeGreaterThan(0);
    expect(r.get(1)!.crossCivLabor!.residentsWorkingAbroad).toBeGreaterThan(0);
    expect(r.get(2)!.crossCivLabor!.foreignWorkersIn).toBeGreaterThan(0);
    expect(r.get(1)!.crossCivLabor!.netWageTaxGold).not.toBe(0);
    expect(apt.missingUtility).toBe('none');

    w.setDiplomacy(1, 2, 'war');
    r = evaluateCitySystems(w);
    expect(r.get(1)!.crossCivLabor!.ferryCommuters).toBe(0);
    expect(r.get(1)!.crossCivLabor!.residentsWorkingAbroad).toBe(0);
    expect(r.get(2)!.crossCivLabor!.foreignWorkersIn).toBe(0);

    w.setDiplomacy(1, 2, 'neutral');
    r = evaluateCitySystems(w);
    expect(r.get(1)!.crossCivLabor!.ferryCommuters).toBeGreaterThan(0);
    expect(r.get(1)!.crossCivLabor!.residentsWorkingAbroad).toBeGreaterThan(0);
  });

  it('T4-06: Pantheon Ascension & Mega-Wonder Victory (Deity perks, festival, 3x3 & 4x4 Mega-Wonders)', () => {
    const w = createIsolatedWorld('living_pantheon', 2026);
    w.infiniteMana = false;
    seedStockpiles(w, 1, { food: 600, wood: 900, stone: 900, gold: 900, knowledge: 900, faith: 500 });
    clearRectArena(w, 45, 45, 12, 12, 1, 1, 'grass');

    expect(w.selectDeityAspect('sun_architect')).toBe(true);
    for (let i = 0; i < 2; i++) w.grantEpiphany(1);
    expect(w.getChosenCiv().era).toBe(3);
    w.stepWorldTick();
    expect(w.deityPerkTier).toBeGreaterThan(1);

    expect(w.triggerStreetFestival()).toBe(true);
    expect(w.units.some((u) => u.civId === 1 && u.role === 'parade_float')).toBe(true);
    expect(w.effects.some((e) => e.type === 'fireworks')).toBe(true);

    expect(w.applyToolToTiles('civ_solar_colossus', [{ x: 46, y: 46 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_world_tree_sanctum', [{ x: 50, y: 46 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_road', [{ x: 47, y: 47 }]).appliedCount).toBe(0);

    const vBefore = w.evaluateVictories(true);
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.deityAspect).toBe('sun_architect');
    expect(loaded.deityPerkTier).toBe(w.deityPerkTier);
    expect(loaded.activeFestivalTimer).toBe(w.activeFestivalTimer);
    expect(loaded.tiles[46][46].structure).toBe('solar_colossus');
    expect(loaded.tiles[46][50].structure).toBe('world_tree_sanctum');
    expect(loaded.evaluateVictories(true)).toEqual(vBefore);
  });

  it('T4-07: Volcanic Caldera Tunnel & Canal Engineering (tunnels, canal/drawbridge, Winter/Night M3 render)', () => {
    const w = createIsolatedWorld('volcanic_caldera', 2026);
    w.infiniteMana = true;
    w.getChosenCiv().era = 3;
    clearRectArena(w, 20, 20, 12, 8, 1, 1, 'grass');
    clearRectArena(w, 24, 21, 3, 3, 1, 3, 'mountain');
    carveWaterChannel(w, 20, 25, 3, 3);
    carveWaterChannel(w, 29, 25, 3, 3);

    // Tunnels are portal-to-portal bores from the corridor planner, approved the way the game's confirm dialog does.
    const roadPlan = w.planCorridor({ tool: 'civ_road', start: { x: 22, y: 22 }, end: { x: 28, y: 22 } });
    const railPlan = w.planCorridor({ tool: 'civ_rail', start: { x: 22, y: 23 }, end: { x: 28, y: 23 } });
    expect(roadPlan.tunnelBores).toHaveLength(1);
    expect(railPlan.tunnelBores).toHaveLength(1);
    expect(w.applyCorridorPlan(roadPlan, { approveTunnel: true, tool: 'civ_road' }).appliedCount).toBeGreaterThan(0);
    expect(w.applyCorridorPlan(railPlan, { approveTunnel: true, tool: 'civ_rail' }).appliedCount).toBeGreaterThan(0);
    expect(w.tiles[22][25].isTunnel).toBe(true);
    expect(w.tiles[23][25].isTunnel).toBe(true);
    expect(w.tiles[22][25].tunnelTube?.kind).toBe('road');
    expect(w.tiles[23][25].tunnelTube?.kind).toBe('rail');
    expect(w.tiles[22][23].tunnelTube?.isPortal).toBe(true);
    expect(w.tiles[22][27].tunnelTube?.isPortal).toBe(true);

    w.applyToolToTiles(
      'civ_canal',
      Array.from({ length: 6 }, (_, i) => ({ x: 23 + i, y: 26 }))
    );
    w.applyToolToTiles('civ_drawbridge', [{ x: 26, y: 26 }]);
    expect(isRoadPassable(w.tiles[26][26])).toBe(true);
    expect(isNavigableWater(w.tiles[26][26])).toBe(true);

    w.dayTime = 0.96;
    w.season = 'Winter';
    evaluateCitySystems(w);
    for (let i = 0; i < 10; i++) w.stepRealtime(0.25);

    const nightFactor = getNightModifiers(0.96).nightFactor;
    const mock = createMockCtx();
    drawUrbanLotApronAndPocketInfill(mock.ctx, w, w.tiles[26][24], 640, 360, TILE_W, TILE_H, 1, 0, nightFactor, 4);
    drawRoadCurvesAndSpecialInfra(
      mock.ctx,
      w,
      w.tiles[22][25],
      640,
      360,
      TILE_W,
      TILE_H,
      1,
      0,
      false,
      false,
      true,
      true,
      0.3,
      0.22,
      '#64748b',
      '#334155',
      nightFactor,
      4
    );
    renderCanalLot(makeArchCtx(mock.ctx, w, w.tiles[26][24], 'canal', { nightFactor }));
    renderDrawbridgeLot(makeArchCtx(mock.ctx, w, w.tiles[26][26], 'drawbridge', { nightFactor }));
    expect(mock.fillCalls).toBeGreaterThan(0);
    expect(mock.nonFiniteArgs).toEqual([]);
    expect(mock.saveDepth).toBe(0);
  });

  it('T4-08: Blockade Crisis & Seaport Recovery (seaport -> warship blockade -> sea_fort relief)', () => {
    const w = createIsolatedWorld('living_pantheon', 2026);
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 24;
    civ.residents = 24;
    civ.food = 500;
    clearRectArena(w, 0, 42, 16, 10, 1, 1, 'grass');
    carveWaterChannel(w, 0, 44, 6, 6);
    setStruct(w, 8, 43, 'town_hall', 1, 3);
    placeCompletedRoad(w, [{ x: 7, y: 43 }], 1);
    for (let dx = 0; dx < 3; dx++) setStruct(w, 9 + dx, 45, 'factory', 1, 3);
    w.selectDeityAspect('ocean_sovereign');
    w.applyToolToTiles('civ_cargo_seaport', [{ x: 6, y: 44 }]);

    let sys = evaluateCitySystems(w).get(1)!;
    expect(computeSeaportExportReport(w, civ, sys.goodsProduced, sys.goodsDemanded).goldPerTick).toBeGreaterThan(0);

    w.setDiplomacy(1, 3, 'war');
    const raider = w.spawnUnit({
      role: 'warship',
      civId: 3,
      x: 4.5,
      y: 45,
      tx: 4.5,
      ty: 45,
      state: 'combat',
      homeX: 4,
      homeY: 45,
      carryType: 'none',
      carryAmount: 0,
      hp: 200,
      maxHp: 200,
      attack: 20,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });
    w.stepWorldTick();
    sys = evaluateCitySystems(w).get(1)!;
    expect(w.tiles[44][6].blockaded).toBe(true);
    expect(computeSeaportExportReport(w, civ, sys.goodsProduced, sys.goodsDemanded).goldPerTick).toBe(0);

    // Build Sea Fort within r <= 8 while hostile raider warship remains active -> escort lifts blockade
    expect(w.applyToolToTiles('civ_sea_fort', [{ x: 5, y: 45 }]).appliedCount).toBe(1);
    w.stepWorldTick();
    sys = evaluateCitySystems(w).get(1)!;
    expect(w.units.some((u) => u.id === raider.id && u.hp > 0)).toBe(true);
    expect(w.tiles[44][6].blockaded).toBe(false);
    expect(computeSeaportExportReport(w, civ, sys.goodsProduced, sys.goodsDemanded).goldPerTick).toBeGreaterThan(0);
  });

  it('T4-09: Legacy Save Migration to IsoPantheon Expansion (84x84 v5 -> 128x128 -> v6 round-trip)', () => {
    const base = createIsolatedWorld('living_pantheon', 2026);
    const snap = base.toSnapshot();
    const tiles84 = snap.tiles.slice(0, 84).map((row, y) => row.slice(0, 84).map((t, x) => ({ ...t, x, y })));
    tiles84[25][25] = {
      ...tiles84[25][25],
      structure: 'town_hall',
      ownerCivId: 1,
      buildProgress: 100,
      waterPipe: true,
      subwayTunnel: true,
    };
    tiles84[25][26] = {
      ...tiles84[25][26],
      structure: 'apartment',
      ownerCivId: 1,
      buildProgress: 100,
      historic: true,
      multiTileOrigin: { x: 25, y: 26 },
      multiTileSize: { w: 2, h: 2 },
    };

    const v5: Record<string, unknown> = {
      ...snap,
      version: 5,
      tiles: tiles84,
      civs: snap.civs.map((c) => {
        const copy = { ...c } as Record<string, unknown>;
        copy.capital = { x: 25, y: 25 };
        copy.cities = [{ x: 25, y: 25 }];
        delete copy.deityAspect;
        delete copy.deityPerkTier;
        delete copy.neighborContracts;
        delete copy.crossCivLabor;
        return copy;
      }),
    };
    delete v5.borderConnections;
    delete v5.activeDilemma;
    delete v5.resolvedDilemmaIds;
    delete v5.deityAspect;
    delete v5.festivalTimer;
    delete v5.festivalCooldown;

    const loaded = WorldState.deserialize(JSON.stringify(v5));
    const offset = Math.floor((MAP_SIZE - 84) / 2);
    expect(loaded.tiles.length).toBe(MAP_SIZE);
    expect(loaded.tiles[25 + offset][25 + offset].structure).toBe('town_hall');
    expect(loaded.tiles[25 + offset][25 + offset].waterPipe).toBe(true);
    expect(loaded.tiles[25 + offset][25 + offset].subwayTunnel).toBe(true);
    expect(loaded.tiles[25 + offset][26 + offset].historic).toBe(true);
    expect(loaded.deityAspect).toBeNull();
    expect(loaded.neighborContracts).toEqual([]);
    expect(loaded.pendingDilemmas).toEqual([]);

    loaded.infiniteMana = true;
    loaded.getChosenCiv().era = 2;
    expect(loaded.selectDeityAspect('forge_titan')).toBe(true);
    clearRectArena(loaded, 55, 55, 6, 6, 1, 1, 'grass');
    carveWaterChannel(loaded, 55, 55, 3, 6);
    expect(loaded.applyToolToTiles('civ_cargo_seaport', [{ x: 58, y: 57 }]).appliedCount).toBe(1);
    loaded.stepWorldTick();

    const loadedV6 = WorldState.deserialize(loaded.serialize());
    expect(loadedV6.toSnapshot().version).toBeGreaterThanOrEqual(6);
    expect(loadedV6.deityAspect).toBe('forge_titan');
    expect(loadedV6.tiles[57][58].structure).toBe('cargo_seaport');
  });

  it('T4-10: Full-Stack Live Simulation Stress Run (36 ticks + 120 realtime steps, 0 NaNs)', async () => {
    const w = createIsolatedWorld('living_pantheon', 2026);
    w.infiniteMana = true;
    clearFullMap(w, null, 1, 'grass');
    w.units = [];
    for (const c of w.civs) {
      if (c.id === 3) {
        c.isAlive = false;
        continue;
      }
      c.era = 3;
      c.population = 40;
      c.residents = 40;
      c.food = 400;
    }
    w.setDiplomacy(1, 2, 'alliance');

    clearRectArena(w, 0, 40, 35, 16, 1, 1, 'grass');
    carveWaterChannel(w, 0, 46, 8, 4);
    carveWaterChannel(w, 20, 46, 6, 4);
    expect(
      w.applyToolToTiles(
        'civ_canal',
        Array.from({ length: 12 }, (_, i) => ({ x: 8 + i, y: 47 }))
      ).appliedCount
    ).toBe(12);
    expect(w.applyToolToTiles('civ_drawbridge', [{ x: 14, y: 47 }]).appliedCount).toBe(1);
    setStruct(w, 12, 42, 'town_hall', 1, 3);
    w.civs[0].capital = { x: 12, y: 42 };
    w.civs[0].cities = [{ x: 12, y: 42 }];
    setStruct(w, 13, 42, 'power_plant', 1, 3);
    setStruct(w, 14, 42, 'aqueduct', 1, 3);
    setStruct(w, 15, 42, 'farm', 1, 3);
    for (let dx = 0; dx < 3; dx++) setStruct(w, 10 + dx, 44, 'factory', 1, 3);
    placeCompletedRoad(
      w,
      Array.from({ length: 12 }, (_, x) => ({ x, y: 42 })),
      1,
      'highway',
      true
    );
    // Connect Civ 1 highway to Civ 2 along y=40 (clear of world_tree_sanctum at 28..31, 41..44)
    placeCompletedRoad(
      w,
      [
        { x: 11, y: 41 },
        ...Array.from({ length: 30 }, (_, i) => ({ x: 11 + i, y: 40 })),
        { x: 40, y: 41 },
      ],
      1,
      'highway',
      true
    );
    // Route rail along y=43 so (10, 44) factory and (10, 47) canal remain intact
    setStruct(w, 10, 43, 'train_station', 1, 3);
    for (let x = 0; x < 10; x++) setStruct(w, x, 43, 'rail_track', 1, 3);
    for (let x = 11; x < 20; x++) setStruct(w, x, 43, 'rail_track', 1, 3);
    setStruct(w, 20, 43, 'train_station', 1, 3);

    // Orthogonal shoreline/canal-bank ferry terminals
    expect(w.applyToolToTiles('civ_ferry_terminal', [{ x: 8, y: 46 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_ferry_terminal', [{ x: 26, y: 46 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_cargo_seaport', [{ x: 6, y: 44 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_world_tree_sanctum', [{ x: 28, y: 41 }]).appliedCount).toBe(1);

    // Civ 2: allied commuter city with surplus workforce + road & ferry connection
    setStruct(w, 40, 42, 'town_hall', 2, 3);
    w.civs[1].capital = { x: 40, y: 42 };
    w.civs[1].cities = [{ x: 40, y: 42 }];
    for (let x = 35; x < 40; x++) placeCompletedRoad(w, [{ x, y: 42 }], 2, 'street', true);
    setStruct(w, 39, 41, 'power_plant', 2, 3);
    setStruct(w, 38, 41, 'aqueduct', 2, 3);
    setStruct(w, 36, 41, 'apartment', 2, 3);
    setStruct(w, 37, 41, 'apartment', 2, 3);
    setStruct(w, 35, 41, 'farm', 2, 3);
    placeCompletedRoad(
      w,
      [
        ...Array.from({ length: 8 }, (_, i) => ({ x: 35, y: 43 + i })),
        ...Array.from({ length: 10 }, (_, i) => ({ x: 25 + i, y: 50 })),
      ],
      2
    );
    w.chosenCivId = 2;
    expect(w.applyToolToTiles('civ_ferry_terminal', [{ x: 25, y: 50 }]).appliedCount).toBe(1);
    w.chosenCivId = 1;

    w.selectDeityAspect('verdant_shepherd');
    w.triggerStreetFestival();

    const historyBefore = w.history.length;
    for (let i = 0; i < 36; i++) {
      w.stepWorldTick();
      if (w.pendingDilemmas.length > 0) {
        const d = w.pendingDilemmas[0];
        w.resolveCivicDilemma(d.id, d.choices[0].id);
      }
      if (i % 6 === 5) await new Promise<void>((r) => setTimeout(r, 0));
    }
    for (let i = 0; i < 120; i++) {
      w.stepRealtime(0.25);
      if (i % 40 === 39) await new Promise<void>((r) => setTimeout(r, 0));
    }

    expect(w.history.length).toBeGreaterThan(historyBefore);
    for (const c of w.civs) {
      for (const val of [
        c.food,
        c.wood,
        c.stone,
        c.gold,
        c.knowledge,
        c.population,
        c.housingCap,
        c.health,
        c.educationLevel ?? 0,
      ]) {
        expect(Number.isFinite(val) && val >= 0).toBe(true);
      }
    }
    for (const u of w.units) {
      expect(u.x >= 0 && u.x < MAP_SIZE && u.y >= 0 && u.y < MAP_SIZE).toBe(true);
    }

    const loaded = WorldState.deserialize(w.serialize());
    const sys = evaluateCitySystems(loaded);
    const sys1 = sys.get(1)!;
    const econ = computeEconomyBreakdown(loaded, loaded.getChosenCiv());
    expect(sys1).toBeDefined();
    expect(loaded.tiles[47][10].structure).toBe('canal');
    expect(isNavigableWater(loaded.tiles[47][14])).toBe(true);
    expect(isRoadPassable(loaded.tiles[47][14])).toBe(true);
    expect(sys1.ferryLinesCount ?? 0).toBeGreaterThan(0);
    expect(
      (sys1.crossCivLabor?.residentsWorkingAbroad ?? 0) + (sys1.crossCivLabor?.foreignWorkersIn ?? 0)
    ).toBeGreaterThan(0);
    expect(loaded.neighborContracts.some((c) => c.active)).toBe(true);
    expect(Number.isFinite(econ.goldPerTick)).toBe(true);
    expect(() => loaded.stepWorldTick()).not.toThrow();
  }, 45_000);
});
