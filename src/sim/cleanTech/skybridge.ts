/**
 * Skybridges between high-rises (docs/plans/2026-12-19-clean-tech-megaprojects.md). Owned by agent A3.
 *
 * A skybridge is a glass walkway between two high-rise towers 2 to 6 tiles apart across a street. The link lives on
 * `Tile.skybridgeTo` of ONE endpoint's primary tile (saved, key 'sb'): the lower-index tower when its slot is free, else
 * the other one. `skybridgeTo` holds a single target, so a tower can START one bridge of its own and still be the far end
 * of others; the "3 bridges per tower" limit counts both kinds.
 *
 * Rules (`canLinkSkybridge`): both towers are finished, powered, open, owned by the player's city and tier-3
 * (residential or commercial) buildings; they face each other in one row or column; every tile between them is an
 * ordinary street (not an expressway, a rail crossing, water or a tunnel); a tower carries at most 3 bridges; two
 * bridges never share a street tile. A bridge costs 60 gold per tile it spans.
 *
 * Upkeep (`tickSkybridges`, macro tick, `ctx.totalTicks` only): it visits the linked pairs, not the map. A link is
 * dropped when a tower is gone, rebuilt as something else, closed down for 48 ticks, or the street below stops being a
 * plain street. Linked lots gain +4 land value (see `bumpLandValue`) and the pair counts as walkable-adjacent in the
 * pedestrian network (`pedestrianNet.setSkybridgeWalkLinks`).
 *
 * The roads under a bridge are never touched: a road keeps the type it was built as.
 */
import type { Civilization, Tile, WorldContext } from '../../types.ts';
import { MAP_SIZE } from '../../types.ts';
import { getMultiTileSize, getStructureDensityTier, getStructureZoneCategory, isMultiTilePrimary } from '../constants.ts';
import { setSkybridgeWalkLinks } from '../pedestrianNet.ts';
import { isAbandonedLook, isVacant } from '../vacancy.ts';

export interface SkybridgeLink {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  axis: 'NS' | 'EW';
  span: number;
}

export type SkybridgeCheck = { ok: true; span: number; cost: number } | { ok: false; reason: string };

/** `checkLink`'s answer: the public check plus the tile that will hold the link. */
type LinkPlan = { ok: true; span: number; cost: number; holder: number; partner: number } | { ok: false; reason: string };

export const SKYBRIDGE_COST_PER_TILE = 60;
export const SKYBRIDGE_MIN_SPAN = 2;
export const SKYBRIDGE_MAX_SPAN = 6;
export const SKYBRIDGE_MAX_PER_TOWER = 3;
/** A linked tower that stays closed or cut off this many `ctx.totalTicks` takes its bridges down. */
export const SKYBRIDGE_ABANDON_TICKS = 48;
export const SKYBRIDGE_LAND_VALUE_BONUS = 4;

/** Rows of the map the backstop scan looks at per macro tick (a full pass every 32 ticks). */
const BACKSTOP_ROWS = 8;

/* ------------------------------------------------------------------------------------------ */
/* Geometry: shared by the rules, the upkeep and the renderer, so all three agree on the span   */
/* ------------------------------------------------------------------------------------------ */

/** A building's footprint (inclusive tile rectangle) and its primary tile. */
export interface SkybridgeFootprint {
  px: number;
  py: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type SkybridgeGeometry =
  | {
      ok: true;
      /** EW: the bridge runs along +x on row `line`. NS: it runs along +y on column `line`. */
      axis: 'NS' | 'EW';
      line: number;
      /** First and last street tile under the bridge, along the axis (x for EW, y for NS). */
      from: number;
      to: number;
      /** Street tiles under the bridge (`to - from + 1`); may be outside 2..6, `canLinkSkybridge` judges that. */
      span: number;
      a: SkybridgeFootprint;
      b: SkybridgeFootprint;
      /** Why a tile under the bridge is not a plain street (null when all are). */
      gapReason: string | null;
    }
  | { ok: false; reason: string };

const NOT_STREET = 'A skybridge can only cross a street. Build a road between the two towers first.';
const OPEN_WATER = 'A skybridge cannot cross open water. Pick two towers on either side of an ordinary street.';
const EXPRESSWAY = 'A skybridge cannot cross an expressway. Pick two towers on either side of an ordinary street.';
const RAIL_CROSSING = 'A skybridge cannot cross a railway. Pick two towers on either side of an ordinary street.';
const NOT_SURFACE = 'A skybridge needs a street at ground level underneath it, not a tunnel or an elevated road.';

/** The footprint of the building on tile (x, y) (any of its tiles), or null off the map. */
export function skybridgeFootprintAt(tiles: Tile[][], x: number, y: number): SkybridgeFootprint | null {
  const t = tiles[y]?.[x];
  if (!t) return null;
  const o = t.multiTileOrigin;
  if (!o) return { px: x, py: y, x0: x, y0: y, x1: x, y1: y };
  const { w, h } = getMultiTileSize(t);
  return { px: o.x, py: o.y, x0: o.x, y0: o.y, x1: o.x + w - 1, y1: o.y + h - 1 };
}

function streetBlock(t: Tile | undefined): string | null {
  if (!t) return NOT_STREET;
  if (t.structure !== 'road') return t.terrain === 'water' || t.terrain === 'deep_water' ? OPEN_WATER : NOT_STREET;
  if (t.hasOverpass || t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated') return EXPRESSWAY;
  if (t.hasRailCrossing) return RAIL_CROSSING;
  if (t.elevatedDeck || t.isTunnel || t.tunnelTube) return NOT_SURFACE;
  return null;
}

function gapBlock(tiles: Tile[][], axis: 'NS' | 'EW', line: number, from: number, to: number): string | null {
  for (let k = from; k <= to; k++) {
    const r = streetBlock(axis === 'EW' ? tiles[line]?.[k] : tiles[k]?.[line]);
    if (r) return r;
  }
  return null;
}

/**
 * Works out where a bridge between the buildings at `a` and `b` (any tile of each) would run. Pure and deterministic:
 * the sim and the 3D chunk build both call it, so they always agree. When the facing sides overlap in several rows (two
 * large buildings), the lowest row whose street tiles are all plain streets is used, else the lowest row.
 */
export function resolveSkybridgeGeometry(
  tiles: Tile[][],
  a: { x: number; y: number },
  b: { x: number; y: number }
): SkybridgeGeometry {
  const fa = skybridgeFootprintAt(tiles, a.x, a.y);
  const fb = skybridgeFootprintAt(tiles, b.x, b.y);
  if (!fa || !fb) return { ok: false, reason: 'Pick two towers on the map.' };
  if (fa.px === fb.px && fa.py === fb.py) return { ok: false, reason: 'Pick two different towers.' };
  const xOver = fa.x0 <= fb.x1 && fb.x0 <= fa.x1;
  const yOver = fa.y0 <= fb.y1 && fb.y0 <= fa.y1;
  if (xOver && yOver) return { ok: false, reason: 'Pick two different towers.' };
  if (!xOver && !yOver) {
    return {
      ok: false,
      reason: 'A skybridge runs straight across a street. Pick two towers in the same row or column, facing each other.',
    };
  }
  const axis: 'NS' | 'EW' = yOver ? 'EW' : 'NS';
  const first = axis === 'EW' ? (fa.x1 < fb.x0 ? fa : fb) : fa.y1 < fb.y0 ? fa : fb;
  const second = first === fa ? fb : fa;
  const from = (axis === 'EW' ? first.x1 : first.y1) + 1;
  const to = (axis === 'EW' ? second.x0 : second.y0) - 1;
  const span = to - from + 1;
  const lo = axis === 'EW' ? Math.max(fa.y0, fb.y0) : Math.max(fa.x0, fb.x0);
  const hi = axis === 'EW' ? Math.min(fa.y1, fb.y1) : Math.min(fa.x1, fb.x1);
  let line = lo;
  let gapReason: string | null = null;
  if (span >= 1 && span <= SKYBRIDGE_MAX_SPAN) {
    let found = false;
    for (let ln = lo; ln <= hi && ln < lo + 8; ln++) {
      const r = gapBlock(tiles, axis, ln, from, to);
      if (r === null) {
        line = ln;
        found = true;
        break;
      }
      if (ln === lo) gapReason = r;
    }
    if (found) gapReason = null;
  }
  return { ok: true, axis, line, from, to, span, a: fa, b: fb, gapReason };
}

function gapIndices(g: Extract<SkybridgeGeometry, { ok: true }>): number[] {
  const out: number[] = [];
  for (let k = g.from; k <= g.to; k++) out.push(g.axis === 'EW' ? g.line * MAP_SIZE + k : k * MAP_SIZE + g.line);
  return out;
}

/* ------------------------------------------------------------------------------------------ */
/* Link registry: which tiles hold a link, so nothing scans the whole map every tick           */
/* ------------------------------------------------------------------------------------------ */

interface Registry {
  /** Tile indices (y * MAP_SIZE + x) whose tile carries `skybridgeTo`. Validated on every use. */
  owners: Set<number>;
  /** Next row of the backstop scan, which adopts a link the registry has not seen (undo, a direct assignment). */
  scanRow: number;
  /** Tile index of a tower that looks abandoned (but has no `vacantSince`) to the `ctx.totalTicks` it was first seen. */
  badSince: Map<number, number>;
}

/** Keyed by the `tiles` array: a load or an undo swaps the array, which starts a fresh registry. */
const registries = new WeakMap<Tile[][], Registry>();
/** The land value last written to a tile by the bonus, so the same bonus is never added twice to one value. */
const landValueGuard = new WeakMap<Tile, number>();

function registryFor(ctx: WorldContext): Registry {
  let reg = registries.get(ctx.tiles);
  if (!reg) {
    reg = { owners: new Set<number>(), scanRow: 0, badSince: new Map<number, number>() };
    registries.set(ctx.tiles, reg);
    for (let y = 0; y < ctx.tiles.length; y++) {
      const row = ctx.tiles[y];
      for (let x = 0; x < row.length; x++) if (row[x].skybridgeTo !== undefined) reg.owners.add(y * MAP_SIZE + x);
    }
  }
  return reg;
}

function tileAtIdx(ctx: WorldContext, idx: number): Tile | undefined {
  return ctx.tiles[(idx / MAP_SIZE) | 0]?.[idx % MAP_SIZE];
}

function linkOwners(ctx: WorldContext, reg: Registry): number[] {
  const out: number[] = [];
  for (const oi of reg.owners) {
    if (tileAtIdx(ctx, oi)?.skybridgeTo === undefined) reg.owners.delete(oi);
    else out.push(oi);
  }
  return out.sort((p, q) => p - q);
}

function syncWalkLinks(ctx: WorldContext, reg: Registry): void {
  const pairs: number[] = [];
  for (const oi of reg.owners) {
    const to = tileAtIdx(ctx, oi)?.skybridgeTo;
    if (to) pairs.push(oi, to.y * MAP_SIZE + to.x);
  }
  setSkybridgeWalkLinks(ctx.tiles, pairs);
}

function dropLink(ctx: WorldContext, reg: Registry, oi: number): void {
  const o = tileAtIdx(ctx, oi);
  const to = o?.skybridgeTo;
  reg.owners.delete(oi);
  if (o) o.skybridgeTo = undefined;
  // both towers are marked: the owner's chunk redraws without the span, the partner's is checked too
  ctx.markTileDirty?.(oi % MAP_SIZE, (oi / MAP_SIZE) | 0);
  if (to) ctx.markTileDirty?.(to.x, to.y);
}

/* ------------------------------------------------------------------------------------------ */
/* Rules                                                                                       */
/* ------------------------------------------------------------------------------------------ */

/** Tier-3 residential or commercial buildings: apartment blocks, office towers, department stores, data centres... */
function isTowerStructure(t: Tile): boolean {
  return getStructureDensityTier(t.structure) === 3 && getStructureZoneCategory(t.structure) !== 'industrial';
}

function towerProblem(t: Tile | undefined, civId: number): string | null {
  if (!t || !isTowerStructure(t)) {
    return 'Skybridges link two high-rise towers (apartment blocks and office towers). Pick a tall tower.';
  }
  if (t.ownerCivId !== civId) return 'You can only link towers that belong to your own city.';
  if (t.buildProgress < 100) return 'That tower is still being built. Wait until it is finished.';
  if (isVacant(t)) return 'That tower has closed down. Wait for it to reopen before linking it.';
  if (t.powered === false || t.missingUtility === 'power') return 'That tower has no power. Connect it to the grid first.';
  if (isAbandonedLook(t)) return 'That tower looks abandoned. Reconnect it to a road and to jobs first.';
  return null;
}

function bridgeCount(ctx: WorldContext, reg: Registry, primaryIdx: number): number {
  let n = 0;
  for (const oi of reg.owners) {
    const to = tileAtIdx(ctx, oi)?.skybridgeTo;
    if (!to) continue;
    if (oi === primaryIdx || to.y * MAP_SIZE + to.x === primaryIdx) n++;
  }
  return n;
}

function checkLink(
  ctx: WorldContext,
  civId: number,
  gold: number | null,
  a: { x: number; y: number },
  b: { x: number; y: number }
): LinkPlan {
  const no = (reason: string): LinkPlan => ({ ok: false, reason });
  const reg = registryFor(ctx);
  const g = resolveSkybridgeGeometry(ctx.tiles, a, b);
  if (!g.ok) return no(g.reason);
  const ta = ctx.tiles[g.a.py][g.a.px];
  const tb = ctx.tiles[g.b.py][g.b.px];
  const pa = towerProblem(ta, civId);
  if (pa) return no(pa);
  const pb = towerProblem(tb, civId);
  if (pb) return no(pb);
  if (g.span < SKYBRIDGE_MIN_SPAN) {
    return no(`Those towers are too close. A skybridge needs ${SKYBRIDGE_MIN_SPAN} to ${SKYBRIDGE_MAX_SPAN} street tiles between them.`);
  }
  if (g.span > SKYBRIDGE_MAX_SPAN) {
    return no(`Those towers are too far apart. A skybridge can span at most ${SKYBRIDGE_MAX_SPAN} tiles.`);
  }
  if (g.gapReason) return no(g.gapReason);

  const ia = g.a.py * MAP_SIZE + g.a.px;
  const ib = g.b.py * MAP_SIZE + g.b.px;
  const [lowIdx, highIdx] = ia < ib ? [ia, ib] : [ib, ia];
  const low = tileAtIdx(ctx, lowIdx);
  const high = tileAtIdx(ctx, highIdx);
  const pointsAt = (t: Tile | undefined, idx: number): boolean => !!t?.skybridgeTo && t.skybridgeTo.y * MAP_SIZE + t.skybridgeTo.x === idx;
  if (pointsAt(low, highIdx) || pointsAt(high, lowIdx)) return no('Those two towers are already linked.');
  if (bridgeCount(ctx, reg, ia) >= SKYBRIDGE_MAX_PER_TOWER || bridgeCount(ctx, reg, ib) >= SKYBRIDGE_MAX_PER_TOWER) {
    return no(`A tower can carry at most ${SKYBRIDGE_MAX_PER_TOWER} skybridges.`);
  }
  // `skybridgeTo` holds one target: the lower-index tower keeps the link when it is free, else the other one does
  const holder = !low?.skybridgeTo ? lowIdx : !high?.skybridgeTo ? highIdx : -1;
  if (holder < 0) {
    return no('Both towers already start a skybridge of their own. Take one down first, or link to a different tower.');
  }
  if (reg.owners.size > 0) {
    const mine = new Set(gapIndices(g));
    for (const oi of linkOwners(ctx, reg)) {
      const o = tileAtIdx(ctx, oi);
      if (!o?.skybridgeTo) continue;
      const other = resolveSkybridgeGeometry(ctx.tiles, o, o.skybridgeTo);
      if (!other.ok) continue;
      for (const k of gapIndices(other)) {
        if (mine.has(k)) return no('That skybridge would cross another one. Pick a different street.');
      }
    }
  }

  const cost = g.span * SKYBRIDGE_COST_PER_TILE;
  if (!ctx.infiniteMana && (gold ?? 0) < cost) {
    return no(`A ${g.span}-tile skybridge costs ${cost} gold, and the treasury has ${Math.floor(gold ?? 0)}.`);
  }
  return { ok: true, span: g.span, cost, holder, partner: holder === lowIdx ? highIdx : lowIdx };
}

/** Can the building on `at` be the first end of a skybridge? The tool asks this on its first click and while hovering. */
export function canStartSkybridge(
  ctx: WorldContext,
  civId: number,
  at: { x: number; y: number }
): { ok: true } | { ok: false; reason: string } {
  const fp = skybridgeFootprintAt(ctx.tiles, at.x, at.y);
  if (!fp) return { ok: false, reason: 'Pick a tower on the map.' };
  const problem = towerProblem(ctx.tiles[fp.py][fp.px], civId);
  if (problem) return { ok: false, reason: problem };
  if (bridgeCount(ctx, registryFor(ctx), fp.py * MAP_SIZE + fp.px) >= SKYBRIDGE_MAX_PER_TOWER) {
    return { ok: false, reason: `A tower can carry at most ${SKYBRIDGE_MAX_PER_TOWER} skybridges.` };
  }
  return { ok: true };
}

export function canLinkSkybridge(
  ctx: WorldContext,
  civId: number,
  a: { x: number; y: number },
  b: { x: number; y: number }
): SkybridgeCheck {
  const civ = ctx.civs.find((c) => c.id === civId);
  const plan = checkLink(ctx, civId, civ ? civ.gold : null, a, b);
  return plan.ok ? { ok: true, span: plan.span, cost: plan.cost } : plan;
}

export function linkSkybridge(
  ctx: WorldContext,
  civ: Civilization,
  a: { x: number; y: number },
  b: { x: number; y: number }
): boolean {
  const chk = checkLink(ctx, civ.id, civ.gold, a, b);
  if (!chk.ok) return false;
  const ownerIdx = chk.holder;
  const partnerIdx = chk.partner;
  const owner = tileAtIdx(ctx, ownerIdx);
  if (!owner) return false;
  const reg = registryFor(ctx);
  if (!ctx.infiniteMana) civ.gold -= chk.cost;
  owner.skybridgeTo = { x: partnerIdx % MAP_SIZE, y: (partnerIdx / MAP_SIZE) | 0 };
  reg.owners.add(ownerIdx);
  // both towers are marked so both chunks are checked; the owner's tile signature carries `skybridgeTo`, so its chunk
  // redraws with the span (the span is part of the owner tower's mesh)
  ctx.markTileDirty?.(ownerIdx % MAP_SIZE, (ownerIdx / MAP_SIZE) | 0);
  ctx.markTileDirty?.(partnerIdx % MAP_SIZE, (partnerIdx / MAP_SIZE) | 0);
  syncWalkLinks(ctx, reg);
  return true;
}

/* ------------------------------------------------------------------------------------------ */
/* Removal and upkeep                                                                          */
/* ------------------------------------------------------------------------------------------ */

function inFootprint(fp: SkybridgeFootprint | null, x: number, y: number): boolean {
  return fp !== null && x >= fp.x0 && x <= fp.x1 && y >= fp.y0 && y <= fp.y1;
}

/** True when (x, y) is an endpoint footprint tile or an under-span tile of an active skybridge. */
export function hasSkybridgeAt(ctx: WorldContext, x: number, y: number): boolean {
  const reg = registryFor(ctx);
  if (reg.owners.size === 0) return false;
  for (const oi of linkOwners(ctx, reg)) {
    const o = tileAtIdx(ctx, oi);
    const to = o?.skybridgeTo;
    if (!o || !to) continue;
    const ox = oi % MAP_SIZE;
    const oy = (oi / MAP_SIZE) | 0;
    if ((ox === x && oy === y) || (to.x === x && to.y === y)) return true;
    if (inFootprint(skybridgeFootprintAt(ctx.tiles, ox, oy), x, y) || inFootprint(skybridgeFootprintAt(ctx.tiles, to.x, to.y), x, y)) {
      return true;
    }
    const g = resolveSkybridgeGeometry(ctx.tiles, { x: ox, y: oy }, to);
    if (g.ok) {
      const gx = g.axis === 'EW' ? x : y;
      const gl = g.axis === 'EW' ? y : x;
      if (gl === g.line && gx >= g.from && gx <= g.to) return true;
    }
  }
  return false;
}

/** Drops every skybridge that starts, ends, or spans across (x, y). Returns gold refunded when `opts.salvageRefund` is set. */
export function removeSkybridgesAt(ctx: WorldContext, x: number, y: number, opts?: { salvageRefund?: boolean }): number {
  const reg = registryFor(ctx);
  if (reg.owners.size === 0) return 0;
  let changed = false;
  let refunded = 0;
  for (const oi of linkOwners(ctx, reg)) {
    const o = tileAtIdx(ctx, oi);
    const to = o?.skybridgeTo;
    if (!o || !to) continue;
    const ox = oi % MAP_SIZE;
    const oy = (oi / MAP_SIZE) | 0;
    let hit = (ox === x && oy === y) || (to.x === x && to.y === y);
    let spanForRefund = 0;
    const g = resolveSkybridgeGeometry(ctx.tiles, { x: ox, y: oy }, to);
    if (g.ok) spanForRefund = g.span;
    if (!hit) {
      // any cell of a larger tower, or a street tile under the bridge
      hit = inFootprint(skybridgeFootprintAt(ctx.tiles, ox, oy), x, y) || inFootprint(skybridgeFootprintAt(ctx.tiles, to.x, to.y), x, y);
    }
    if (!hit && g.ok) {
      const gx = g.axis === 'EW' ? x : y;
      const gl = g.axis === 'EW' ? y : x;
      hit = gl === g.line && gx >= g.from && gx <= g.to;
    }
    if (hit) {
      if (opts?.salvageRefund && !ctx.infiniteMana && spanForRefund > 0 && o.ownerCivId !== null) {
        const civ = ctx.civs.find((c) => c.id === o.ownerCivId);
        if (civ) {
          const amt = Math.round(spanForRefund * SKYBRIDGE_COST_PER_TILE * 0.5);
          civ.gold += amt;
          refunded += amt;
        }
      }
      dropLink(ctx, reg, oi);
      changed = true;
    }
  }
  if (changed) syncWalkLinks(ctx, reg);
  return refunded;
}

/** Every link that is still standing, lowest owner tile first. Dangling entries (a tower or street gone) are left out. */
export function skybridgeLinks(ctx: WorldContext): SkybridgeLink[] {
  const reg = registryFor(ctx);
  const out: SkybridgeLink[] = [];
  for (const oi of linkOwners(ctx, reg)) {
    const o = tileAtIdx(ctx, oi);
    if (!o?.skybridgeTo) continue;
    if (structuralProblem(ctx, oi, o) !== null) continue;
    const g = resolveSkybridgeGeometry(ctx.tiles, { x: oi % MAP_SIZE, y: (oi / MAP_SIZE) | 0 }, o.skybridgeTo);
    if (!g.ok) continue;
    out.push({ ax: g.a.px, ay: g.a.py, bx: g.b.px, by: g.b.py, axis: g.axis, span: g.span });
  }
  return out;
}

/** Why the link held by tile `oi` can no longer stand, ignoring how long a tower has been closed; null when it is fine. */
function structuralProblem(ctx: WorldContext, oi: number, o: Tile): string | null {
  const to = o.skybridgeTo;
  if (!to) return 'gone';
  const p = ctx.tiles[to.y]?.[to.x];
  if (!p) return 'gone';
  const ox = oi % MAP_SIZE;
  const oy = (oi / MAP_SIZE) | 0;
  if (ox === to.x && oy === to.y) return 'gone';
  for (const t of [o, p]) {
    if (!isMultiTilePrimary(t) || !isTowerStructure(t) || t.buildProgress < 100) return 'tower gone';
  }
  if (o.ownerCivId === null || o.ownerCivId !== p.ownerCivId) return 'owner changed';
  const g = resolveSkybridgeGeometry(ctx.tiles, { x: ox, y: oy }, to);
  if (!g.ok || g.span < SKYBRIDGE_MIN_SPAN || g.span > SKYBRIDGE_MAX_SPAN || g.gapReason) return 'street changed';
  return null;
}

/** True once the tower at `idx` has been closed or cut off for `SKYBRIDGE_ABANDON_TICKS`. */
function abandonedLongEnough(ctx: WorldContext, reg: Registry, idx: number, t: Tile): boolean {
  if (t.vacantSince !== undefined) return ctx.totalTicks - t.vacantSince >= SKYBRIDGE_ABANDON_TICKS;
  if (!isAbandonedLook(t)) {
    reg.badSince.delete(idx);
    return false;
  }
  const since = reg.badSince.get(idx);
  if (since === undefined) {
    // not saved: a reload restarts this clock, which only ever delays a drop
    reg.badSince.set(idx, ctx.totalTicks);
    return false;
  }
  return ctx.totalTicks - since >= SKYBRIDGE_ABANDON_TICKS;
}

/**
 * +4 land value on every cell of a linked lot, capped at 100. `evaluateCitySystems` recomputes `landValue` from scratch
 * each macro tick before this runs, so the bonus is added to the fresh value; the guard remembers the value this
 * function wrote so a tick that did not recompute never adds it a second time.
 */
function bumpLandValue(tiles: Tile[][], fp: SkybridgeFootprint): void {
  for (let y = fp.y0; y <= fp.y1; y++) {
    for (let x = fp.x0; x <= fp.x1; x++) {
      const t = tiles[y]?.[x];
      if (!t) continue;
      if (landValueGuard.get(t) === t.landValue) continue;
      const next = Math.min(100, (t.landValue ?? 0) + SKYBRIDGE_LAND_VALUE_BONUS);
      t.landValue = next;
      landValueGuard.set(t, next);
    }
  }
}

/** Macro-tick upkeep: drops dangling links and applies the land-value and foot-traffic bonus. */
export function tickSkybridges(ctx: WorldContext): void {
  const reg = registryFor(ctx);
  // backstop: adopt a link the registry has not seen (an undo that restored one, a tile assigned directly)
  for (let r = 0; r < BACKSTOP_ROWS; r++) {
    const y = (reg.scanRow + r) % MAP_SIZE;
    const row = ctx.tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) if (row[x].skybridgeTo !== undefined) reg.owners.add(y * MAP_SIZE + x);
  }
  reg.scanRow = (reg.scanRow + BACKSTOP_ROWS) % MAP_SIZE;
  if (reg.owners.size === 0) {
    if (reg.badSince.size > 0) reg.badSince.clear();
    return;
  }
  const live = new Set<number>();
  let changed = false;
  for (const oi of linkOwners(ctx, reg)) {
    const o = tileAtIdx(ctx, oi);
    const to = o?.skybridgeTo;
    if (!o || !to) continue;
    const pi = to.y * MAP_SIZE + to.x;
    const p = tileAtIdx(ctx, pi);
    let drop = structuralProblem(ctx, oi, o) !== null || !p;
    if (!drop && p) drop = abandonedLongEnough(ctx, reg, oi, o) || abandonedLongEnough(ctx, reg, pi, p);
    if (drop || !p) {
      dropLink(ctx, reg, oi);
      changed = true;
      continue;
    }
    live.add(oi);
    live.add(pi);
    const g = resolveSkybridgeGeometry(ctx.tiles, { x: oi % MAP_SIZE, y: (oi / MAP_SIZE) | 0 }, to);
    if (g.ok) {
      bumpLandValue(ctx.tiles, g.a);
      bumpLandValue(ctx.tiles, g.b);
    }
  }
  for (const k of [...reg.badSince.keys()]) if (!live.has(k)) reg.badSince.delete(k);
  if (changed || reg.owners.size > 0) syncWalkLinks(ctx, reg);
}
