import type { WorldState } from '../engine.ts';
import {
  ERA_DEFS,
  STRUCTURE_DEFS,
  THEME_PARK_STRUCTURES,
  eraWeight,
  getStructureDensityTier,
  getStructureZoneCategory,
  isMultiTilePrimary,
} from '../constants.ts';
import {
  compileMiniParkBlueprint,
  decodeMiniParkGrid,
  type CompiledParkBlueprint,
} from '../themeParkMinigame.ts';
import { normalizeCustomCoasterDesign } from '../../render3d/buildings/ridePaths.ts';
import { evaluateCitySystems } from '../citySystems.ts';
import { recalculateTerritories } from '../civAi.ts';
import { captureForEdit, type EditCapture } from '../editHistory.ts';
import type {
  Civilization,
  Coord,
  CustomCoasterDesign,
  ElevationLevel,
  EraId,
  ThemeParkMiniGameData,
} from '../../types.ts';
import { MAP_SIZE } from '../../types.ts';

export type PushEditHistoryFn = (label: string, cap: EditCapture) => void;

export function applyThemeParkMiniGameDesignInWorld(
  world: WorldState,
  civId: number,
  design: ThemeParkMiniGameData
): boolean {
  world.finishWorldTick(); // never record or edit a world whose macro tick is half done
  const civ = world.getCiv(civId);
  if (!civ) return false;
  civ.themeParkMiniGame = {
    ...design,
    ...(design.customCoaster ? { customCoaster: normalizeCustomCoasterDesign(design.customCoaster) } : {}),
  };
  evaluateCitySystems(world, { reuseBorders: true });
  world.recalculatePopAndCap();
  return true;
}

export function applyCustomCoasterDesignInWorld(
  world: WorldState,
  tx: number,
  ty: number,
  rawDesign: Partial<CustomCoasterDesign>,
  pushEditHistory: PushEditHistoryFn
): { ok: boolean; reason?: string; origin?: Coord; design?: CustomCoasterDesign } {
  world.finishWorldTick(); // never record or edit a world whose macro tick is half done
  if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) {
    return { ok: false, reason: 'Tile out of bounds.' };
  }
  const hit = world.tiles[ty][tx];
  if (hit.structure !== 'roller_coaster') {
    return { ok: false, reason: 'Select a Roller Coaster lot to customize its 3D track.' };
  }
  const ox = hit.multiTileOrigin?.x ?? tx;
  const oy = hit.multiTileOrigin?.y ?? ty;
  const primary = world.tiles[oy]?.[ox];
  if (!primary || primary.structure !== 'roller_coaster') {
    return { ok: false, reason: 'Could not locate primary Roller Coaster lot.' };
  }
  const sz = primary.multiTileSize ?? { w: 1, h: 1 };
  const design = normalizeCustomCoasterDesign(rawDesign);

  const beforeCap = captureForEdit(world, undefined);
  for (let dy = 0; dy < sz.h; dy++) {
    for (let dx = 0; dx < sz.w; dx++) {
      const cell = world.tiles[oy + dy]?.[ox + dx];
      if (!cell) continue;
      cell.customCoaster = dx === 0 && dy === 0 ? { ...design } : undefined;
      world.markTileDirty(ox + dx, oy + dy, true);
    }
  }
  const civ = world.getCiv(primary.ownerCivId);
  if (civ?.themeParkMiniGame) {
    civ.themeParkMiniGame = { ...civ.themeParkMiniGame, customCoaster: { ...design } };
  }
  world.renderDirtyVersion++;
  pushEditHistory(`Customize Coaster (${design.name})`, beforeCap);
  evaluateCitySystems(world, { reuseBorders: true });
  return { ok: true, origin: { x: ox, y: oy }, design };
}

/** The toolbar's age rule for coasters, which the Coaster Designer follows too. */
function coasterAgeRefusal(world: WorldState, civ: Civilization): string | null {
  const def = STRUCTURE_DEFS.roller_coaster;
  if (world.infiniteMana || civ.era >= def.minEra) return null;
  return `Reach ${ERA_DEFS[def.minEra].name} (or enable Inf. Mana) for ${def.label}.`;
}

/** What the Coaster Designer's Place button will charge the chosen city, and why it cannot be used yet. */
export function customCoasterQuoteInWorld(world: WorldState): {
  woodCost: number;
  stoneCost: number;
  goldCost: number;
  lockedReason: string | null;
  affordable: boolean;
} {
  const def = STRUCTURE_DEFS.roller_coaster;
  const civ = world.getChosenCiv();
  const woodCost = world.infiniteMana ? 0 : def.woodCost;
  const stoneCost = world.infiniteMana ? 0 : def.stoneCost;
  const goldCost = world.infiniteMana ? 0 : def.goldCost;
  return {
    woodCost,
    stoneCost,
    goldCost,
    lockedReason: coasterAgeRefusal(world, civ),
    affordable: civ.wood >= woodCost && civ.stone >= stoneCost && civ.gold >= goldCost,
  };
}

export function validateCustomCoasterPlacementInWorld(
  world: WorldState,
  civId: number,
  ox: number,
  oy: number
): {
  ok: boolean;
  reason?: string;
  padElev: number;
  woodCost: number;
  stoneCost: number;
  goldCost: number;
} {
  const def = STRUCTURE_DEFS.roller_coaster;
  const woodCost = def.woodCost;
  const stoneCost = def.stoneCost;
  const goldCost = def.goldCost;
  const civ = world.getCiv(civId);
  if (!civ) return { ok: false, reason: 'No active civilization.', padElev: 1, woodCost, stoneCost, goldCost };
  const dim = 4;
  if (ox < 1 || oy < 1 || ox + dim >= MAP_SIZE - 1 || oy + dim >= MAP_SIZE - 1) {
    return { ok: false, reason: 'Stay inside the playable map border.', padElev: 1, woodCost, stoneCost, goldCost };
  }
  const ageRefusal = coasterAgeRefusal(world, civ);
  if (ageRefusal) return { ok: false, reason: ageRefusal, padElev: 1, woodCost, stoneCost, goldCost };
  if (!world.infiniteMana && (civ.wood < woodCost || civ.stone < stoneCost || civ.gold < goldCost)) {
    return {
      ok: false,
      reason: `Need ${woodCost}🪵 ${stoneCost}🪨 ${goldCost}🪙 to construct.`,
      padElev: 1,
      woodCost,
      stoneCost,
      goldCost,
    };
  }
  let minE = 9, maxE = -1, sumE = 0;
  for (let dy = 0; dy < dim; dy++) {
    for (let dx = 0; dx < dim; dx++) {
      const cell = world.tiles[oy + dy][ox + dx];
      if (cell.elevation === 0 || cell.terrain === 'water' || cell.terrain === 'mountain' || cell.terrain === 'lava') {
        return {
          ok: false,
          reason: 'Coaster footprint needs clear dry land (no water or peaks).',
          padElev: 1,
          woodCost,
          stoneCost,
          goldCost,
        };
      }
      if (cell.structure !== 'none') {
        return {
          ok: false,
          reason: 'Clear existing structures inside the 4×4 footprint first.',
          padElev: 1,
          woodCost,
          stoneCost,
          goldCost,
        };
      }
      if (cell.elevation < minE) minE = cell.elevation;
      if (cell.elevation > maxE) maxE = cell.elevation;
      sumE += cell.elevation;
    }
  }
  if (maxE - minE > 1) {
    return { ok: false, reason: 'Terrain is too steep — pick flatter land.', padElev: 1, woodCost, stoneCost, goldCost };
  }
  const padElev = Math.max(1, Math.min(4, Math.round(sumE / (dim * dim))));
  return { ok: true, padElev, woodCost, stoneCost, goldCost };
}

export function buildCustomCoasterAtInWorld(
  world: WorldState,
  civId: number,
  rawDesign: Partial<CustomCoasterDesign>,
  ox: number,
  oy: number,
  rot: 0 | 1 | 2 | 3,
  pushEditHistory: PushEditHistoryFn
): { ok: boolean; reason?: string; origin?: Coord; design?: CustomCoasterDesign } {
  world.finishWorldTick(); // never record or edit a world whose macro tick is half done
  const check = validateCustomCoasterPlacementInWorld(world, civId, ox, oy);
  if (!check.ok) return { ok: false, reason: check.reason };
  const civ = world.getCiv(civId)!;
  const design = normalizeCustomCoasterDesign(rawDesign);
  const stDef = STRUCTURE_DEFS.roller_coaster;
  const dim = 4;
  const maxHp = Math.round(stDef.maxHp * (1 + (eraWeight(civ.era) - 1) * 0.35) * (1 + (dim * dim - 1) * 0.35));

  const beforeCap = captureForEdit(world, undefined);
  if (!world.infiniteMana) {
    civ.wood = Math.max(0, civ.wood - check.woodCost);
    civ.stone = Math.max(0, civ.stone - check.stoneCost);
    civ.gold = Math.max(0, civ.gold - check.goldCost);
  }

  const originCoord: Coord = { x: ox, y: oy };
  const sizeObj = { w: dim, h: dim };
  for (let dy = 0; dy < dim; dy++) {
    for (let dx = 0; dx < dim; dx++) {
      const tx = ox + dx;
      const ty = oy + dy;
      const cell = world.tiles[ty][tx];
      if (cell.terrain === 'forest') cell.terrain = 'grass';
      cell.elevation = check.padElev as ElevationLevel;
      cell.ownerCivId = civ.id;
      cell.structure = 'roller_coaster';
      cell.breached = false;
      cell.blockaded = false;
      cell.zone = getStructureZoneCategory('roller_coaster');
      cell.zoneDensity = getStructureDensityTier('roller_coaster');
      cell.structureEra = Math.max(civ.era, stDef.minEra) as EraId;
      cell.level = 1;
      cell.maxHp = maxHp;
      cell.hp = maxHp;
      cell.buildProgress = 100;
      cell.parkStyle = undefined;
      cell.casinoTheme = undefined;
      cell.customCoaster = dx === 0 && dy === 0 ? { ...design } : undefined;
      cell.resourceNode = 'none';
      cell.resourceAmount = 0;
      cell.buildingRot = rot;
      cell.multiTileOrigin = { ...originCoord };
      cell.multiTileSize = { ...sizeObj };
      world.markTileDirty(tx, ty, true);
    }
  }

  if (civ.themeParkMiniGame) {
    civ.themeParkMiniGame = { ...civ.themeParkMiniGame, customCoaster: { ...design } };
  }
  world.renderDirtyVersion++;
  pushEditHistory(`Custom Coaster (${design.name})`, beforeCap);
  evaluateCitySystems(world, { reuseBorders: true });
  world.recalculatePopAndCap();
  return { ok: true, origin: originCoord, design };
}

export function validateThemeParkBlueprintPlacementInWorld(
  world: WorldState,
  civId: number,
  design: ThemeParkMiniGameData,
  ox: number,
  oy: number,
  rot: 0 | 1 | 2 | 3 = 0,
  precompiledPlan?: CompiledParkBlueprint
): {
  ok: boolean;
  reason?: string;
  plan: CompiledParkBlueprint;
  padElev: number;
  ownedCount: number;
  flat: boolean;
} {
  const plan = precompiledPlan ?? compileMiniParkBlueprint(decodeMiniParkGrid(design.gridCode), rot);
  const civ = world.getCiv(civId);
  if (!civ || !civ.isAlive) {
    return { ok: false, reason: 'No active civilization found.', plan, padElev: 1, ownedCount: 0, flat: false };
  }
  if (plan.pieces.length === 0) {
    return {
      ok: false,
      reason: 'Design at least one attraction in Mini-Park Studio first.',
      plan,
      padElev: 1,
      ownedCount: 0,
      flat: false,
    };
  }
  if (!world.infiniteMana && civ.era < plan.minEra) {
    return {
      ok: false,
      reason: `Requires ${ERA_DEFS[plan.minEra].name} for rides in this blueprint (or enable Inf. Mana).`,
      plan,
      padElev: 1,
      ownedCount: 0,
      flat: false,
    };
  }
  if (!world.infiniteMana && (civ.wood < plan.woodCost || civ.stone < plan.stoneCost || civ.gold < plan.goldCost)) {
    return {
      ok: false,
      reason: `Need ${plan.woodCost}🪵 ${plan.stoneCost}🪨 ${plan.goldCost}🪙 to build this Theme Park.`,
      plan,
      padElev: 1,
      ownedCount: 0,
      flat: false,
    };
  }

  if (ox < 1 || oy < 1 || ox + plan.width > MAP_SIZE - 1 || oy + plan.height > MAP_SIZE - 1) {
    return { ok: false, reason: 'Theme Park footprint extends past map edge.', plan, padElev: 1, ownedCount: 0, flat: false };
  }

  let minElev = 99;
  let maxElev = -99;
  const elevCounts = new Map<number, number>();
  let ownedCount = 0;

  for (const p of plan.pieces) {
    for (let dy = 0; dy < p.h; dy++) {
      for (let dx = 0; dx < p.w; dx++) {
        const tx = ox + p.dx + dx;
        const ty = oy + p.dy + dy;
        const t = world.tiles[ty]?.[tx];
        if (!t) {
          return { ok: false, reason: 'Out of map bounds.', plan, padElev: 1, ownedCount: 0, flat: false };
        }
        if (
          t.elevation < 1 ||
          t.terrain === 'water' ||
          t.terrain === 'deep_water' ||
          t.terrain === 'mountain' ||
          t.terrain === 'lava'
        ) {
          return {
            ok: false,
            reason: 'Requires buildable dry land (avoid water & mountains).',
            plan,
            padElev: 1,
            ownedCount: 0,
            flat: false,
          };
        }
        if (t.ownerCivId !== null && t.ownerCivId !== civId) {
          return { ok: false, reason: 'Cannot build inside a rival realm.', plan, padElev: 1, ownedCount: 0, flat: false };
        }
        if (t.structure !== 'none' || t.elevatedDeck || t.subwayTunnel || t.historic) {
          return {
            ok: false,
            reason: 'Choose open land clear of existing buildings, roads & tunnels.',
            plan,
            padElev: 1,
            ownedCount: 0,
            flat: false,
          };
        }
        if (t.ownerCivId === civId) ownedCount++;
        if (t.elevation < minElev) minElev = t.elevation;
        if (t.elevation > maxElev) maxElev = t.elevation;
        elevCounts.set(t.elevation, (elevCounts.get(t.elevation) ?? 0) + 1);
      }
    }
  }

  if (maxElev - minElev > 1) {
    return { ok: false, reason: 'Terrain is too steep — choose flatter ground.', plan, padElev: minElev, ownedCount, flat: false };
  }

  // Ensure site is inside or right next to the player's realm (within 6 tiles of owned territory)
  let nearRealm = ownedCount > 0;
  if (!nearRealm) {
    const rx0 = Math.max(0, ox - 6);
    const ry0 = Math.max(0, oy - 6);
    const rx1 = Math.min(MAP_SIZE - 1, ox + plan.width + 5);
    const ry1 = Math.min(MAP_SIZE - 1, oy + plan.height + 5);
    outer: for (let y = ry0; y <= ry1; y++) {
      const row = world.tiles[y];
      for (let x = rx0; x <= rx1; x++) {
        if (row[x].ownerCivId === civId) {
          nearRealm = true;
          break outer;
        }
      }
    }
  }
  if (!nearRealm) {
    return {
      ok: false,
      reason: 'Place your Theme Park inside or near your realm borders.',
      plan,
      padElev: minElev,
      ownedCount,
      flat: maxElev === minElev,
    };
  }

  let padElev = minElev;
  let bestCount = -1;
  for (const [el, cnt] of elevCounts.entries()) {
    if (cnt > bestCount) {
      bestCount = cnt;
      padElev = el;
    }
  }

  return { ok: true, plan, padElev, ownedCount, flat: maxElev === minElev };
}

export function buildThemeParkBlueprintAtInWorld(
  world: WorldState,
  civId: number,
  design: ThemeParkMiniGameData,
  ox: number,
  oy: number,
  rot: 0 | 1 | 2 | 3,
  opts: { connectRoad?: boolean } | undefined,
  pushEditHistory: PushEditHistoryFn
): {
  ok: boolean;
  reason?: string;
  placedCount: number;
  roadConnectedTiles: number;
  center: Coord | null;
  focusTile: Coord | null;
  plan: CompiledParkBlueprint;
} {
  world.finishWorldTick(); // never record or edit a world whose macro tick is half done
  const check = validateThemeParkBlueprintPlacementInWorld(world, civId, design, ox, oy, rot);
  if (!check.ok) {
    return {
      ok: false,
      reason: check.reason,
      placedCount: 0,
      roadConnectedTiles: 0,
      center: null,
      focusTile: null,
      plan: check.plan,
    };
  }

  const civ = world.getCiv(civId)!;
  const plan = check.plan;
  const beforeCap = captureForEdit(world, undefined);

  if (!world.infiniteMana) {
    civ.wood = Math.max(0, civ.wood - plan.woodCost);
    civ.stone = Math.max(0, civ.stone - plan.stoneCost);
    civ.gold = Math.max(0, civ.gold - plan.goldCost);
  }

  civ.themeParkMiniGame = { ...design };

  let focusTile: Coord | null = null;
  for (const piece of plan.pieces) {
    const st = piece.structure;
    const stDef = STRUCTURE_DEFS[st];
    const px = ox + piece.dx;
    const py = oy + piece.dy;
    const isMulti = piece.w > 1 || piece.h > 1;
    const originCoord: Coord = { x: px, y: py };
    const sizeObj = { w: piece.w, h: piece.h };
    const maxHp = Math.round(
      stDef.maxHp * (1 + (eraWeight(civ.era) - 1) * 0.35) * (1 + (piece.w * piece.h - 1) * 0.35)
    );

    if (!focusTile && (st === 'roller_coaster' || st === 'theme_park_gate' || st === 'ferris_wheel')) {
      focusTile = { x: px, y: py };
    } else if (st === 'roller_coaster') {
      focusTile = { x: px, y: py };
    }

    for (let dy = 0; dy < piece.h; dy++) {
      for (let dx = 0; dx < piece.w; dx++) {
        const tx = px + dx;
        const ty = py + dy;
        const cell = world.tiles[ty][tx];
        if (cell.terrain === 'forest') cell.terrain = 'grass';
        cell.elevation = Math.max(1, Math.min(4, check.padElev)) as ElevationLevel;
        cell.ownerCivId = civ.id;
        cell.structure = st;
        cell.breached = false;
        cell.blockaded = false;
        cell.zone = getStructureZoneCategory(st);
        cell.zoneDensity = getStructureDensityTier(st);
        cell.structureEra = Math.max(civ.era, stDef.minEra) as EraId;
        cell.level = 1;
        cell.maxHp = maxHp;
        cell.hp = maxHp;
        cell.buildProgress = 100;
        cell.parkStyle = st === 'park' ? piece.parkStyle : undefined;
        cell.casinoTheme = undefined;
        cell.customCoaster =
          st === 'roller_coaster' && dx === 0 && dy === 0
            ? design.customCoaster
              ? normalizeCustomCoasterDesign(design.customCoaster)
              : design.coasterClosed && design.gridCode
                ? normalizeCustomCoasterDesign({
                    name: 'Mini-Park Signature Coaster',
                    archetype: 'steel_looper',
                    preset: 'mini_park_custom',
                    gridCode: design.gridCode,
                  })
                : undefined
            : undefined;
        cell.resourceNode = 'none';
        cell.resourceAmount = 0;
        cell.buildingRot = piece.rot;
        cell.multiTileOrigin = isMulti ? { ...originCoord } : null;
        cell.multiTileSize = isMulti ? { ...sizeObj } : null;
        world.markTileDirty(tx, ty, true);
      }
    }
  }

  // Optional bounded BFS street spur connecting Gate entrance apron to the nearest city road (<= 6 tiles)
  let roadConnectedTiles = 0;
  if (opts?.connectRoad !== false) {
    const startX = ox + plan.entranceLocal.dx;
    const startY = oy + plan.entranceLocal.dy;
    const maxSteps = 6;
    const visited = new Map<number, number>();
    const parent = new Map<number, number>();
    const q: Array<{ x: number; y: number; d: number }> = [{ x: startX, y: startY, d: 0 }];
    visited.set(startY * MAP_SIZE + startX, 0);
    let hitKey = -1;
    let head = 0;
    const dirs: ReadonlyArray<readonly [number, number]> = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ];
    while (head < q.length && hitKey < 0) {
      const cur = q[head++];
      if (cur.d >= maxSteps) continue;
      const curKey = cur.y * MAP_SIZE + cur.x;
      for (const [dx, dy] of dirs) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        if (nx < 1 || ny < 1 || nx >= MAP_SIZE - 1 || ny >= MAP_SIZE - 1) continue;
        const nKey = ny * MAP_SIZE + nx;
        if (visited.has(nKey)) continue;
        const nt = world.tiles[ny][nx];
        const isExistingRoad =
          (nt.structure === 'road' || nt.structure === 'bridge' || nt.structure === 'pedestrian_street') &&
          (nt.x < ox || nt.x >= ox + plan.width || nt.y < oy || nt.y >= oy + plan.height);
        if (isExistingRoad) {
          parent.set(nKey, curKey);
          hitKey = nKey;
          break;
        }
        if (
          nt.structure === 'none' &&
          nt.elevation >= 1 &&
          Math.abs(nt.elevation - check.padElev) <= 1 &&
          nt.terrain !== 'water' &&
          nt.terrain !== 'deep_water' &&
          nt.terrain !== 'mountain' &&
          nt.terrain !== 'lava' &&
          (nt.ownerCivId === null || nt.ownerCivId === civId) &&
          !nt.elevatedDeck &&
          !nt.historic
        ) {
          visited.set(nKey, cur.d + 1);
          parent.set(nKey, curKey);
          q.push({ x: nx, y: ny, d: cur.d + 1 });
        }
      }
    }
    if (hitKey >= 0) {
      const roadDef = STRUCTURE_DEFS.road;
      let cur = parent.get(hitKey) ?? -1;
      const startKey = startY * MAP_SIZE + startX;
      while (cur >= 0 && cur !== startKey) {
        const rx = cur % MAP_SIZE;
        const ry = (cur / MAP_SIZE) | 0;
        const cell = world.tiles[ry][rx];
        if (cell && cell.structure === 'none') {
          if (cell.terrain === 'forest') cell.terrain = 'grass';
          cell.ownerCivId = civ.id;
          cell.structure = 'road';
          cell.roadStyle = 'street';
          cell.level = 1;
          cell.maxHp = roadDef.maxHp;
          cell.hp = roadDef.maxHp;
          cell.buildProgress = 100;
          cell.zone = 'none';
          cell.resourceNode = 'none';
          cell.resourceAmount = 0;
          world.markTileDirty(rx, ry, true);
          roadConnectedTiles++;
        }
        cur = parent.get(cur) ?? -1;
      }
    }
  }

  recalculateTerritories(world);
  evaluateCitySystems(world);
  world.recalculatePopAndCap();

  const center: Coord = {
    x: Math.floor(ox + plan.width * 0.5),
    y: Math.floor(oy + plan.height * 0.5),
  };
  world.spawnEffect({
    type: 'fireworks',
    x: ox + plan.width * 0.5,
    y: oy + plan.height * 0.5,
    timer: 2.8,
    maxTimer: 2.8,
    color: '#fde047',
  });
  pushEditHistory('Mini-Park Blueprint', beforeCap);

  return {
    ok: true,
    placedCount: plan.pieces.length,
    roadConnectedTiles,
    center,
    focusTile: focusTile ?? center,
    plan,
  };
}

export function autoBuildThemeParkBlueprintInWorld(
  world: WorldState,
  civId: number,
  design: ThemeParkMiniGameData,
  pushEditHistory: PushEditHistoryFn
): {
  ok: boolean;
  reason?: string;
  placedCount: number;
  roadConnectedTiles: number;
  center: Coord | null;
  focusTile: Coord | null;
  plan: CompiledParkBlueprint;
} {
  const grid = decodeMiniParkGrid(design.gridCode);
  const plans: CompiledParkBlueprint[] = [
    compileMiniParkBlueprint(grid, 0),
    compileMiniParkBlueprint(grid, 1),
    compileMiniParkBlueprint(grid, 2),
    compileMiniParkBlueprint(grid, 3),
  ];
  const civ = world.getCiv(civId);
  if (!civ || !civ.isAlive) {
    return {
      ok: false,
      reason: 'No active civilization found.',
      placedCount: 0,
      roadConnectedTiles: 0,
      center: null,
      focusTile: null,
      plan: plans[0],
    };
  }
  if (!world.infiniteMana && civ.era < plans[0].minEra) {
    return {
      ok: false,
      reason: `Requires ${ERA_DEFS[plans[0].minEra].name} for rides in this blueprint (or enable Inf. Mana).`,
      placedCount: 0,
      roadConnectedTiles: 0,
      center: null,
      focusTile: null,
      plan: plans[0],
    };
  }
  if (
    !world.infiniteMana &&
    (civ.wood < plans[0].woodCost || civ.stone < plans[0].stoneCost || civ.gold < plans[0].goldCost)
  ) {
    return {
      ok: false,
      reason: `Need ${plans[0].woodCost}🪵 ${plans[0].stoneCost}🪨 ${plans[0].goldCost}🪙 to auto-build this Theme Park.`,
      placedCount: 0,
      roadConnectedTiles: 0,
      center: null,
      focusTile: null,
      plan: plans[0],
    };
  }

  // Gather realm bounding box, existing road points & existing Theme Park anchors
  let minX = MAP_SIZE - 1;
  let minY = MAP_SIZE - 1;
  let maxX = 0;
  let maxY = 0;
  const roadPts: Array<{ x: number; y: number }> = [];
  const parkPts: Array<{ x: number; y: number }> = [];

  for (let y = 1; y < MAP_SIZE - 1; y++) {
    const row = world.tiles[y];
    for (let x = 1; x < MAP_SIZE - 1; x++) {
      const t = row[x];
      if (t.ownerCivId !== civId) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (t.structure === 'road' || t.structure === 'pedestrian_street') {
        if ((x + y) % 2 === 0) roadPts.push({ x, y });
      } else if (THEME_PARK_STRUCTURES.has(t.structure) && isMultiTilePrimary(t)) {
        parkPts.push({ x, y });
      }
    }
  }

  if (maxX < minX) {
    return {
      ok: false,
      reason: 'No owned territory found for Auto-Build.',
      placedCount: 0,
      roadConnectedTiles: 0,
      center: null,
      focusTile: null,
      plan: plans[0],
    };
  }

  const sx0 = Math.max(2, minX - 6);
  const sy0 = Math.max(2, minY - 6);
  const sx1 = Math.min(MAP_SIZE - 3, maxX + 6);
  const sy1 = Math.min(MAP_SIZE - 3, maxY + 6);
  const capX = civ.capital?.x ?? Math.floor((minX + maxX) * 0.5);
  const capY = civ.capital?.y ?? Math.floor((minY + maxY) * 0.5);

  let best: { ox: number; oy: number; rot: 0 | 1 | 2 | 3; score: number } | null = null;

  const evalCandidate = (ox: number, oy: number, rot: 0 | 1 | 2 | 3): void => {
    const plan = plans[rot];
    const v = validateThemeParkBlueprintPlacementInWorld(world, civId, design, ox, oy, rot, plan);
    if (!v.ok) return;

    const ex = ox + plan.entranceLocal.dx;
    const ey = oy + plan.entranceLocal.dy;
    let nearestRoad = 999;
    for (let i = 0; i < roadPts.length; i++) {
      const d = Math.abs(roadPts[i].x - ex) + Math.abs(roadPts[i].y - ey);
      if (d < nearestRoad) nearestRoad = d;
    }

    let nearestPark = 999;
    const cx = ox + plan.width * 0.5;
    const cy = oy + plan.height * 0.5;
    for (let i = 0; i < parkPts.length; i++) {
      const d = Math.hypot(parkPts[i].x - cx, parkPts[i].y - cy);
      if (d < nearestPark) nearestPark = d;
    }

    const capDist = Math.hypot(cx - capX, cy - capY);
    let score = v.ownedCount * 1.4 + (v.flat ? 28 : 0);
    if (nearestRoad <= 6) score += 130 - nearestRoad * 14;
    else if (nearestRoad <= 12) score += 50 - nearestRoad * 3;
    if (nearestPark <= 18) score += 45 - nearestPark * 1.5;
    score -= Math.abs(capDist - 18) * 0.8;

    if (!best || score > best.score) {
      best = { ox, oy, rot, score };
    }
  };

  // Fast coarse scan (stride 2) across realm + frontier
  for (let oy = sy0; oy <= sy1; oy += 2) {
    for (let ox = sx0; ox <= sx1; ox += 2) {
      for (let r = 0; r < 4; r++) {
        evalCandidate(ox, oy, r as 0 | 1 | 2 | 3);
      }
    }
  }

  // Refine around best coarse candidate (stride 1), or full stride-1 fallback if none found
  if (best) {
    const b = best as { ox: number; oy: number; rot: 0 | 1 | 2 | 3; score: number };
    for (let oy = Math.max(1, b.oy - 2); oy <= Math.min(MAP_SIZE - 2, b.oy + 2); oy++) {
      for (let ox = Math.max(1, b.ox - 2); ox <= Math.min(MAP_SIZE - 2, b.ox + 2); ox++) {
        for (let r = 0; r < 4; r++) {
          evalCandidate(ox, oy, r as 0 | 1 | 2 | 3);
        }
      }
    }
  } else {
    for (let oy = sy0; oy <= sy1; oy++) {
      for (let ox = sx0; ox <= sx1; ox++) {
        for (let r = 0; r < 4; r++) {
          evalCandidate(ox, oy, r as 0 | 1 | 2 | 3);
        }
      }
    }
  }

  if (!best) {
    return {
      ok: false,
      reason: `No open ${plans[0].width}×${plans[0].height} flat plot found automatically — use 🏗️ Place on Map to pick a spot manually.`,
      placedCount: 0,
      roadConnectedTiles: 0,
      center: null,
      focusTile: null,
      plan: plans[0],
    };
  }

  const pick = best as { ox: number; oy: number; rot: 0 | 1 | 2 | 3; score: number };
  return buildThemeParkBlueprintAtInWorld(
    world,
    civId,
    design,
    pick.ox,
    pick.oy,
    pick.rot,
    { connectRoad: true },
    pushEditHistory
  );
}
