import { recalculateTerritories } from './civAi.ts';
import { isCuratableLandmark, recomputeCurationState, unslotArtifactsAtAnchor } from './tourism.ts';
import {
  STRUCTURE_DEFS,
  WAR_RELIC_DEFS,
  WAR_RELIC_ORDER,
  getMultiTileSize,
  isCombatUnitRole,
  isMegaWonder,
  isMultiTile,
  isMultiTilePrimary,
  eraWeight,
} from './constants.ts';
import { isNavigableWater, isRoadPassable } from './maritime.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { defensiveApproachCost } from './war/aiTerrainTactics.ts';
import type { StructureCensus } from './structureCensus.ts';
import {
  WARFARE_PACING_DEFS,
  evaluateWorldTension,
  stepScoutAndTensionTick,
} from './worldTension.ts';
import {
  Coord,
  EraId,
  InvasionEvent,
  InvasionKind,
  MAP_SIZE,
  StructureType,
  Tile,
  UnitAgent,
  UnitRole,
  WarRelicId,
  WorldContext,
} from '../types.ts';

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

const hazardKilledUnits = new WeakSet<UnitAgent>();

export function markUnitHazardKilled(u: UnitAgent): void {
  hazardKilledUnits.add(u);
}

export function wasUnitHazardKilled(u: UnitAgent): boolean {
  return hazardKilledUnits.has(u);
}

export function isMythicBossRole(role: UnitRole): boolean {
  return role === 'dragon' || role === 'behemoth' || role === 'kraken';
}

export function isHostileUnit(
  ctx: WorldContext,
  viewerCivId: number | null,
  other: UnitAgent
): boolean {
  if (other.hp <= 0) return false;
  if (isMythicBossRole(other.role) || Boolean(other.isRaider)) {
    return viewerCivId !== null && Boolean(ctx.getCiv(viewerCivId));
  }
  if (viewerCivId === null || other.civId === null || viewerCivId === other.civId) {
    return false;
  }
  const a = ctx.getCiv(viewerCivId);
  const b = ctx.getCiv(other.civId);
  if (!a || !b) return false;
  return a.relations[other.civId] === 'war' || b.relations[viewerCivId] === 'war';
}

export function isRampartStructure(st: StructureType): boolean {
  return (
    st === 'wall' ||
    st === 'gate' ||
    st === 'watchtower' ||
    st === 'citadel' ||
    st === 'sea_fort'
  );
}

export function isRampartCapableRole(role: UnitRole): boolean {
  return role === 'archer' || role === 'mage' || role === 'ranger';
}

// ============================================================================
// PHASE 1: Direct Box-Select & Right-Click Tactical Squad Orders
// ============================================================================

export function findCombatUnitsInTileRect(
  ctx: WorldContext,
  civId: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): number[] {
  const x0 = Math.min(minX, maxX) - 0.65;
  const x1 = Math.max(minX, maxX) + 1.65;
  const y0 = Math.min(minY, maxY) - 0.65;
  const y1 = Math.max(minY, maxY) + 1.65;
  const ids: number[] = [];
  for (const u of ctx.units) {
    if (u.hp <= 0 || u.civId !== civId || !isCombatUnitRole(u.role)) continue;
    if (u.x >= x0 && u.x <= x1 && u.y >= y0 && u.y <= y1) {
      ids.push(u.id);
    }
  }
  return ids;
}

export function findCombatUnitNearPoint(
  ctx: WorldContext,
  civId: number,
  fx: number,
  fy: number,
  maxDist = 1.8
): number | null {
  let bestId: number | null = null;
  let bestD = maxDist;
  for (const u of ctx.units) {
    if (u.hp <= 0 || u.civId !== civId || !isCombatUnitRole(u.role)) continue;
    const d = Math.hypot(u.x - fx, u.y - fy);
    if (d < bestD) {
      bestD = d;
      bestId = u.id;
    }
  }
  return bestId;
}

export interface TacticalOrderSummary {
  orderedCount: number;
  orderKind: 'move' | 'attack_unit' | 'attack_tile' | 'hold' | 'garrison' | 'clear';
  label: string;
}

export function clearSquadTacticalOrder(ctx: WorldContext, unitIds: readonly number[]): number {
  const idSet = new Set(unitIds);
  let cleared = 0;
  for (const u of ctx.units) {
    if (!idSet.has(u.id) || u.hp <= 0) continue;
    u.orderType = undefined;
    u.orderX = undefined;
    u.orderY = undefined;
    u.orderTargetId = undefined;
    cleared++;
  }
  return cleared;
}

export function issueSquadTacticalOrder(
  ctx: WorldContext,
  civId: number,
  unitIds: readonly number[],
  target: Coord,
  mode: 'auto' | 'move' | 'hold' = 'auto'
): TacticalOrderSummary {
  if (!inBounds(target.x, target.y) || unitIds.length === 0) {
    return { orderedCount: 0, orderKind: 'move', label: 'No squad selected' };
  }
  const idSet = new Set(unitIds);
  const squad = ctx.units.filter(
    (u) => idSet.has(u.id) && u.hp > 0 && u.civId === civId && isCombatUnitRole(u.role)
  );
  if (squad.length === 0) {
    return { orderedCount: 0, orderKind: 'move', label: 'No active combat units selected' };
  }

  const cx = target.x + 0.5;
  const cy = target.y + 0.5;
  const tile = ctx.tiles[target.y][target.x];

  if (mode === 'hold') {
    squad.forEach((u) => {
      u.orderType = 'hold';
      u.orderX = u.x;
      u.orderY = u.y;
      u.orderTargetId = undefined;
      u.tx = u.x;
      u.ty = u.y;
    });
    ctx.spawnEffect({
      type: 'banner_pulse',
      x: squad[0].x,
      y: squad[0].y,
      timer: 0.75,
      maxTimer: 0.75,
      color: '#38bdf8',
      label: 'HOLD LINE!',
    });
    return {
      orderedCount: squad.length,
      orderKind: 'hold',
      label: `${squad.length} unit(s) holding position`,
    };
  }

  // 1) Check for hostile unit near target tile -> Focus Fire
  let hostileUnit: UnitAgent | null = null;
  let bestFoeDist = 2.2;
  if (mode === 'auto') {
    for (const other of ctx.units) {
      if (!isHostileUnit(ctx, civId, other)) continue;
      const d = Math.hypot(other.x - cx, other.y - cy);
      if (d < bestFoeDist) {
        bestFoeDist = d;
        hostileUnit = other;
      }
    }
  }

  if (hostileUnit) {
    for (const u of squad) {
      u.orderType = 'attack_unit';
      u.orderTargetId = hostileUnit.id;
      u.orderX = hostileUnit.x;
      u.orderY = hostileUnit.y;
      u.tx = hostileUnit.x;
      u.ty = hostileUnit.y;
      u.state = 'combat';
    }
    ctx.spawnEffect({
      type: 'banner_pulse',
      x: hostileUnit.x,
      y: hostileUnit.y,
      timer: 0.85,
      maxTimer: 0.85,
      color: '#ef4444',
      label: 'FOCUS FIRE!',
    });
    return {
      orderedCount: squad.length,
      orderKind: 'attack_unit',
      label: `${squad.length} unit(s) focusing ${hostileUnit.role}`,
    };
  }

  // 2) Check for hostile structure on target tile -> Siege / Assault Tile
  const isHostileTile =
    mode === 'auto' &&
    tile.structure !== 'none' &&
    tile.structure !== 'ruins' &&
    tile.ownerCivId !== null &&
    tile.ownerCivId !== civId &&
    (() => {
      const a = ctx.getCiv(civId);
      const b = ctx.getCiv(tile.ownerCivId);
      return Boolean(
        a && b && a.isAlive && b.isAlive && (a.relations[b.id] === 'war' || b.relations[a.id] === 'war')
      );
    })();

  if (isHostileTile) {
    for (const u of squad) {
      u.orderType = 'attack_tile';
      u.orderX = cx;
      u.orderY = cy;
      u.orderTargetId = undefined;
      u.tx = cx;
      u.ty = cy;
      u.state = 'combat';
    }
    ctx.spawnEffect({
      type: 'banner_pulse',
      x: cx,
      y: cy,
      timer: 0.85,
      maxTimer: 0.85,
      color: '#f97316',
      label: 'BESIEGE!',
    });
    return {
      orderedCount: squad.length,
      orderKind: 'attack_tile',
      label: `${squad.length} unit(s) besieging ${STRUCTURE_DEFS[tile.structure].label}`,
    };
  }

  // 3) Check for friendly fortification garrisoning (Archers / Mages / Rangers manning connected Walls/Gates)
  const isFriendlyRampart =
    tile.ownerCivId === civId && tile.buildProgress >= 100 && isRampartStructure(tile.structure);

  if (isFriendlyRampart) {
    const rampartSlots = collectConnectedRampartTiles(ctx, civId, target.x, target.y, squad.length);
    squad.forEach((u, idx) => {
      const slot =
        isRampartCapableRole(u.role) && rampartSlots[idx]
          ? rampartSlots[idx]
          : target;
      u.orderType = 'move';
      u.orderX = slot.x + 0.5;
      u.orderY = slot.y + 0.5;
      u.orderTargetId = undefined;
      u.tx = u.orderX;
      u.ty = u.orderY;
      u.state = 'move';
    });
    ctx.spawnEffect({
      type: 'banner_pulse',
      x: cx,
      y: cy,
      timer: 0.8,
      maxTimer: 0.8,
      color: '#fde047',
      label: 'GARRISON!',
    });
    return {
      orderedCount: squad.length,
      orderKind: 'garrison',
      label: `${squad.length} unit(s) manning ${STRUCTURE_DEFS[tile.structure].label}`,
    };
  }

  // 4) Standard Formation March to Tile
  const count = squad.length;
  squad.forEach((u, idx) => {
    let destX = cx;
    let destY = cy;
    if (count > 1) {
      const ring = Math.floor(idx / 6) + 1;
      const ang = ((idx % 6) / Math.min(6, count)) * Math.PI * 2;
      const spread = Math.min(1.6, 0.52 * ring);
      const candX = Math.max(1, Math.min(MAP_SIZE - 2, cx + Math.cos(ang) * spread));
      const candY = Math.max(1, Math.min(MAP_SIZE - 2, cy + Math.sin(ang) * spread));
      const ct = ctx.tiles[Math.floor(candY)]?.[Math.floor(candX)];
      if (
        ct &&
        ((u.role === 'warship' && isNavigableWater(ct)) ||
          (u.role !== 'warship' &&
            ((ct.elevation >= 1 &&
              ct.elevation <= 2 &&
              ct.terrain !== 'lava' &&
              ct.structure !== 'canal') ||
              (isRoadPassable(ct) && !(ct.structure === 'drawbridge' && ct.drawbridgeOpen)) ||
              ct.isTunnel ||
              Boolean(ct.tunnelTube) ||
              u.role === 'airship' ||
              u.role === 'avatar')))
      ) {
        destX = candX;
        destY = candY;
      }
    }
    u.orderType = 'move';
    u.orderX = destX;
    u.orderY = destY;
    u.orderTargetId = undefined;
    u.tx = destX;
    u.ty = destY;
    u.state = 'move';
  });

  const civ = ctx.getCiv(civId);
  ctx.spawnEffect({
    type: 'banner_pulse',
    x: cx,
    y: cy,
    timer: 0.75,
    maxTimer: 0.75,
    color: civ?.color ?? '#34d399',
    label: 'MARCH!',
  });
  return {
    orderedCount: squad.length,
    orderKind: 'move',
    label: `${squad.length} unit(s) marching to (${target.x}, ${target.y})`,
  };
}

function collectConnectedRampartTiles(
  ctx: WorldContext,
  civId: number,
  startX: number,
  startY: number,
  limit: number
): Coord[] {
  const out: Coord[] = [];
  const seen = new Set<string>();
  const q: Coord[] = [{ x: startX, y: startY }];
  seen.add(`${startX},${startY}`);
  while (q.length > 0 && out.length < Math.max(1, limit)) {
    const cur = q.shift()!;
    const t = ctx.tiles[cur.y]?.[cur.x];
    if (!t || t.ownerCivId !== civId || t.buildProgress < 100 || !isRampartStructure(t.structure)) {
      continue;
    }
    out.push(cur);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      const key = `${nx},${ny}`;
      if (!inBounds(nx, ny) || seen.has(key)) continue;
      seen.add(key);
      const nt = ctx.tiles[ny][nx];
      if (nt.ownerCivId === civId && nt.buildProgress >= 100 && isRampartStructure(nt.structure)) {
        q.push({ x: nx, y: ny });
      }
    }
  }
  return out;
}

// ============================================================================
// PHASE 2: City Capture & Vassalage
// ============================================================================

export function subjugateVassal(
  ctx: WorldContext,
  suzerainId: number,
  vassalId: number,
  /** Seconds until the shot that forced it lands: the VASSAL! label and the chronicle line wait that long. 0 when none. */
  landIn = 0
): { ok: boolean; message: string } {
  const suzerain = ctx.getCiv(suzerainId);
  const vassal = ctx.getCiv(vassalId);
  if (!suzerain || !vassal || !suzerain.isAlive || !vassal.isAlive || suzerainId === vassalId) {
    return { ok: false, message: 'Invalid realm for vassalage.' };
  }
  if (suzerain.vassalOf === vassalId) {
    suzerain.vassalOf = null;
  }
  vassal.vassalOf = suzerainId;
  suzerain.relations[vassalId] = 'alliance';
  vassal.relations[suzerainId] = 'alliance';
  if (suzerain.aiRivalry) delete suzerain.aiRivalry.wars[vassalId];
  if (vassal.aiRivalry) delete vassal.aiRivalry.wars[suzerainId];

  const reconciledCivIds = new Set<number>([suzerainId, vassalId]);
  // Sync vassal into suzerain's active external wars and end third-party wars with suzerain's non-war peers
  for (const other of ctx.civs) {
    if (other.id === suzerainId || other.id === vassalId || !other.isAlive) continue;
    if (suzerain.relations[other.id] === 'war') {
      // With AI wars on the player switched off, an AI vassal does not join a war against the player.
      if (other.id === ctx.chosenCivId && vassalId !== ctx.chosenCivId && !isCrisisEnabled(ctx, 'aiWars')) continue;
      vassal.relations[other.id] = 'war';
      other.relations[vassalId] = 'war';
    } else if (vassal.relations[other.id] === 'war' || other.relations[vassalId] === 'war') {
      const nextRel = other.vassalOf === suzerainId ? 'alliance' : 'neutral';
      vassal.relations[other.id] = nextRel;
      other.relations[vassalId] = nextRel;
      reconciledCivIds.add(other.id);
      if (vassal.aiRivalry) {
        delete vassal.aiRivalry.wars[other.id];
        vassal.aiRivalry.truceUntil[other.id] = Math.max(vassal.aiRivalry.truceUntil[other.id] ?? 0, ctx.totalTicks + 60);
        vassal.aiRivalry.tension[other.id] = Math.min(vassal.aiRivalry.tension[other.id] ?? 0, 20);
      }
      if (other.aiRivalry) {
        delete other.aiRivalry.wars[vassalId];
        other.aiRivalry.truceUntil[vassalId] = Math.max(other.aiRivalry.truceUntil[vassalId] ?? 0, ctx.totalTicks + 60);
        other.aiRivalry.tension[vassalId] = Math.min(other.aiRivalry.tension[vassalId] ?? 0, 20);
      }
    }
  }

  for (const u of ctx.units) {
    if (u.civId !== null && reconciledCivIds.has(u.civId)) {
      if (u.orderType === 'attack_tile' || u.orderType === 'attack_unit') {
        u.orderType = undefined;
        u.orderTargetId = undefined;
      }
    }
  }

  if (suzerainId === ctx.chosenCivId) {
    faithWhenShotLands(ctx, landIn, 20);
  }
  if (vassal.capital) {
    ctx.spawnEffect({
      type: 'banner_pulse',
      x: vassal.capital.x + 0.5,
      y: vassal.capital.y + 0.5,
      timer: 1.2 + landIn,
      maxTimer: 1.2,
      color: suzerain.color,
      label: 'VASSAL!',
    });
  }
  const msg = `${vassal.name} knelt as a Tribute-Paying Vassal of ${suzerain.name}!`;
  chronicleWhenShotLands(ctx, landIn, msg, 'good', vassal.capital ?? undefined);
  return { ok: true, message: msg };
}

export function annexVassal(
  ctx: WorldContext,
  suzerainId: number,
  vassalId: number
): { ok: boolean; message: string } {
  const suzerain = ctx.getCiv(suzerainId);
  const vassal = ctx.getCiv(vassalId);
  if (!suzerain || !vassal || vassal.vassalOf !== suzerainId) {
    return { ok: false, message: 'Target realm is not your vassal.' };
  }

  const disembarkFallback = vassal.capital ?? vassal.cities[0] ?? suzerain.capital ?? suzerain.cities[0] ?? null;
  if (vassal.aiRivalry) {
    delete vassal.aiRivalry.naval;
    vassal.aiRivalry.wars = {};
  }

  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = ctx.tiles[y][x];
      if (t.ownerCivId === vassalId) {
        t.ownerCivId = suzerainId;
        t.hasEncampment = undefined; // tents do not stay on land that changes hands
        if (
          isCuratableLandmark(t.structure) &&
          (!isMultiTile(t) || isMultiTilePrimary(t))
        ) {
          unslotArtifactsAtAnchor(ctx, vassalId, t.x, t.y);
        }
        if (
          t.structure === 'town_hall' &&
          t.buildProgress >= 100 &&
          !suzerain.cities.some((c) => c.x === x && c.y === y)
        ) {
          suzerain.cities.push({ x, y });
        }
        ctx.markTileDirty?.(x, y);
      }
    }
  }
  for (const u of ctx.units) {
    if (u.civId === vassalId) {
      u.civId = suzerainId;
      u.orderType = undefined;
      u.orderX = undefined;
      u.orderY = undefined;
      u.orderTargetId = undefined;
      if (u.embarkedOn !== undefined) {
        u.embarkedOn = undefined;
        if (disembarkFallback) {
          u.x = disembarkFallback.x + 0.5;
          u.y = disembarkFallback.y + 0.5;
          u.tx = u.x;
          u.ty = u.y;
        }
      }
    }
  }
  if (Array.isArray(ctx.districts)) {
    for (const d of ctx.districts) {
      if (d.civId === vassalId) {
        d.civId = suzerainId;
      }
    }
  }
  if (Array.isArray(ctx.transitLines)) {
    let transferredLine = false;
    for (const l of ctx.transitLines) {
      if (l.civId === vassalId) {
        l.civId = suzerainId;
        transferredLine = true;
      }
    }
    if (transferredLine && ctx.transitLinesVersion !== undefined) {
      ctx.transitLinesVersion++;
    }
  }
  if (Array.isArray(ctx.aerialLines)) {
    let transferredAerial = false;
    for (const al of ctx.aerialLines) {
      if (al.ownerCivId === vassalId) {
        al.ownerCivId = suzerainId;
        transferredAerial = true;
      }
    }
    if (transferredAerial && ctx.aerialLinesVersion !== undefined) {
      ctx.aerialLinesVersion++;
    }
  }
  if (vassal.wonderBuilt) {
    suzerain.wonderBuilt = true;
    vassal.wonderBuilt = false;
  }
  suzerain.gold += Math.round(vassal.gold * 0.65);
  suzerain.food += Math.round(vassal.food * 0.65);
  suzerain.wood += Math.round(vassal.wood * 0.65);
  suzerain.stone += Math.round(vassal.stone * 0.65);

  vassal.vassalOf = null;
  vassal.isAlive = false;
  vassal.capital = null;
  vassal.cities = [];
  vassal.population = 0;
  vassal.residents = 0;
  recomputeCurationState(ctx, vassal, []);

  recalculateTerritories(ctx);
  ctx.recalculatePopAndCap();
  const msg = `${suzerain.name} peacefully annexed the vassal provinces of ${vassal.name}!`;
  ctx.addChronicle(msg, 'good', suzerain.capital ?? undefined);
  return { ok: true, message: msg };
}

export function stepVassalTributeTick(ctx: WorldContext): void {
  for (const civ of ctx.civs) {
    if (!civ.isAlive || !civ.vassalOf) continue;
    const suzerain = ctx.getCiv(civ.vassalOf);
    if (!suzerain || !suzerain.isAlive) {
      civ.vassalOf = null;
      continue;
    }
    // Keep vassal allied with suzerain and joined in suzerain's external wars
    suzerain.relations[civ.id] = 'alliance';
    civ.relations[suzerain.id] = 'alliance';
    for (const other of ctx.civs) {
      if (other.id === civ.id || other.id === suzerain.id || !other.isAlive) continue;
      if (suzerain.relations[other.id] === 'war' && civ.relations[other.id] !== 'war') {
        if (other.id === ctx.chosenCivId && civ.id !== ctx.chosenCivId && !isCrisisEnabled(ctx, 'aiWars')) continue;
        civ.relations[other.id] = 'war';
        other.relations[civ.id] = 'war';
      } else if (suzerain.relations[other.id] !== 'war' && civ.relations[other.id] === 'war') {
        const nextRel = other.vassalOf === suzerain.id ? 'alliance' : 'neutral';
        civ.relations[other.id] = nextRel;
        other.relations[civ.id] = nextRel;
        if (civ.aiRivalry) delete civ.aiRivalry.wars[other.id];
        if (other.aiRivalry) delete other.aiRivalry.wars[civ.id];
      }
    }

    // Pay periodic Gold, Food & Lore tribute without starving the vassal
    const goldTrib = civ.gold >= 10 ? Math.min(12, Math.max(2, Math.floor(civ.gold * 0.1))) : 1.5;
    const foodTrib = civ.food >= 16 ? Math.min(8, Math.max(1, Math.floor(civ.food * 0.07))) : 0;
    if (civ.gold >= goldTrib) civ.gold -= goldTrib * 0.6;
    suzerain.gold += goldTrib;
    if (foodTrib > 0 && civ.food >= foodTrib + 10) {
      civ.food -= foodTrib * 0.5;
      suzerain.food += foodTrib;
    }
    suzerain.knowledge += 1.5;
  }
}

/** Tiles whose capture is waiting for a shell to land, per world, so a second shot cannot capture the same tile twice. */
const pendingCaptures = new WeakMap<object, Set<number>>();

/**
 * Holds a city or wonder capture until the shell that took it lands. The sim has already decided the tile falls, but the
 * border, the owner colours and the neighbourhood must not change hands while the shell is still flying, so the whole
 * capture runs `landIn` seconds later, as if the shot had just landed. Returns false (nothing held) when the world cannot
 * run things later or the shot has no flight: the capture then happens at once, as before.
 *
 * While it waits the tile is not left at 0 hit points, a second shot at it is ignored, and at landing the tile must still
 * be the same building owned by the same civ, or there is nothing left to capture.
 */
function holdCaptureUntilLanding(
  ctx: WorldContext,
  t: Tile,
  attackerCivId: number | null,
  isBreacher: boolean,
  landIn: number,
  restoreHp: number
): boolean {
  if (!(landIn > 0) || !ctx.runLater) return false;
  const key = t.y * MAP_SIZE + t.x;
  let waiting = pendingCaptures.get(ctx);
  if (!waiting) pendingCaptures.set(ctx, (waiting = new Set<number>()));
  if (t.hp <= 0) t.hp = restoreHp;
  if (waiting.has(key)) return true; // already on its way: this shot adds nothing
  waiting.add(key);
  const structure = t.structure;
  const owner = t.ownerCivId;
  const { x, y } = t;
  ctx.runLater(landIn, () => {
    waiting.delete(key);
    const now = ctx.tiles[y][x];
    if (now.structure !== structure || now.ownerCivId !== owner) return; // changed hands or fell in the meantime
    handleStructureDefeatedInCombat(ctx, x, y, attackerCivId, isBreacher, 0);
  });
  return true;
}

/** Pays faith when the shot that earned it lands, or at once when there is no flight (or the world cannot defer it). */
function faithWhenShotLands(ctx: WorldContext, landIn: number, amount: number): void {
  if (landIn > 0 && ctx.addFaithLater) ctx.addFaithLater(landIn, amount);
  else ctx.addFaith(amount);
}

/**
 * Writes a chronicle line when the shot that caused it lands. `landIn` is the seconds the shot still has to fly (0 for a
 * blow that hits at once, or when the world cannot defer a line): the line then reads at the same moment as the ring.
 */
function chronicleWhenShotLands(
  ctx: WorldContext,
  landIn: number,
  text: string,
  severity: 'info' | 'good' | 'warn' | 'urgent',
  focusTile?: Coord
): void {
  if (landIn > 0 && ctx.addChronicleLater) ctx.addChronicleLater(landIn, text, severity, focusTile);
  else ctx.addChronicle(text, severity, focusTile);
}

export function handleStructureDefeatedInCombat(
  ctx: WorldContext,
  x: number,
  y: number,
  attackerCivId: number | null,
  isBreacher = false,
  landIn = 0
): void {
  if (!inBounds(x, y)) return;
  const t = ctx.tiles[y][x];
  if (t.structure === 'none' || t.structure === 'ruins') return;

  // Phase 4: Wall / Gate Siege Breach!
  if (t.structure === 'wall' || t.structure === 'gate') {
    const wasGate = t.structure === 'gate';
    t.structure = 'ruins';
    t.breached = true;
    t.breachedGate = wasGate ? true : undefined;
    t.excavated = true;
    t.ruinArtifactSeed = undefined;
    t.hp = STRUCTURE_DEFS.ruins.maxHp;
    t.maxHp = STRUCTURE_DEFS.ruins.maxHp;
    t.buildProgress = 100;
    t.hasSubwayStation = false;
    ctx.markTileDirty?.(x, y);
    ctx.spawnEffect({
      type: 'shockwave',
      x: x + 0.5,
      y: y + 0.5,
      // A shot at the wall is already in the air when the wall falls in the sim, so the ring waits for it: a timer above
      // `maxTimer` means "not begun yet" (`hasStarted`, sim/war/shotTiming.ts). `landIn` is 0 for a blow that hits at once.
      timer: 0.75 + landIn,
      maxTimer: 0.75,
      color: isBreacher ? '#f97316' : '#ef4444',
      label: 'BREACH!',
    });
    const owner = ctx.getCiv(t.ownerCivId);
    chronicleWhenShotLands(
      ctx,
      landIn,
      `Rampart walls at (${x}, ${y})${owner ? ` (${owner.name})` : ''} were breached!`,
      t.ownerCivId === ctx.chosenCivId ? 'urgent' : 'warn',
      { x, y }
    );
    return;
  }

  // Phase 2: Intact City Capture & Vassal Capitulation when a Civilization captures a completed rival Town Hall!
  if (
    t.structure === 'town_hall' &&
    t.buildProgress >= 100 &&
    attackerCivId !== null &&
    t.ownerCivId !== null &&
    attackerCivId !== t.ownerCivId
  ) {
    const attacker = ctx.getCiv(attackerCivId);
    const defender = ctx.getCiv(t.ownerCivId);
    if (attacker && defender && attacker.isAlive) {
      if (holdCaptureUntilLanding(ctx, t, attackerCivId, isBreacher, landIn, Math.max(120, Math.round(t.maxHp * 0.6)))) return;
      const otherDefenderHalls: Coord[] = [];
      for (let yy = 0; yy < MAP_SIZE; yy++) {
        for (let xx = 0; xx < MAP_SIZE; xx++) {
          if (xx === x && yy === y) continue;
          const ct = ctx.tiles[yy][xx];
          if (ct.ownerCivId === defender.id && ct.structure === 'town_hall' && ct.buildProgress >= 100) {
            otherDefenderHalls.push({ x: xx, y: yy });
          }
        }
      }

      // Last Capitol of a non-conquest campaign -> Capitulates as Tribute-Paying Vassal!
      if (otherDefenderHalls.length === 0 && attacker.doctrine !== 'conquest') {
        t.hp = Math.max(120, Math.round(t.maxHp * 0.65));
        subjugateVassal(ctx, attacker.id, defender.id, landIn);
        return;
      }

      // Otherwise: Capture Town Hall & Annex Intact Surrounding Neighborhood (r = 9)!
      t.ownerCivId = attacker.id;
      t.hp = Math.max(120, Math.round(t.maxHp * 0.6));
      t.buildProgress = 100;
      ctx.markTileDirty?.(x, y);

      const annexR = 9;
      const handledMulti = new Set<string>();
      for (let dy = -annexR; dy <= annexR; dy++) {
        for (let dx = -annexR; dx <= annexR; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (!inBounds(nx, ny)) continue;
          if (Math.hypot(dx, dy) > annexR + 0.35) continue;
          const nt = ctx.tiles[ny][nx];
          if (nt.ownerCivId !== defender.id) continue;
          if (nt.structure === 'town_hall' && (nx !== x || ny !== y)) continue;
          const nearOtherHall = otherDefenderHalls.some((h) => Math.hypot(h.x - nx, h.y - ny) <= 4.5);
          if (nearOtherHall) continue;

          if (isMultiTile(nt) && nt.multiTileOrigin) {
            const mKey = `${nt.multiTileOrigin.x},${nt.multiTileOrigin.y}`;
            if (handledMulti.has(mKey)) continue;
            handledMulti.add(mKey);
            const { w: mw, h: mh } = getMultiTileSize(nt);
            let canTransferAll = true;
            for (let sy = 0; sy < mh && canTransferAll; sy++) {
              for (let sx = 0; sx < mw; sx++) {
                const mx = nt.multiTileOrigin.x + sx;
                const my = nt.multiTileOrigin.y + sy;
                if (!inBounds(mx, my)) continue;
                const mt = ctx.tiles[my][mx];
                if (mt.structure === 'town_hall' || otherDefenderHalls.some((h) => Math.hypot(h.x - mx, h.y - my) <= 4.5)) {
                  canTransferAll = false;
                  break;
                }
              }
            }
            if (!canTransferAll) continue;
            for (let sy = 0; sy < mh; sy++) {
              for (let sx = 0; sx < mw; sx++) {
                const mx = nt.multiTileOrigin.x + sx;
                const my = nt.multiTileOrigin.y + sy;
                if (!inBounds(mx, my)) continue;
                const mt = ctx.tiles[my][mx];
                if (mt.ownerCivId === defender.id) {
                  mt.ownerCivId = attacker.id;
                  mt.hasEncampment = undefined;
                  ctx.markTileDirty?.(mx, my);
                  if (
                    sx === 0 &&
                    sy === 0 &&
                    isCuratableLandmark(mt.structure)
                  ) {
                    unslotArtifactsAtAnchor(ctx, defender.id, nt.multiTileOrigin.x, nt.multiTileOrigin.y);
                  }
                  if (
                    mt.structure === 'cargo_seaport' ||
                    mt.structure === 'dock' ||
                    mt.structure === 'ferry_terminal' ||
                    mt.structure === 'ferry_transit_hub'
                  ) {
                    mt.blockaded = false;
                  }
                  if (mt.structure === 'wonder') {
                    defender.wonderBuilt = false;
                    attacker.wonderBuilt = true;
                  }
                }
              }
            }
            continue;
          }

          nt.ownerCivId = attacker.id;
          nt.hasEncampment = undefined;
          ctx.markTileDirty?.(nx, ny);
          if (isCuratableLandmark(nt.structure)) {
            unslotArtifactsAtAnchor(ctx, defender.id, nt.x, nt.y);
          }
          if (
            nt.structure === 'dock' ||
            nt.structure === 'cargo_seaport' ||
            nt.structure === 'ferry_terminal' ||
            nt.structure === 'ferry_transit_hub'
          ) {
            nt.blockaded = false;
          }
          if (nt.structure === 'wonder') {
            defender.wonderBuilt = false;
            attacker.wonderBuilt = true;
          }
        }
      }

      // Refresh city lists
      attacker.cities = [];
      defender.cities = [];
      for (let yy = 0; yy < MAP_SIZE; yy++) {
        for (let xx = 0; xx < MAP_SIZE; xx++) {
          const ct = ctx.tiles[yy][xx];
          if (ct.structure === 'town_hall' && ct.buildProgress >= 100) {
            if (ct.ownerCivId === attacker.id) attacker.cities.push({ x: xx, y: yy });
            else if (ct.ownerCivId === defender.id) defender.cities.push({ x: xx, y: yy });
          }
        }
      }
      if (!attacker.capital && attacker.cities[0]) attacker.capital = { ...attacker.cities[0] };
      defender.capital = defender.cities[0] ? { ...defender.cities[0] } : null;
      if (defender.cities.length === 0) {
        defender.isAlive = false;
        defender.vassalOf = null;
        if (defender.aiRivalry) {
          defender.aiRivalry.wars = {};
        }
        for (const other of ctx.civs) {
          if (other.vassalOf === defender.id) {
            other.vassalOf = null;
          }
        }
        // Clean up remaining ghost territory & active fortifications outside annexR
        for (let yy = 0; yy < MAP_SIZE; yy++) {
          for (let xx = 0; xx < MAP_SIZE; xx++) {
            const ct = ctx.tiles[yy][xx];
            if (ct.ownerCivId !== defender.id) continue;
            if (
              isCuratableLandmark(ct.structure) &&
              (!isMultiTile(ct) || isMultiTilePrimary(ct))
            ) {
              unslotArtifactsAtAnchor(ctx, defender.id, ct.x, ct.y);
            }
            if (ct.structure === 'wonder') {
              defender.wonderBuilt = false;
            }
            ct.blockaded = false;
            ct.hasEncampment = undefined;
            if (
              ct.structure === 'citadel' ||
              ct.structure === 'watchtower' ||
              ct.structure === 'sea_fort' ||
              ct.structure === 'wall' ||
              ct.structure === 'gate'
            ) {
              const { w: mw, h: mh } = getMultiTileSize(ct);
              const ox = ct.multiTileOrigin?.x ?? xx;
              const oy = ct.multiTileOrigin?.y ?? yy;
              ctx.destroyStructureAt(xx, yy, true);
              for (let sy = 0; sy < mh; sy++) {
                for (let sx = 0; sx < mw; sx++) {
                  const cell = ctx.tiles[oy + sy]?.[ox + sx];
                  if (cell && cell.ownerCivId === defender.id) {
                    cell.ownerCivId = null;
                    ctx.markTileDirty?.(ox + sx, oy + sy);
                  }
                }
              }
            } else {
              ct.ownerCivId = null;
              ctx.markTileDirty?.(xx, yy);
            }
          }
        }
        if (Array.isArray(ctx.transitLines) && ctx.transitLines.some((l) => l.civId === defender.id)) {
          ctx.transitLines = ctx.transitLines.filter((l) => l.civId !== defender.id);
          if (ctx.transitLinesVersion !== undefined) ctx.transitLinesVersion++;
        }
        if (Array.isArray(ctx.aerialLines) && ctx.aerialLines.some((l) => l.ownerCivId === defender.id)) {
          ctx.aerialLines = ctx.aerialLines.filter((l) => l.ownerCivId !== defender.id);
          if (ctx.aerialLinesVersion !== undefined) ctx.aerialLinesVersion++;
        }
        if (Array.isArray(ctx.districts)) {
          ctx.districts = ctx.districts.filter((d) => d.civId !== defender.id);
        }
        recomputeCurationState(ctx, defender, []);
      }

      recalculateTerritories(ctx);
      ctx.recalculatePopAndCap();
      if (attacker.id === ctx.chosenCivId) {
        faithWhenShotLands(ctx, landIn, 25);
      }
      ctx.spawnEffect({
        type: 'banner_pulse',
        x: x + 0.5,
        y: y + 0.5,
        timer: 1.2 + landIn, // waits for the shot (see the breach ring above)
        maxTimer: 1.2,
        color: attacker.color,
        label: 'ANNEXED!',
      });
      chronicleWhenShotLands(
        ctx,
        landIn,
        `${attacker.name} captured ${defender.name}'s city at (${x}, ${y}), annexing its neighborhood intact!`,
        attacker.id === ctx.chosenCivId ? 'good' : 'warn',
        { x, y }
      );
      return;
    }
  }

  // R5: Rival conquest captures Era Mega-Wonders intact instead of reducing them to ruins
  if (
    isMegaWonder(t.structure) &&
    attackerCivId !== null &&
    t.ownerCivId !== null &&
    attackerCivId !== t.ownerCivId
  ) {
    const attacker = ctx.getCiv(attackerCivId);
    const defender = ctx.getCiv(t.ownerCivId);
    if (attacker && attacker.isAlive) {
      if (holdCaptureUntilLanding(ctx, t, attackerCivId, isBreacher, landIn, Math.max(220, Math.round(t.maxHp * 0.6)))) return;
      const ox = t.multiTileOrigin ? t.multiTileOrigin.x : x;
      const oy = t.multiTileOrigin ? t.multiTileOrigin.y : y;
      const { w: mw, h: mh } = getMultiTileSize(t);
      for (let dy = 0; dy < mh; dy++) {
        for (let dx = 0; dx < mw; dx++) {
          const nx = ox + dx;
          const ny = oy + dy;
          if (!inBounds(nx, ny)) continue;
          const cell = ctx.tiles[ny][nx];
          if (cell.structure === t.structure) {
            cell.ownerCivId = attacker.id;
            cell.buildProgress = 100;
            cell.hp = Math.max(220, Math.round(cell.maxHp * 0.6));
            ctx.markTileDirty?.(nx, ny);
          }
        }
      }
      recalculateTerritories(ctx);
      ctx.recalculatePopAndCap();
      if (attacker.id === ctx.chosenCivId) {
        faithWhenShotLands(ctx, landIn, 20);
      }
      ctx.spawnEffect({
        type: 'banner_pulse',
        x: ox + mw * 0.5,
        y: oy + mh * 0.5,
        timer: 1.2 + landIn, // waits for the shot (see the breach ring above)
        maxTimer: 1.2,
        color: attacker.color,
        label: 'WONDER CAPTURED!',
      });
      chronicleWhenShotLands(
        ctx,
        landIn,
        `${attacker.name} captured ${defender ? `${defender.name}'s ` : ''}${STRUCTURE_DEFS[t.structure].label} intact!`,
        attacker.id === ctx.chosenCivId ? 'good' : 'warn',
        { x: ox, y: oy }
      );
      return;
    }
  }

  if (t.structure === 'cargo_seaport' || t.structure === 'dock' || t.structure === 'ferry_terminal' || t.structure === 'ferry_transit_hub') {
    const ox = t.multiTileOrigin ? t.multiTileOrigin.x : x;
    const oy = t.multiTileOrigin ? t.multiTileOrigin.y : y;
    const { w: mw, h: mh } = getMultiTileSize(t);
    for (let dy = 0; dy < mh; dy++) {
      for (let dx = 0; dx < mw; dx++) {
        const nx = ox + dx;
        const ny = oy + dy;
        if (inBounds(nx, ny)) {
          ctx.tiles[ny][nx].blockaded = false;
        }
      }
    }
  }

  if ((t.structure === 'drawbridge' || t.structure === 'rail_bridge') && t.underCanal) {
    t.structure = 'canal';
    t.hp = STRUCTURE_DEFS.canal.maxHp;
    t.maxHp = STRUCTURE_DEFS.canal.maxHp;
    t.buildProgress = 100;
    t.underCanal = undefined;
    t.drawbridgeOpen = undefined;
    t.elevatedDeck = undefined;
    t.tunnelTube = undefined;
    t.roadStyle = undefined;
    t.roadDir = undefined;
    t.diagEdges = undefined;
    t.curveGeom = undefined;
    t.railCurveGeom = undefined;
    t.bridgeKind = undefined;
    t.bridgeGroupId = undefined;
    ctx.markTileDirty?.(x, y);
    return;
  }

  ctx.destroyStructureAt(x, y, true);
}

// ============================================================================
// PHASE 3: Supply Lines, Coastal Sea Forts & Naval Blockades
// ============================================================================

export interface NavalBlockadeReport {
  blockadedDocksByCiv: Map<number, Coord[]>;
  blockadedSeaportsByCiv: Map<number, Coord[]>;
  blockadedFerriesByCiv?: Map<number, Coord[]>;
  fullyBlockadedCivs: Set<number>;
}

function addPortStructure(
  t: Tile,
  docksByCiv: Map<number, Tile[]>,
  seaportsByCiv: Map<number, Tile[]>,
  ferriesByCiv: Map<number, Tile[]>,
  seaFortsByCiv: Map<number, Tile[]>
): void {
  if (t.structure === 'ferry_terminal' || (t.structure === 'ferry_transit_hub' && isMultiTilePrimary(t))) {
    if (t.ownerCivId === null || t.buildProgress < 80) {
      if (t.blockaded) t.blockaded = false;
      return;
    }
    const arr = ferriesByCiv.get(t.ownerCivId) ?? [];
    arr.push(t);
    ferriesByCiv.set(t.ownerCivId, arr);
    return;
  }
  if (t.ownerCivId === null || t.buildProgress < 100) {
    if (t.blockaded) t.blockaded = false;
    return;
  }
  if (t.structure === 'dock') {
    const arr = docksByCiv.get(t.ownerCivId) ?? [];
    arr.push(t);
    docksByCiv.set(t.ownerCivId, arr);
  } else if ((t.structure === 'cargo_seaport' || t.structure === 'cargo_quay' || t.structure === 'cruise_pier') && isMultiTilePrimary(t)) {
    const arr = seaportsByCiv.get(t.ownerCivId) ?? [];
    arr.push(t);
    seaportsByCiv.set(t.ownerCivId, arr);
  } else if (t.structure === 'sea_fort') {
    const arr = seaFortsByCiv.get(t.ownerCivId) ?? [];
    arr.push(t);
    seaFortsByCiv.set(t.ownerCivId, arr);
  }
}

/**
 * Re-evaluates every port's blockade from the live ship positions and writes `Tile.blockaded`.
 *
 * Without `census` it walks the whole map (macro tick, tests). With one (the per-frame call in stepUnitsRealtime) it
 * only looks at the census tiles: every tile that can be a dock, seaport, ferry terminal or sea fort, or that carries
 * a leftover `blockaded` flag, is in it (see structureCensus.ts), so the ports it sees are the ones a full walk would see.
 */
export function evaluateNavalBlockades(ctx: WorldContext, census?: StructureCensus): NavalBlockadeReport {
  const docksByCiv = new Map<number, Tile[]>();
  const seaportsByCiv = new Map<number, Tile[]>();
  const ferriesByCiv = new Map<number, Tile[]>();
  const seaFortsByCiv = new Map<number, Tile[]>();
  const warshipsByCiv = new Map<number, UnitAgent[]>();
  const navalThreats: UnitAgent[] = [];

  for (const u of ctx.units) {
    if (u.hp <= 0) continue;
    if (u.role === 'warship' && u.civId !== null && !u.isRaider) {
      const arr = warshipsByCiv.get(u.civId) ?? [];
      arr.push(u);
      warshipsByCiv.set(u.civId, arr);
    }
    if (u.role === 'warship' || u.role === 'kraken') {
      navalThreats.push(u);
    }
  }

  const isBlockadablePort = (st: StructureType): boolean =>
    st === 'dock' || st === 'cargo_seaport' || st === 'cargo_quay' || st === 'cruise_pier' || st === 'ferry_terminal' || st === 'ferry_transit_hub';

  if (census) {
    for (const t of census.staleBlockaded) {
      if (t.blockaded && !isBlockadablePort(t.structure)) t.blockaded = false;
    }
    for (const t of census.candidates) {
      if (!isBlockadablePort(t.structure)) {
        if (t.blockaded) t.blockaded = false;
      }
      addPortStructure(t, docksByCiv, seaportsByCiv, ferriesByCiv, seaFortsByCiv);
    }
  } else {
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = ctx.tiles[y][x];
        if (!isBlockadablePort(t.structure)) {
          if (t.blockaded) t.blockaded = false;
        }
        addPortStructure(t, docksByCiv, seaportsByCiv, ferriesByCiv, seaFortsByCiv);
      }
    }
  }

  const blockadedDocksByCiv = new Map<number, Coord[]>();
  const blockadedSeaportsByCiv = new Map<number, Coord[]>();
  const blockadedFerriesByCiv = new Map<number, Coord[]>();
  const fullyBlockadedCivs = new Set<number>();

  const allPortCivs = new Set<number>([
    ...docksByCiv.keys(),
    ...seaportsByCiv.keys(),
    ...ferriesByCiv.keys(),
  ]);
  for (const civId of allPortCivs) {
    const docks = docksByCiv.get(civId) ?? [];
    const seaports = seaportsByCiv.get(civId) ?? [];
    const ferries = ferriesByCiv.get(civId) ?? [];
    const forts = seaFortsByCiv.get(civId) ?? [];
    const friendlyShips = warshipsByCiv.get(civId) ?? [];
    const blockedDockCoords: Coord[] = [];
    const blockedSeaportCoords: Coord[] = [];
    const blockedFerryCoords: Coord[] = [];

    for (const dock of docks) {
      const dx = dock.x + 0.5;
      const dy = dock.y + 0.5;
      const hasHostileFleet = navalThreats.some(
        (th) => isHostileUnit(ctx, civId, th) && Math.hypot(th.x - dx, th.y - dy) <= 6.5
      );
      if (!hasHostileFleet) {
        dock.blockaded = false;
        continue;
      }
      const hasLocalEscort =
        forts.some((f) => Math.hypot(f.x + 0.5 - dx, f.y + 0.5 - dy) <= 8.0) ||
        friendlyShips.some((s) => Math.hypot(s.x - dx, s.y - dy) <= 6.5);

      dock.blockaded = !hasLocalEscort;
      if (dock.blockaded) {
        blockedDockCoords.push({ x: dock.x, y: dock.y });
      }
    }

    for (const ferry of ferries) {
      const fx = ferry.x + 0.5;
      const fy = ferry.y + 0.5;
      const hasHostileFleet = navalThreats.some(
        (th) => isHostileUnit(ctx, civId, th) && Math.hypot(th.x - fx, th.y - fy) <= 6.5
      );
      if (!hasHostileFleet) {
        ferry.blockaded = false;
        continue;
      }
      const hasLocalEscort =
        forts.some((f) => Math.hypot(f.x + 0.5 - fx, f.y + 0.5 - fy) <= 8.0) ||
        friendlyShips.some((s) => Math.hypot(s.x - fx, s.y - fy) <= 6.5);

      ferry.blockaded = !hasLocalEscort;
      if (ferry.blockaded) {
        blockedFerryCoords.push({ x: ferry.x, y: ferry.y });
      }
    }

    for (const port of seaports) {
      const { w: mw, h: mh } = getMultiTileSize(port);
      const px = port.x + mw * 0.5;
      const py = port.y + mh * 0.5;
      const hasHostileFleet = navalThreats.some(
        (th) => isHostileUnit(ctx, civId, th) && Math.hypot(th.x - px, th.y - py) <= 7.0
      );
      let blocked = false;
      if (hasHostileFleet) {
        const hasLocalEscort =
          forts.some((f) => Math.hypot(f.x + 0.5 - px, f.y + 0.5 - py) <= 8.5) ||
          friendlyShips.some((s) => Math.hypot(s.x - px, s.y - py) <= 7.0);
        blocked = !hasLocalEscort;
      }
      for (let dy = 0; dy < mh; dy++) {
        for (let dx = 0; dx < mw; dx++) {
          const cell = ctx.tiles[port.y + dy]?.[port.x + dx];
          if (cell && (cell.structure === 'cargo_seaport' || cell.structure === 'cargo_quay' || cell.structure === 'cruise_pier')) {
            cell.blockaded = blocked;
          }
        }
      }
      if (blocked) {
        blockedSeaportCoords.push({ x: port.x, y: port.y });
      }
    }

    if (blockedDockCoords.length > 0) {
      blockadedDocksByCiv.set(civId, blockedDockCoords);
    }
    if (blockedSeaportCoords.length > 0) {
      blockadedSeaportsByCiv.set(civId, blockedSeaportCoords);
    }
    if (blockedFerryCoords.length > 0) {
      blockadedFerriesByCiv.set(civId, blockedFerryCoords);
    }
    const totalPorts = docks.length + seaports.length;
    const totalBlocked = blockedDockCoords.length + blockedSeaportCoords.length;
    if (totalPorts > 0 && totalBlocked >= totalPorts) {
      fullyBlockadedCivs.add(civId);
    }
  }

  return {
    blockadedDocksByCiv,
    blockadedSeaportsByCiv,
    blockadedFerriesByCiv,
    fullyBlockadedCivs,
  };
}

function addSupplyHubTile(t: Tile, x: number, y: number, hubs: Map<number, Coord[]>): void {
  if (t.ownerCivId === null || t.buildProgress < 100) return;
  if (
    t.structure === 'town_hall' ||
    t.structure === 'barracks' ||
    t.structure === 'citadel' ||
    t.structure === 'sea_fort' ||
    t.structure === 'forge' ||
    t.structure === 'warehouse' ||
    t.structure === 'granary' ||
    t.structure === 'train_station' ||
    t.structure === 'airdock' ||
    ((t.structure === 'ferry_terminal' || t.structure === 'ferry_transit_hub') && !t.blockaded) ||
    (t.structure === 'dock' && !t.blockaded) ||
    (t.structure === 'cargo_seaport' && !t.blockaded)
  ) {
    const list = hubs.get(t.ownerCivId) ?? [];
    list.push({ x, y });
    hubs.set(t.ownerCivId, list);
  }
}

/**
 * Supply hubs per civ: completed hub structures plus live warships / airships. Without `census` it walks the whole
 * map; with one (stepUnitsRealtime, every frame) it only checks the census tiles, which hold every hub structure.
 */
export function collectSupplyHubsByCiv(ctx: WorldContext, census?: StructureCensus): Map<number, Coord[]> {
  const hubs = new Map<number, Coord[]>();
  if (census) {
    for (const t of census.candidates) addSupplyHubTile(t, t.x, t.y, hubs);
  } else {
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) addSupplyHubTile(ctx.tiles[y][x], x, y, hubs);
    }
  }
  for (const u of ctx.units) {
    if (u.hp <= 0 || u.civId === null || u.isRaider) continue;
    if (u.role === 'warship' || u.role === 'airship') {
      const list = hubs.get(u.civId) ?? [];
      list.push({ x: Math.floor(u.x), y: Math.floor(u.y) });
      hubs.set(u.civId, list);
    }
  }
  return hubs;
}

export function updateUnitSupplyRealtime(
  ctx: WorldContext,
  u: UnitAgent,
  dt: number,
  supplyHubsByCiv: Map<number, Coord[]>,
  extraRange = 0
): boolean {
  if (u.civId === null || u.isRaider || !isCombatUnitRole(u.role) || u.role === 'avatar' || u.role === 'airship') {
    u.inSupply = true;
    u.outOfSupplyTimer = 0;
    return true;
  }

  const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.x)));
  const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.y)));
  const under = ctx.tiles[ty][tx];
  const civ = ctx.getCiv(u.civId);

  // Friendly or allied territory / nearby connected road / supply hub keeps logistics flowing
  let connected = false;
  if (under.ownerCivId === u.civId) {
    connected = true;
  } else if (under.ownerCivId !== null && civ?.relations[under.ownerCivId] === 'alliance') {
    connected = true;
  }

  if (!connected) {
    const hubs = supplyHubsByCiv.get(u.civId) ?? [];
    const maxHubR = 16 + extraRange;
    for (const h of hubs) {
      if (Math.hypot(h.x + 0.5 - u.x, h.y + 0.5 - u.y) <= maxHubR) {
        connected = true;
        break;
      }
    }
  }

  if (!connected) {
    // Check nearby road-connected corridor within 5 tiles
    const minX = Math.max(0, tx - 5);
    const maxX = Math.min(MAP_SIZE - 1, tx + 5);
    const minY = Math.max(0, ty - 5);
    const maxY = Math.min(MAP_SIZE - 1, ty + 5);
    for (let ry = minY; ry <= maxY && !connected; ry++) {
      for (let rx = minX; rx <= maxX; rx++) {
        const rt = ctx.tiles[ry][rx];
        if (
          rt.roadConnected &&
          (rt.ownerCivId === u.civId || (rt.ownerCivId !== null && civ?.relations[rt.ownerCivId] === 'alliance'))
        ) {
          connected = true;
          break;
        }
      }
    }
  }

  if (connected) {
    u.outOfSupplyTimer = 0;
    u.inSupply = true;
    return true;
  }

  u.outOfSupplyTimer = (u.outOfSupplyTimer ?? 0) + dt;
  u.inSupply = u.outOfSupplyTimer < 3.0;
  return u.inSupply;
}

// ============================================================================
// PHASE 4: Wall-Top Rampart Pathing & Breach Funneling
// ============================================================================

export function findNextRampartStep(
  ctx: WorldContext,
  u: UnitAgent,
  civId: number,
  goalX: number,
  goalY: number
): Coord | null {
  const curX = Math.floor(u.x);
  const curY = Math.floor(u.y);
  const curTile = ctx.tiles[curY]?.[curX];
  if (!curTile || curTile.ownerCivId !== civId || !isRampartStructure(curTile.structure)) {
    return null;
  }
  let best: Coord | null = null;
  let bestDist = Math.hypot(goalX - (curX + 0.5), goalY - (curY + 0.5)) - 0.15;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const nx = curX + dx;
    const ny = curY + dy;
    if (!inBounds(nx, ny)) continue;
    const nt = ctx.tiles[ny][nx];
    if (nt.ownerCivId !== civId || nt.buildProgress < 100 || !isRampartStructure(nt.structure)) {
      continue;
    }
    const d = Math.hypot(goalX - (nx + 0.5), goalY - (ny + 0.5));
    if (d < bestDist) {
      bestDist = d;
      best = { x: nx, y: ny };
    }
  }
  return best;
}

export function findNearestWallBreach(
  ctx: WorldContext,
  ox: number,
  oy: number,
  radius = 8
): Coord | null {
  let best: Coord | null = null;
  let bestD = radius;
  const minX = Math.max(0, Math.floor(ox - radius));
  const maxX = Math.min(MAP_SIZE - 1, Math.ceil(ox + radius));
  const minY = Math.max(0, Math.floor(oy - radius));
  const maxY = Math.min(MAP_SIZE - 1, Math.ceil(oy + radius));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const t = ctx.tiles[y][x];
      if (!t.breached) continue;
      const d = Math.hypot(x + 0.5 - ox, y + 0.5 - oy);
      if (d < bestD) {
        bestD = d;
        best = { x, y };
      }
    }
  }
  return best;
}

// ============================================================================
// PHASE 5: Timed Invasion Events & Champion War Relics
// ============================================================================

export interface ActiveRelicModifiers {
  landAtkMult: number;
  navalAtkMult: number;
  damageTakenMult: number;
  fortHpMult: number;
  speedMult: number;
  extraSupplyRange: number;
  regenPerSec: number;
  xpMult: number;
  veteranMuster: boolean;
  seaTradeMult: number;
}

export function getActiveRelicModifiers(ctx: WorldContext, civId: number | null): ActiveRelicModifiers {
  const base: ActiveRelicModifiers = {
    landAtkMult: 1.0,
    navalAtkMult: 1.0,
    damageTakenMult: 1.0,
    fortHpMult: 1.0,
    speedMult: 1.0,
    extraSupplyRange: 0,
    regenPerSec: 0,
    xpMult: 1.0,
    veteranMuster: false,
    seaTradeMult: 1.0,
  };
  if (civId === null || civId !== ctx.chosenCivId || !ctx.relics) return base;

  for (const r of ctx.relics) {
    if (!r.unlocked || !r.equipped) continue;
    if (r.id === 'sunforged_banner') base.landAtkMult *= 1.18;
    else if (r.id === 'aegis_bulwark') {
      base.damageTakenMult *= 0.8;
      base.fortHpMult *= 1.25;
    }
    else if (r.id === 'stormcaller_horn') {
      base.speedMult *= 1.22;
      base.extraSupplyRange += 8;
    } else if (r.id === 'leviathan_sextant') {
      base.navalAtkMult *= 1.3;
      base.seaTradeMult *= 1.25;
    } else if (r.id === 'titan_heartstone') {
      base.regenPerSec += 3.5;
      base.xpMult *= 1.5;
      base.veteranMuster = true;
    }
  }
  return base;
}

export function toggleWarRelicEquipped(
  ctx: WorldContext,
  relicId: WarRelicId
): { ok: boolean; equipped: boolean; message: string } {
  const entry = ctx.relics.find((r) => r.id === relicId);
  const def = WAR_RELIC_DEFS[relicId];
  if (!entry || !entry.unlocked) {
    return { ok: false, equipped: false, message: `${def.name} has not been claimed from a Warlord or Titan yet.` };
  }
  if (entry.equipped) {
    entry.equipped = false;
    return { ok: true, equipped: false, message: `Unequipped ${def.icon} ${def.name}.` };
  }
  const activeCount = ctx.relics.filter((r) => r.unlocked && r.equipped).length;
  if (activeCount >= 3) {
    return {
      ok: false,
      equipped: false,
      message: 'All 3 War Relic slots are full — unequip one first.',
    };
  }
  entry.equipped = true;
  return { ok: true, equipped: true, message: `Slotted ${def.icon} ${def.name} (${def.summary})` };
}

export function awardWarRelicDrop(
  ctx: WorldContext,
  x: number,
  y: number,
  sourceTitle: string
): WarRelicId | null {
  const uncollected = WAR_RELIC_ORDER.find((id) => {
    const r = ctx.relics.find((item) => item.id === id);
    return r && !r.unlocked;
  });

  if (!uncollected) {
    const chosen = ctx.getCiv(ctx.chosenCivId);
    if (chosen) {
      chosen.gold += 80;
      chosen.knowledge += 60;
    }
    ctx.addFaith(45);
    return null;
  }

  const slot = ctx.relics.find((r) => r.id === uncollected)!;
  slot.unlocked = true;
  slot.foundYear = ctx.paceYear; // a label: the year on the HUD
  const equippedCount = ctx.relics.filter((r) => r.unlocked && r.equipped).length;
  if (equippedCount < 3) {
    slot.equipped = true;
  }
  const def = WAR_RELIC_DEFS[uncollected];
  ctx.spawnEffect({
    type: 'fireworks',
    x,
    y,
    timer: 2.2,
    maxTimer: 2.2,
    color: '#fde047',
    label: `${def.icon} ${def.shortName}!`,
  });
  ctx.addChronicle(
    `CHAMPION RELIC CLAIMED from ${sourceTitle}: ${def.icon} ${def.name} — ${def.summary}`,
    'good',
    { x: Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(x))), y: Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(y))) }
  );
  return uncollected;
}

/** Score lost per unit of `defensiveApproachCost` when choosing an invasion edge, and the most it can cost. */
const APPROACH_PENALTY_PER_COST = 0.1;
const APPROACH_PENALTY_CAP = 3;

export function findEdgeSpawnForInvasion(
  ctx: WorldContext,
  target: Coord,
  waterSpawn: boolean,
  preferredDirection?: 'North' | 'South' | 'East' | 'West'
): { x: number; y: number; direction: 'North' | 'South' | 'East' | 'West' } | null {
  const candidates: Array<{ x: number; y: number; direction: 'North' | 'South' | 'East' | 'West'; score: number }> = [];
  const margin = 4;

  const testSpot = (x: number, y: number, direction: 'North' | 'South' | 'East' | 'West'): void => {
    if (!inBounds(x, y)) return;
    const t = ctx.tiles[y][x];
    if (t.terrain === 'lava') return;
    if (waterSpawn) {
      if (!isNavigableWater(t)) return;
    } else {
      if (t.elevation <= 0 || t.elevation >= 3 || t.structure === 'wall' || t.structure === 'citadel') return;
    }
    const dist = Math.hypot(x - target.x, y - target.y);
    if (dist < 14) return;
    // Terrain combat: a small nudge toward the approach with the weakest defensive ground (high ground, forest and
    // narrow passes make an approach costlier). Capped so it never overrides the distance and direction preferences.
    const approachPenalty = Math.min(APPROACH_PENALTY_CAP, defensiveApproachCost(ctx, { x, y }, target) * APPROACH_PENALTY_PER_COST);
    candidates.push({ x, y, direction, score: -Math.abs(dist - 34) + ctx.rng() * 5 - approachPenalty });
  };

  for (let i = 6; i < MAP_SIZE - 6; i += 3) {
    testSpot(i, margin, 'North');
    testSpot(i, MAP_SIZE - 1 - margin, 'South');
    testSpot(margin, i, 'West');
    testSpot(MAP_SIZE - 1 - margin, i, 'East');
  }

  // Fallback ring around target at r=26 if map perimeter is all ocean/mountain
  if (candidates.length === 0) {
    for (let angIdx = 0; angIdx < 24; angIdx++) {
      const ang = (angIdx / 24) * Math.PI * 2;
      const rx = Math.round(target.x + Math.cos(ang) * 24);
      const ry = Math.round(target.y + Math.sin(ang) * 24);
      const dir: 'North' | 'South' | 'East' | 'West' =
        Math.abs(rx - target.x) > Math.abs(ry - target.y)
          ? rx < target.x
            ? 'West'
            : 'East'
          : ry < target.y
            ? 'North'
            : 'South';
      testSpot(rx, ry, dir);
    }
  }

  if (candidates.length === 0) return null;
  if (preferredDirection) {
    const dirMatches = candidates.filter((c) => c.direction === preferredDirection);
    if (dirMatches.length > 0) {
      dirMatches.sort((a, b) => b.score - a.score);
      return dirMatches[0];
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0];
}

export function triggerInvasionEvent(
  ctx: WorldContext,
  preferredKind?: InvasionKind,
  preferredDirection?: 'North' | 'South' | 'East' | 'West',
  allowConcurrent = false
): InvasionEvent | null {
  if (!allowConcurrent) {
    const existing = getActiveInvasion(ctx);
    if (existing) return existing;
  }
  const chosen = ctx.getCiv(ctx.chosenCivId) ?? ctx.civs.find((c) => c.isAlive);
  if (!chosen || !chosen.isAlive) return null;
  const target = chosen.capital ?? { x: Math.floor(MAP_SIZE / 2), y: Math.floor(MAP_SIZE / 2) };
  const era = chosen.era as EraId;

  const kinds: InvasionKind[] = preferredKind
    ? [preferredKind]
    : ['warband', 'raider_fleet', 'titan_siege'];
  let selectedKind: InvasionKind = kinds[Math.floor(ctx.rng() * kinds.length)];
  let spawn = findEdgeSpawnForInvasion(
    ctx,
    target,
    selectedKind === 'raider_fleet',
    preferredDirection
  );
  if (!spawn && selectedKind === 'raider_fleet') {
    selectedKind = 'warband';
    spawn = findEdgeSpawnForInvasion(ctx, target, false, preferredDirection);
  } else if (!spawn) {
    selectedKind = 'raider_fleet';
    spawn = findEdgeSpawnForInvasion(ctx, target, true, preferredDirection);
  }
  if (!spawn) return null;

  const unitIds: number[] = [];
  let leaderUnitId: number | null = null;
  let title = 'Iron Horde Warband';

  const spawnRaider = (
    role: UnitRole,
    ox: number,
    oy: number,
    hp: number,
    attack: number,
    leader = false
  ): UnitAgent => {
    let sx = Math.max(1.5, Math.min(MAP_SIZE - 1.5, spawn!.x + 0.5 + ox));
    let sy = Math.max(1.5, Math.min(MAP_SIZE - 1.5, spawn!.y + 0.5 + oy));
    const st = ctx.tiles[Math.floor(sy)]?.[Math.floor(sx)];
    if (role === 'warship') {
      if (!isNavigableWater(st)) {
        sx = spawn!.x + 0.5;
        sy = spawn!.y + 0.5;
      }
    } else if (
      role !== 'dragon' &&
      (!st || st.terrain === 'lava' || st.elevation === 0 || st.elevation >= 3 || st.structure === 'canal')
    ) {
      sx = spawn!.x + 0.5;
      sy = spawn!.y + 0.5;
    }
    const u = ctx.spawnUnit({
      role,
      civId: null,
      x: sx,
      y: sy,
      tx: target.x + 0.5,
      ty: target.y + 0.5,
      state: 'combat',
      homeX: spawn!.x,
      homeY: spawn!.y,
      carryType: 'none',
      carryAmount: 0,
      hp,
      maxHp: hp,
      attack,
      cooldown: 0,
      era,
      animPhase: ctx.rng() * Math.PI * 2,
      stateTimer: 0.2,
      xp: leader ? 100 : 40,
      isRaider: true,
      isInvasionLeader: leader,
    });
    unitIds.push(u.id);
    if (leader) leaderUnitId = u.id;
    return u;
  };

  const eraScale = 1 + (eraWeight(era) - 1) * 0.25;

  if (selectedKind === 'raider_fleet') {
    title = `Corsair Raider Armada (${spawn.direction})`;
    spawnRaider('warship', 0, 0, Math.round(280 * eraScale), Math.round(30 * eraScale), true);
    spawnRaider('warship', 0.9, -0.6, Math.round(195 * eraScale), Math.round(24 * eraScale), false);
    spawnRaider('warship', -0.8, 0.7, Math.round(195 * eraScale), Math.round(24 * eraScale), false);
  } else if (selectedKind === 'titan_siege') {
    const bossRole: UnitRole = era >= 3 ? 'dragon' : 'behemoth';
    title = bossRole === 'dragon' ? `Dread Sky-Drake Siege (${spawn.direction})` : `Colossus Titan Siege (${spawn.direction})`;
    spawnRaider(bossRole, 0, 0, Math.round(680 * eraScale), Math.round(38 * eraScale), true);
    spawnRaider('soldier', -0.9, 0.6, Math.round(130 * eraScale), Math.round(18 * eraScale), false);
    spawnRaider('sapper', 0.9, -0.6, Math.round(105 * eraScale), Math.round(16 * eraScale), false);
  } else {
    title = `Iron Horde Warband (${spawn.direction})`;
    spawnRaider('paladin', 0, 0, Math.round(240 * eraScale), Math.round(28 * eraScale), true);
    spawnRaider('soldier', -0.8, 0.5, Math.round(125 * eraScale), Math.round(17 * eraScale), false);
    spawnRaider('archer', 0.8, -0.5, Math.round(95 * eraScale), Math.round(15 * eraScale), false);
    spawnRaider('sapper', -0.5, -0.8, Math.round(100 * eraScale), Math.round(16 * eraScale), false);
    if (era >= 2) {
      spawnRaider('siege', 0.6, 0.8, Math.round(155 * eraScale), Math.round(32 * eraScale), false);
    }
  }

  const event: InvasionEvent = {
    id: ctx.nextId(),
    kind: selectedKind,
    title,
    direction: spawn.direction,
    spawnX: spawn.x,
    spawnY: spawn.y,
    targetCivId: chosen.id,
    leaderUnitId,
    unitIds,
    active: true,
    startedYear: ctx.paceYear,
    spoilsAwarded: false,
  };
  ctx.invasions.unshift(event);
  if (ctx.invasions.length > 8) ctx.invasions.length = 8;

  ctx.spawnEffect({
    type: 'shockwave',
    x: spawn.x + 0.5,
    y: spawn.y + 0.5,
    timer: 1.4,
    maxTimer: 1.4,
    color: '#ef4444',
    label: 'INVASION!',
  });
  ctx.addChronicle(
    `⚠️ INVASION ALERT: ${title} spotted at (${spawn.x}, ${spawn.y}) marching on ${chosen.name}! Slay its Warlord to claim a War Relic!`,
    'urgent',
    { x: spawn.x, y: spawn.y }
  );
  return event;
}

export function stepInvasionsTick(ctx: WorldContext, allowAutoSpawn = true): InvasionEvent | null {
  const aliveIds = new Set(ctx.units.filter((u) => u.hp > 0).map((u) => u.id));
  const mode = ctx.warfarePacingMode ?? 'dynamic_tension';
  const isMythic = mode === 'mythic_trials';
  let justRepelled = false;

  for (const inv of ctx.invasions) {
    if (!inv.active) continue;
    inv.unitIds = inv.unitIds.filter((id) => aliveIds.has(id));

    const leaderSlain = inv.leaderUnitId !== null && !aliveIds.has(inv.leaderUnitId);
    // Legacy saves have no flag: a leader already dead at load time must not pay out again.
    if (inv.spoilsAwarded === undefined) inv.spoilsAwarded = leaderSlain;
    if (leaderSlain && inv.unitIds.length > 0 && !inv.spoilsAwarded) {
      // The leader's bounty is claimed (or forfeited outside Mythic mode) exactly once.
      inv.spoilsAwarded = true;
      if (isMythic) {
      const bonusGold = WARFARE_PACING_DEFS.mythic_trials.bonusSpoilsGold;
      const bonusFaith = WARFARE_PACING_DEFS.mythic_trials.bonusSpoilsFaith;
      const chosen = ctx.getCiv(ctx.chosenCivId);
      if (chosen) {
        chosen.gold += bonusGold;
      }
      ctx.addFaith(bonusFaith);
      ctx.addChronicle(
        `🔥 MYTHIC WAR SPOILS: Slaying the ${inv.title} commander yielded +${bonusGold}🪙 Gold & +${bonusFaith}⚡ Faith!`,
        'good',
        chosen?.capital ?? { x: inv.spawnX, y: inv.spawnY }
      );
      }
    }

    if (inv.unitIds.length === 0) {
      inv.active = false;
      justRepelled = true;
      ctx.lastInvasionEndTick = ctx.totalTicks;
      const awardMythicBonus = isMythic && !inv.spoilsAwarded;
      inv.spoilsAwarded = true;
      const bonusGold = awardMythicBonus ? WARFARE_PACING_DEFS.mythic_trials.bonusSpoilsGold : 0;
      const bonusFaith = awardMythicBonus ? WARFARE_PACING_DEFS.mythic_trials.bonusSpoilsFaith : 0;
      const totalGold = 65 + bonusGold;
      const totalFaith = 30 + bonusFaith;
      const chosen = ctx.getCiv(ctx.chosenCivId);
      if (chosen) {
        chosen.gold += totalGold;
        chosen.knowledge += 35;
      }
      ctx.addFaith(totalFaith);
      ctx.addChronicle(
        awardMythicBonus
          ? `🏆 MYTHIC INVASION REPELLED: ${inv.title} has been crushed! (+${totalGold}🪙 Gold incl. +${bonusGold}🪙 Mythic Spoils, +35📜 Lore, +${totalFaith}⚡ Faith incl. +${bonusFaith}⚡ Mythic Spoils)`
          : `🏆 INVASION REPELLED: ${inv.title} has been crushed! (+65🪙 Gold, +35📜 Lore, +30⚡ Faith)`,
        'good',
        chosen?.capital ?? { x: inv.spawnX, y: inv.spawnY }
      );
    }
  }

  // The single per-tick world-tension scan; stepScoutAndTensionTick reuses it.
  const tension = evaluateWorldTension(ctx);
  ctx.worldTension = tension;
  // Raids switched off in Crisis settings act like Peaceful City-Builder pacing for auto-raids only; trials
  // triggered from the Miracles panel go through triggerInvasionEvent and are unaffected.
  const raidsOn = isCrisisEnabled(ctx, 'raids');
  if (mode === 'peaceful_builder' || !allowAutoSpawn || !raidsOn) {
    if (ctx.pendingScoutAlert) {
      // Auto-raids are off, so a pending alert must not freeze: stand it down.
      const chosen = ctx.getCiv(ctx.chosenCivId);
      ctx.pendingScoutAlert = null;
      ctx.lastScoutResolvedTick = ctx.totalTicks;
      ctx.addChronicle(
        mode === 'peaceful_builder'
          ? '🕊️ Peaceful City-Builder: the scouted raiders stood down.'
          : !raidsOn
            ? '🕊️ Raids are switched off: the scouted raiders stood down.'
            : '🔭 The scouted raiders stood down; auto-raids are disabled.',
        'good',
        chosen?.capital ?? undefined
      );
    }
    return null;
  }

  return stepScoutAndTensionTick(ctx, justRepelled, tension);
}

/** Result of a player-requested (Miracles panel) invasion trial. */
export type TrialInvasionResult =
  | { status: 'spawned'; invasion: InvasionEvent }
  | { status: 'already_active'; invasion: InvasionEvent }
  | { status: 'no_spawn'; invasion: null };

/**
 * Start a raid trial for the player. Unlike {@link triggerInvasionEvent} (which hands back the running raid when one
 * is active, so callers cannot tell), this says whether a new raid actually spawned.
 */
export function triggerTrialInvasion(ctx: WorldContext, kind?: InvasionKind): TrialInvasionResult {
  const existing = getActiveInvasion(ctx);
  if (existing) return { status: 'already_active', invasion: existing };
  const invasion = triggerInvasionEvent(ctx, kind);
  return invasion ? { status: 'spawned', invasion } : { status: 'no_spawn', invasion: null };
}

export function getActiveInvasion(ctx: WorldContext): InvasionEvent | null {
  return ctx.invasions.find((inv) => inv.active) ?? null;
}
