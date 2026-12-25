/**
 * The camera of the Coaster Designer's preview, and the few other rules of that dialog that need no DOM.
 */
import type { CustomCoasterArchetype } from '../types.ts';

export interface OrbitView {
  /** Turn around the lot, radians. */
  yaw: number;
  /** Tilt: 0 looks along the ground, a right angle looks straight down. Radians. */
  pitch: number;
}

export const DEFAULT_ORBIT: OrbitView = { yaw: 0.62, pitch: 0.56 };
export const MIN_PITCH = 0.12;
export const MAX_PITCH = 1.35;

/** Radians per pixel dragged. */
const DRAG_YAW = 0.012;
const DRAG_PITCH = 0.008;
/** Radians per arrow key press. */
const KEY_YAW = Math.PI / 16;
const KEY_PITCH = 0.1;

const tilted = (yaw: number, pitch: number): OrbitView => ({ yaw, pitch: Math.max(MIN_PITCH, Math.min(MAX_PITCH, pitch)) });

export function orbitByDrag(view: OrbitView, dxPx: number, dyPx: number): OrbitView {
  return tilted(view.yaw + dxPx * DRAG_YAW, view.pitch + dyPx * DRAG_PITCH);
}

/** The view after a key press, or null when the key does not steer the preview. */
export function orbitByKey(view: OrbitView, key: string): OrbitView | null {
  if (key === 'ArrowLeft') return tilted(view.yaw - KEY_YAW, view.pitch);
  if (key === 'ArrowRight') return tilted(view.yaw + KEY_YAW, view.pitch);
  if (key === 'ArrowUp') return tilted(view.yaw, view.pitch + KEY_PITCH);
  if (key === 'ArrowDown') return tilted(view.yaw, view.pitch - KEY_PITCH);
  if (key === 'Home') return { ...DEFAULT_ORBIT };
  return null;
}

/** The name the designer fills in for each coaster type. */
export const COASTER_TYPE_NAMES: Record<CustomCoasterArchetype, string> = {
  steel_looper: 'Cyclone Hyper',
  wooden_cyclone: 'Boardwalk Cyclone',
  lsm_launch: 'Strata Launch Spire',
  dive_drop: 'Abyss Vertical Dive',
};

/** The name after switching type: a name the player typed stays, one the designer filled in follows the type. */
export function nameAfterArchetypeSwitch(current: string, from: CustomCoasterArchetype, to: CustomCoasterArchetype): string {
  const name = current.trim();
  // `steel_looper`'s name is also what a design with no name of its own starts with, whatever its type.
  const filledIn = !name || name === COASTER_TYPE_NAMES[from] || name === COASTER_TYPE_NAMES.steel_looper;
  return filledIn ? COASTER_TYPE_NAMES[to] : current;
}

/** The preview is composed at this size and scaled to the canvas, so it looks the same however wide it is shown. */
export const PREVIEW_WIDTH = 440;
export const PREVIEW_HEIGHT = 300;
/** Sharper than this costs more to draw than the eye can tell. */
const MAX_PREVIEW_DENSITY = 2;

/**
 * Canvas bitmap size for a preview shown at `cssW` by `cssH` on a screen with `dpr` pixels per CSS pixel, and the
 * scale from the composed size to that bitmap.
 */
export function previewBackingSize(cssW: number, cssH: number, dpr: number): { width: number; height: number; scale: number } {
  const density = Math.max(1, Math.min(MAX_PREVIEW_DENSITY, dpr || 1));
  const width = Math.round((cssW > 0 ? cssW : PREVIEW_WIDTH) * density);
  return {
    width,
    height: Math.round((cssH > 0 ? cssH : PREVIEW_HEIGHT) * density),
    scale: width / PREVIEW_WIDTH,
  };
}
