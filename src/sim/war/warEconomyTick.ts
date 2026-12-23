/**
 * The war economy's macro tick (docs/features/war-economy.md). Once per `stepWorldTick`, for every living civ:
 * conscription (workers drawn by its army), armory supply, war weariness and war repairs; and, for the player's
 * civ, the war news for the ticker (`ctx.pendingWarNews`).
 *
 * Losses are measured, not counted at each death site: the tick keeps a snapshot of every living combat unit and
 * compares it with the last tick's. A unit that was alive and is now dead or gone was lost. That catches every way a
 * unit can die (combat, hazards, drowning, bosses) without touching each one. A unit disbanded by the player also
 * counts, which is fine: it is a soldier the war took.
 */
import { getUnitVeterancyRank, isCombatUnitRole } from '../constants.ts';
import { getDistrictForTile } from '../districts.ts';
import { getCivActiveWorkforce } from '../workforce.ts';
import type { Civilization, Tile, WarEconomyState, WarNewsEvents, WorldContext } from '../../types.ts';
import { computeArmorySupply } from './armorySupply.ts';
import { conscriptDraw, conscriptionOutputMult, conscriptsTaken } from './conscription.ts';
import { stepWarRepairs } from './siegeDamage.ts';
import { warMemorialsOf } from './warMemorial.ts';
import { isCivAtWar, stepWeariness } from './warWeariness.ts';

interface UnitMark {
  civId: number;
  xp: number;
  x: number;
  y: number;
}

interface TickMemory {
  /** Living combat units at the end of the last tick, by unit id. */
  units: Map<number, UnitMark>;
  /** Civs the player's civ was at war with at the last tick. */
  enemies: Set<number>;
  /** Places of siege fires started since the last tick (filled by `recordSiegeFire`). */
  siegeFires: string[];
}

/** Kept off the world (transient, not saved): after a load the first tick just takes a fresh snapshot. */
const memoryByWorld = new WeakMap<object, TickMemory>();

function memoryOf(ctx: WorldContext): TickMemory {
  let m = memoryByWorld.get(ctx);
  if (!m) {
    m = { units: new Map(), enemies: new Set(), siegeFires: [] };
    memoryByWorld.set(ctx, m);
  }
  return m;
}

export function defaultWarEconomy(): WarEconomyState {
  return { weariness: 0, conscripts: 0, outputMult: 1, armorySupply: 1, lossesThisTick: 0 };
}

/** Name of the place around a tile, for headlines: its district, else the owning civ, else "the city". */
export function placeNameAt(ctx: WorldContext, t: Tile | undefined): string {
  if (!t) return 'the city';
  const d = getDistrictForTile(ctx, t);
  if (d?.name) return d.name;
  const owner = t.ownerCivId !== null ? ctx.getCiv(t.ownerCivId) : undefined;
  return owner?.name ?? 'the city';
}

function tileUnder(ctx: WorldContext, x: number, y: number): Tile | undefined {
  return ctx.tiles[Math.floor(y)]?.[Math.floor(x)];
}

/** Note a siege fire that started on `tile`, for the next tick's news (only the player's own buildings). */
export function recordSiegeFire(ctx: WorldContext, tile: Tile): void {
  if (tile.ownerCivId !== ctx.chosenCivId) return;
  memoryOf(ctx).siegeFires.push(placeNameAt(ctx, tile));
}

function snapshotCombatUnits(ctx: WorldContext): Map<number, UnitMark> {
  const now = new Map<number, UnitMark>();
  for (const u of ctx.units) {
    if (u.hp <= 0 || u.isRaider || u.civId === null || u.civId === undefined) continue;
    if (!isCombatUnitRole(u.role)) continue;
    now.set(u.id, { civId: u.civId, xp: u.xp ?? 0, x: u.x, y: u.y });
  }
  return now;
}

/** Refresh every living civ's `warEconomy` once per macro tick, and the player's war news. */
export function stepWarEconomyTick(ctx: WorldContext): void {
  const mem = memoryOf(ctx);
  const now = snapshotCombatUnits(ctx);

  const lossesByCiv = new Map<number, number>();
  const fallenVeterans: WarNewsEvents['fallenVeterans'] = [];
  for (const [id, prev] of mem.units) {
    if (now.has(id)) continue;
    lossesByCiv.set(prev.civId, (lossesByCiv.get(prev.civId) ?? 0) + 1);
    const rank = getUnitVeterancyRank(prev.xp);
    if (prev.civId === ctx.chosenCivId && rank >= 1) {
      fallenVeterans.push({ unitId: id, place: placeNameAt(ctx, tileUnder(ctx, prev.x, prev.y)), rank });
    }
  }
  mem.units = now;

  // One walk for all civs: neither step below builds, demolishes or captures, so each civ's list stays true.
  const builtByCiv = builtTilesByCiv(ctx.tiles);
  for (const civ of ctx.civs) {
    if (!civ.isAlive) continue;
    const built = builtByCiv.get(civ.id) ?? [];
    stepCivWarEconomy(ctx, civ, lossesByCiv.get(civ.id) ?? 0, built);
    stepWarRepairs(ctx, civ.id, built);
  }

  const chosen = ctx.getCiv(ctx.chosenCivId);
  if (!chosen) {
    ctx.pendingWarNews = undefined;
    mem.siegeFires = [];
    return;
  }
  const enemies = new Set<number>();
  for (const [idStr, rel] of Object.entries(chosen.relations)) {
    const other = ctx.getCiv(Number(idStr));
    if (rel === 'war' && other?.isAlive) enemies.add(other.id);
  }
  let warDeclaredOn: string | undefined;
  for (const id of enemies) {
    if (!mem.enemies.has(id)) warDeclaredOn = ctx.getCiv(id)?.name;
  }
  mem.enemies = enemies;

  ctx.pendingWarNews = {
    warDeclaredOn,
    fallenVeterans,
    weariness: chosen.warEconomy?.weariness ?? 0,
    siegeFires: mem.siegeFires.map((place) => ({ place })),
  };
  mem.siegeFires = [];
}

/** Every civ's built tiles, row-major. */
function builtTilesByCiv(tiles: Tile[][]): Map<number, Tile[]> {
  const out = new Map<number, Tile[]>();
  for (const row of tiles) {
    for (const t of row) {
      if (t.ownerCivId === null || t.structure === 'none') continue;
      const list = out.get(t.ownerCivId);
      if (list) list.push(t);
      else out.set(t.ownerCivId, [t]);
    }
  }
  return out;
}

function stepCivWarEconomy(ctx: WorldContext, civ: Civilization, losses: number, built: readonly Tile[]): void {
  const prev = civ.warEconomy ?? defaultWarEconomy();
  const draw = conscriptDraw(ctx.units, civ.id);
  const workforce = getCivActiveWorkforce(civ);
  const hasMemorial = warMemorialsOf(ctx, civ.id).length > 0;
  civ.warEconomy = {
    weariness: stepWeariness(Number.isFinite(prev.weariness) ? prev.weariness : 0, isCivAtWar(ctx, civ), losses, hasMemorial),
    conscripts: conscriptsTaken(workforce, draw), // workers actually taken, beyond the free garrison
    outputMult: conscriptionOutputMult(workforce, draw),
    armorySupply: computeArmorySupply(ctx.tiles, civ.id, built),
    lossesThisTick: losses,
  };
}

function finiteIn(v: unknown, lo: number, hi: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
}

/** A loaded `warEconomy`, copied and clamped; undefined stays undefined (old save: peace, full output). */
export function normalizeWarEconomy(w: WarEconomyState | undefined): WarEconomyState | undefined {
  if (!w || typeof w !== 'object') return undefined;
  return {
    weariness: finiteIn(w.weariness, 0, 100, 0),
    conscripts: finiteIn(w.conscripts, 0, Number.MAX_SAFE_INTEGER, 0),
    outputMult: finiteIn(w.outputMult, 0.5, 1, 1),
    armorySupply: finiteIn(w.armorySupply, 0, 1, 1),
    lossesThisTick: finiteIn(w.lossesThisTick, 0, Number.MAX_SAFE_INTEGER, 0),
  };
}
