import {
  type CardinalDir8,
  type Coord,
  type ParkCapStyle,
  type Tile,
} from '../types.ts';
import { TOOL_DEFS, getEffectiveRoadStyle, isMegaWonder } from './constants.ts';
import { cemeteryKeepReason } from './deathcare.ts';
import { partnerOffsetFor } from './highwayBuild.ts';
import { isNavigableWater } from './maritime.ts';
import { stepToCardinalDir8 } from './roadPlanner.ts';

export interface ExplicitTunnelPlan {
  valid: boolean;
  kind: 'road' | 'rail';
  axis: 'NS' | 'EW';
  boreKind: 'mountain' | 'underwater';
  entry: Coord;
  exit: Coord;
  interior: Coord[];
  cost: { wood: number; stone: number; gold: number };
  reason?: string;
}

export interface SunkenHighwayPlan {
  valid: boolean;
  tiles: Array<{ coord: Coord; roadDir: CardinalDir8 }>;
  cost: { wood: number; stone: number; gold: number };
  reason?: string;
}

function isDryPortalSite(tiles: Tile[][], t: Tile | undefined, civId: number): { ok: boolean; reason?: string } {
  if (!t) return { ok: false, reason: 'Portal tile is off the map.' };
  if (t.terrain === 'lava' || t.elevation <= 0 || isNavigableWater(t)) {
    return { ok: false, reason: 'Tunnel portals must stand on dry land.' };
  }
  if (t.ownerCivId !== null && t.ownerCivId !== civId) {
    return { ok: false, reason: "Portal site belongs to another realm." };
  }
  if (t.tunnelTube || t.isTunnel) {
    return { ok: false, reason: 'Another tunnel mouth already occupies this tile.' };
  }
  // A portal clears its tile, so it may not open on burials or a Memorial Park.
  const kept = cemeteryKeepReason(tiles, t);
  if (kept) return { ok: false, reason: kept };
  if (t.historic ||t.structure === 'town_hall' || t.structure === 'wonder' || isMegaWonder(t.structure)) {
    return { ok: false, reason: 'Cannot place a tunnel mouth on a landmark.' };
  }
  if (t.elevatedDeck) {
    return { ok: false, reason: 'Elevated deck blocks the tunnel portal.' };
  }
  return { ok: true };
}

/**
 * Plans an explicit straight road or rail tunnel bore between `start` and `end`.
 * Supports mountain/hillside bores, underwater bores beneath rivers/deep water/canals (keeping ships navigable),
 * and cut-and-cover bores beneath dense city blocks (keeping surface structures intact).
 */
export function planExplicitTunnelBore(
  tiles: Tile[][],
  civId: number,
  kind: 'road' | 'rail',
  start: Coord,
  end: Coord
): ExplicitTunnelPlan {
  const fail = (reason: string): ExplicitTunnelPlan => ({
    valid: false,
    kind,
    axis: 'EW',
    boreKind: 'mountain',
    entry: { ...start },
    exit: { ...end },
    interior: [],
    cost: { wood: 0, stone: 0, gold: 0 },
    reason,
  });

  if (start.x !== end.x && start.y !== end.y) {
    return fail('Tunnels must be bored in a straight N-S or E-W line.');
  }
  const len = Math.abs(end.x - start.x) + Math.abs(end.y - start.y) + 1;
  if (len < 3) {
    return fail('Drag at least 3 tiles (entry portal, bore interior, exit portal).');
  }
  if (len > 28) {
    return fail(`Tunnel bore cannot exceed 28 tiles (dragged ${len}).`);
  }

  const axis: 'NS' | 'EW' = start.y !== end.y ? 'NS' : 'EW';
  const stepX = Math.sign(end.x - start.x);
  const stepY = Math.sign(end.y - start.y);

  const entryTile = tiles[start.y]?.[start.x];
  const exitTile = tiles[end.y]?.[end.x];
  const entryCheck = isDryPortalSite(tiles, entryTile, civId);
  if (!entryCheck.ok) return fail(entryCheck.reason!);
  const exitCheck = isDryPortalSite(tiles, exitTile, civId);
  if (!exitCheck.ok) return fail(exitCheck.reason!);

  const interior: Coord[] = [];
  let hasWater = false;
  let hasHighGround = false;

  for (let i = 1; i < len - 1; i++) {
    const cx = start.x + stepX * i;
    const cy = start.y + stepY * i;
    const ct = tiles[cy]?.[cx];
    if (!ct) return fail('Tunnel leaves the map.');
    if (ct.terrain === 'lava') return fail('Cannot bore a tunnel through molten lava.');
    if (ct.tunnelTube || ct.isTunnel) {
      return fail(`Existing tunnel at (${cx}, ${cy}) blocks this bore.`);
    }
    if (ct.elevation === 0 || isNavigableWater(ct) || ct.structure === 'canal' || ct.structure === 'canal_footbridge') {
      hasWater = true;
    }
    if (ct.elevation >= 2) {
      hasHighGround = true;
    }
    interior.push({ x: cx, y: cy });
  }

  const boreKind: 'mountain' | 'underwater' = hasWater && !hasHighGround ? 'underwater' : hasWater ? 'underwater' : 'mountain';
  const def = TOOL_DEFS[kind === 'rail' ? 'civ_rail_tunnel' : 'civ_road_tunnel'];
  const waterMult = boreKind === 'underwater' ? 1.5 : 1.0;

  return {
    valid: true,
    kind,
    axis,
    boreKind,
    entry: { ...start },
    exit: { ...end },
    interior,
    cost: {
      wood: Math.round(len * def.woodCost),
      stone: Math.round(len * def.stoneCost * waterMult),
      gold: Math.round(len * def.goldCost * waterMult),
    },
  };
}

function canSunkenTileBePlaced(t: Tile | undefined, civId: number): boolean {
  if (!t || t.terrain === 'lava' || t.elevation <= 0 || t.elevation >= 3) return false;
  if (t.ownerCivId !== null && t.ownerCivId !== civId && t.structure !== 'none') return false;
  if (t.historic || t.structure === 'town_hall' || t.structure === 'wonder' || isMegaWonder(t.structure)) return false;
  if (t.sunkenHighway || t.elevatedDeck || t.tunnelTube || t.isTunnel) return false;
  return true;
}

/**
 * Plans a 2-wide twin sunken expressway corridor (or single-tile carriageway if partner is constrained).
 */
export function planSunkenHighwayDrag(
  tiles: Tile[][],
  civId: number,
  coords: readonly Coord[]
): SunkenHighwayPlan {
  if (coords.length === 0) {
    return { valid: false, tiles: [], cost: { wood: 0, stone: 0, gold: 0 }, reason: 'Select tiles for the sunken highway.' };
  }
  const planned = new Map<string, { coord: Coord; roadDir: CardinalDir8 }>();
  let blockedReason: string | undefined;

  for (let i = 0; i < coords.length; i++) {
    const c = coords[i];
    const next = coords[i + 1];
    const prev = coords[i - 1];
    const roadDir: CardinalDir8 = next
      ? stepToCardinalDir8(next.x - c.x, next.y - c.y)
      : prev
        ? stepToCardinalDir8(c.x - prev.x, c.y - prev.y)
        : 2;
    const tA = tiles[c.y]?.[c.x];
    const kept = cemeteryKeepReason(tiles, tA);
    if (kept || !canSunkenTileBePlaced(tA, civId)) {
      blockedReason ??= kept ?? `Blocked at (${c.x}, ${c.y}) — sunken highways require dry level land (elev 1–2).`;
      continue;
    }
    const keyA = `${c.x},${c.y}`;
    if (!planned.has(keyA)) {
      planned.set(keyA, { coord: { x: c.x, y: c.y }, roadDir });
    }
    // Add twin opposite-direction lane beside `c` when buildable
    const pOff = partnerOffsetFor(roadDir);
    const px = c.x + pOff.x;
    const py = c.y + pOff.y;
    const tB = tiles[py]?.[px];
    if (canSunkenTileBePlaced(tB, civId) && !cemeteryKeepReason(tiles, tB)) {
      const oppDir = ((roadDir + 4) % 8) as CardinalDir8;
      const keyB = `${px},${py}`;
      if (!planned.has(keyB)) {
        planned.set(keyB, { coord: { x: px, y: py }, roadDir: oppDir });
      }
    }
  }

  const list = Array.from(planned.values());
  if (list.length === 0) {
    return {
      valid: false,
      tiles: [],
      cost: { wood: 0, stone: 0, gold: 0 },
      reason: blockedReason ?? 'No valid tiles for sunken highway.',
    };
  }
  const def = TOOL_DEFS.civ_sunken_highway;
  return {
    valid: true,
    tiles: list,
    cost: {
      wood: list.length * def.woodCost,
      stone: list.length * def.stoneCost,
      gold: list.length * def.goldCost,
    },
  };
}

export interface ParkCapCheckResult {
  ok: boolean;
  needsExcavate: boolean;
  reason?: string;
}

/**
 * Big Dig Park Caps snap onto BOTH already-sunken highways (`t.sunkenHighway`) AND surface highways
 * (`t.structure === 'road' && getEffectiveRoadStyle(t) === 'highway'`, auto-depressing + capping in one step).
 */
export function canApplyParkCap(
  t: Tile | undefined,
  civId: number,
  targetStyle: ParkCapStyle
): ParkCapCheckResult {
  if (!t) return { ok: false, needsExcavate: false, reason: 'Off map.' };
  if (t.ownerCivId !== null && t.ownerCivId !== civId) {
    return { ok: false, needsExcavate: false, reason: 'Belongs to another realm.' };
  }
  if (t.structure !== 'road' || t.elevation <= 0 || t.isTunnel || t.tunnelTube || t.hasOverpass || t.elevatedDeck) {
    return {
      ok: false,
      needsExcavate: false,
      reason: 'Park Caps snap onto sunken or surface expressway highways.',
    };
  }
  if (t.sunkenHighway) {
    if (t.parkCapStyle === targetStyle) {
      return { ok: false, needsExcavate: false, reason: 'Already capped with this park style.' };
    }
    return { ok: true, needsExcavate: false };
  }
  if (getEffectiveRoadStyle(t) === 'highway') {
    return { ok: true, needsExcavate: true };
  }
  return {
    ok: false,
    needsExcavate: false,
    reason: 'Park Caps require a sunken or surface highway tile.',
  };
}
