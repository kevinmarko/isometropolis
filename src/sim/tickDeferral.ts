/**
 * Macro-tick deferral while the player is panning or zooming.
 *
 * The macro tick is a burst of work on a big city (the live game spreads it over a few frames, the longest a few
 * tens of ms: `WorldState.stepWorldTickSlice`); running it while the player is scrolling shows as a hitch. While the camera is being driven by the player the tick waits (its time keeps accumulating, nothing is
 * dropped), for at most `maxDeferSec` past the moment it became due so the sim never stalls under continuous
 * panning. Afterwards it catches up one tick per frame. With no camera input this changes nothing.
 */

/** Longest a due macro tick may be held back by camera input, in real seconds. */
export const MAX_TICK_DEFER_SEC = 1.2;
/** How long after the last wheel event the camera still counts as being zoomed by the player. */
export const ZOOM_INTERACTIVE_MS = 180;

/** Normal ceiling of the accumulator: a tick and a half (a long frame never queues more than one extra tick). */
export function normalMacroCap(tickDuration: number): number {
  return tickDuration * 1.5;
}

/** True when a due tick (accum >= tickDuration) should wait this frame because the camera is moving. */
export function shouldDeferMacroTick(interactive: boolean, accum: number, tickDuration: number, maxDeferSec = MAX_TICK_DEFER_SEC): boolean {
  return interactive && accum - tickDuration < maxDeferSec;
}

/**
 * Next accumulator value. Normally clamped to a tick and a half; while the player is moving the camera, or while
 * still working off debt from a deferral, the clamp is raised to the deferral window so no tick time is lost.
 */
export function nextMacroAccum(accum: number, dt: number, tickDuration: number, interactive: boolean, maxDeferSec = MAX_TICK_DEFER_SEC): number {
  const normal = normalMacroCap(tickDuration);
  const allowDebt = interactive || accum > normal;
  const cap = allowDebt ? tickDuration + maxDeferSec + 0.1 : normal;
  return Math.min(accum + dt, Math.max(cap, normal));
}

/** Shadow-map refresh policy for target movement (see Renderer3D.render). */
export const SHADOW_PAN_MIN_FRAMES = 4;
/** While panning, a camera-target move beyond this fraction of the view half-extent refreshes at once. */
export const SHADOW_PAN_FORCE_FRACTION = 0.4;

/**
 * Should camera-target movement alone trigger a shadow refresh? At rest: any move past `eps`. While the camera is
 * driven interactively the refresh is limited to one per `SHADOW_PAN_MIN_FRAMES` frames, unless the target has moved
 * far enough that the stale shadow window would clip the visible edge. The first frame after the pan stops is not
 * interactive, so the final refresh happens there.
 */
export function shadowTargetRefreshDue(
  moved: number,
  eps: number,
  interactive: boolean,
  framesSinceRefresh: number,
  halfExtent: number
): boolean {
  if (!(moved > eps)) return false;
  if (!interactive) return true;
  if (moved > halfExtent * SHADOW_PAN_FORCE_FRACTION) return true;
  return framesSinceRefresh >= SHADOW_PAN_MIN_FRAMES;
}
