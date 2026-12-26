import { getDrawbridgeLiftPhase } from '../../render3d/dynamic/drawbridgeState.ts';
import type { Tile, UnitAgent, WorldContext } from '../../types.ts';
import type { StructureCensus } from '../structureCensus.ts';

/* ---------------------------------------------------------------------------------------------------------------- */
/* Drawbridges: a vessel opens the span it is coming to, and waits short of it until the leaves are up.             */
/* ---------------------------------------------------------------------------------------------------------------- */

/** How close a vessel must be to open a drawbridge tile whatever it is doing, and while it is sailing toward it. */
const BRIDGE_OPEN_R = 1.8;
const CRUISE_OPEN_R = 2.2;
const BRIDGE_APPROACH_R = 3.0;
/** A vessel sailing toward a span that is not up yet stops this far from it (bow about one tile short of the deck). */
const BRIDGE_HOLD_R = 2.2;
/** Closer than this it is already under the deck: never stop it there. */
const BRIDGE_INNER_R = 1.2;
/** A cruise liner is longer than the other vessels, so all three distances start further out. */
const CRUISE_EXTRA_R = 0.2;
/** Lift phase (0 closed, 1 fully open) at which a hull clears the leaves. */
const BRIDGE_RAISED_PHASE = 0.95;
/** With nothing animating the leaves (no 3D view), how long after opening a span counts as raised. */
const BRIDGE_RAISE_SEC = 2.4;
/**
 * No vessel waits longer than this (sim seconds), e.g. if the 3D view stops animating. The leaves can take about 5
 * real seconds (gates, cars driving off, lifting), which is 18 sim seconds at the fastest speed.
 */
export const BRIDGE_HOLD_MAX_SEC = 20;

/** Vessels stopped short of a rising drawbridge this frame. Rebuilt every frame and never saved. */
export const heldAtBridge = new Set<UnitAgent>();

/** Where a vessel was last frame and which way it was sailing. Keyed by the live object, so a load starts fresh. */
interface VesselWake {
  x: number;
  y: number;
  hx: number;
  hy: number;
  step: number;
  sailing: boolean;
  waited: number;
}
const vesselWakes = new WeakMap<UnitAgent, VesselWake>();
/** Seconds each open drawbridge tile has been open. */
const bridgeOpenSec = new WeakMap<Tile, number>();

/**
 * People on foot wait for a raised span, but not for one that has been up this long (sim seconds), e.g. with a ship
 * moored beside it: then they look for another way.
 */
export const UNIT_BRIDGE_WAIT_MAX_SEC = 40;

export function isWorthWaitingFor(t: Tile): boolean {
  return t.structure === 'drawbridge' && (bridgeOpenSec.get(t) ?? 0) < UNIT_BRIDGE_WAIT_MAX_SEC;
}

function isVesselRole(role: UnitAgent['role']): boolean {
  return (
    role === 'ferry' ||
    role === 'cargo_ship' ||
    role === 'cruise_ship' ||
    role === 'water_taxi' ||
    role === 'warship' ||
    role === 'boat'
  );
}

/** Tracks the vessel's heading from the distance it covered since last frame; a vessel we are holding keeps it. */
function trackVessel(u: UnitAgent, wasHeld: boolean): VesselWake {
  let w = vesselWakes.get(u);
  if (!w) {
    w = { x: u.x, y: u.y, hx: 0, hy: 0, step: 0, sailing: false, waited: 0 };
    vesselWakes.set(u, w);
    return w;
  }
  const dx = u.x - w.x;
  const dy = u.y - w.y;
  const d = Math.hypot(dx, dy);
  if (d > 1e-6 && d < 1.5) {
    w.hx = dx / d;
    w.hy = dy / d;
    w.step = d;
    w.sailing = true;
  } else if (!wasHeld) {
    w.sailing = false; // moored, or moved somewhere else outright
  }
  w.x = u.x;
  w.y = u.y;
  return w;
}

/** True when the tile is in front of a sailing vessel, not off to one side. */
function isAhead(u: UnitAgent, w: VesselWake, t: Tile): boolean {
  if (!w.sailing) return false;
  const dx = t.x + 0.5 - u.x;
  const dy = t.y + 0.5 - u.y;
  return dx * w.hx + dy * w.hy > 0 && Math.abs(dx * w.hy - dy * w.hx) <= 1.5;
}

/** Whether the leaves over this open tile are high enough to sail under. */
function isBridgeRaised(t: Tile): boolean {
  const phase = getDrawbridgeLiftPhase(t.x, t.y);
  return phase !== undefined ? phase >= BRIDGE_RAISED_PHASE : (bridgeOpenSec.get(t) ?? 0) >= BRIDGE_RAISE_SEC;
}

/**
 * Opens each drawbridge span a boat-like unit is at or sailing toward, holds vessels short of a span that is not up
 * yet, and closes the flag on tiles that are no longer drawbridges. Walks only the census (every drawbridge, plus
 * tiles left with a stale open flag), not the whole map.
 */
export function updateDrawbridgesRealtime(ctx: WorldContext, census: StructureCensus, dt: number): void {
  const wereHeld = new Set(heldAtBridge);
  heldAtBridge.clear();
  if (census.drawbridges.length === 0 && census.staleOpenBridges.length === 0) return;
  const closeStale = (t: Tile): void => {
    if (t.structure !== 'drawbridge' && t.drawbridgeOpen) {
      t.drawbridgeOpen = false;
      ctx.markTileDirty?.(t.x, t.y);
    }
  };
  const vessels: Array<{ u: UnitAgent; w: VesselWake; extra: number }> = [];
  for (const u of ctx.units) {
    if (u.hp <= 0 || !isVesselRole(u.role)) continue;
    vessels.push({ u, w: trackVessel(u, wereHeld.has(u)), extra: u.role === 'cruise_ship' ? CRUISE_EXTRA_R : 0 });
  }
  const bridges = census.drawbridges.filter((t) => t.structure === 'drawbridge');
  // Every tile of a span opens together: the leaves sit on the middle tiles, which a ship may still be far from.
  const wanted = new Set<Tile>();
  const wantedSpans = new Set<number>();
  for (const t of bridges) {
    const near = vessels.some(({ u, w, extra }) => {
      const d = Math.hypot(u.x - (t.x + 0.5), u.y - (t.y + 0.5));
      return d <= (extra > 0 ? CRUISE_OPEN_R : BRIDGE_OPEN_R) || (d <= BRIDGE_APPROACH_R + extra && isAhead(u, w, t));
    });
    if (!near) continue;
    wanted.add(t);
    if (t.bridgeGroupId !== undefined) wantedSpans.add(t.bridgeGroupId);
  }
  for (const t of census.drawbridges) {
    if (t.structure !== 'drawbridge') {
      closeStale(t);
      continue;
    }
    const nextOpen = wanted.has(t) || (t.bridgeGroupId !== undefined && wantedSpans.has(t.bridgeGroupId));
    if (nextOpen) bridgeOpenSec.set(t, (bridgeOpenSec.get(t) ?? 0) + dt);
    else bridgeOpenSec.delete(t);
    if (t.drawbridgeOpen !== nextOpen) {
      t.drawbridgeOpen = nextOpen;
      ctx.markTileDirty?.(t.x, t.y);
    }
  }
  for (const t of census.staleOpenBridges) closeStale(t);

  for (const { u, w, extra } of vessels) {
    const reach = BRIDGE_HOLD_R + extra + Math.min(w.step, BRIDGE_APPROACH_R - BRIDGE_HOLD_R - 0.05);
    let inBand = false;
    let blocked = false;
    for (const t of bridges) {
      const d = Math.hypot(u.x - (t.x + 0.5), u.y - (t.y + 0.5));
      if (d > reach || d <= BRIDGE_INNER_R + extra || !isAhead(u, w, t)) continue;
      inBand = true;
      if (t.drawbridgeOpen && !isBridgeRaised(t)) blocked = true;
    }
    if (!inBand) w.waited = 0;
    else if (blocked && w.waited < BRIDGE_HOLD_MAX_SEC) {
      w.waited += dt;
      heldAtBridge.add(u);
    }
  }
}
