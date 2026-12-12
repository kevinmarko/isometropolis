/**
 * Pure logic for the floating district name labels (districtLabels3d.ts draws them):
 *   - where a district's label sits (the district tile nearest its middle, the "visual centre"),
 *   - how labels fade with zoom, hide in Photo Mode and while the camera swings,
 *   - greedy declutter: bigger districts win, a label that would overlap a kept one is dropped,
 *   - hit-testing a click against the labels that are on screen.
 * No three.js and no DOM in here, so the rules are unit-testable (districtLabelLogic.test.ts).
 */
import type { CityDistrict, Tile } from '../types.ts';

/** Zoom (`cam.zoom`) up to which labels are fully opaque. */
export const LABEL_ZOOM_FULL = 1.2;
/** Zoom from which labels are gone: close in you read the streets, not the district name. */
export const LABEL_ZOOM_GONE = 2.8;
/** Alpha below this is treated as invisible (no click, no quad). */
export const LABEL_MIN_ALPHA = 0.02;
/** Seconds for a label to fade in or out when it is shown or dropped. */
export const LABEL_FADE_SECONDS = 0.25;
/** Gap kept between two labels, in screen px. */
export const LABEL_GAP_PX = 6;

/** Opacity (0..1) for the camera zoom. Never rises as the camera zooms in. */
export function labelFade(zoom: number): number {
  if (!Number.isFinite(zoom)) return 0;
  if (zoom <= LABEL_ZOOM_FULL) return 1;
  if (zoom >= LABEL_ZOOM_GONE) return 0;
  const t = (zoom - LABEL_ZOOM_FULL) / (LABEL_ZOOM_GONE - LABEL_ZOOM_FULL);
  const s = t * t * (3 - 2 * t); // smoothstep, monotone
  return 1 - s;
}

export interface LabelState {
  /** Photo Mode (HUD hidden): no labels at all. */
  photoMode: boolean;
  /** The camera is swinging through a 90 degree turn: labels fade out rather than slide. */
  swinging: boolean;
  zoom: number;
}

/** The opacity every label is heading for this frame, before declutter. */
export function labelTargetAlpha(s: LabelState): number {
  if (s.photoMode || s.swinging) return 0;
  return labelFade(s.zoom);
}

/** Moves `current` toward `target` by `dt` seconds of the fade. */
export function stepLabelAlpha(current: number, target: number, dt: number): number {
  const step = Math.max(0, dt) / LABEL_FADE_SECONDS;
  if (current < target) return Math.min(target, current + step);
  return Math.max(target, current - step);
}

export interface LabelSite {
  id: number;
  /** Tile column / row of the visual centre (a tile that belongs to the district). */
  tx: number;
  ty: number;
  tiles: number;
}

/**
 * One site per district of `civId` that owns at least one tile: the tile nearest the district's mean position.
 * Sorted biggest first (ties by id) so the result is stable.
 */
export function computeDistrictSites(tiles: readonly (readonly Tile[])[], districts: readonly CityDistrict[], civId: number): LabelSite[] {
  const mine = new Set<number>();
  for (const d of districts) if (d.civId === civId) mine.add(d.id);
  if (mine.size === 0) return [];
  const sumX = new Map<number, number>();
  const sumY = new Map<number, number>();
  const count = new Map<number, number>();
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    for (let x = 0; x < row.length; x++) {
      const id = row[x].districtId;
      if (id === null || id === undefined || !mine.has(id)) continue;
      sumX.set(id, (sumX.get(id) ?? 0) + x);
      sumY.set(id, (sumY.get(id) ?? 0) + y);
      count.set(id, (count.get(id) ?? 0) + 1);
    }
  }
  const best = new Map<number, { x: number; y: number; d: number }>();
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    for (let x = 0; x < row.length; x++) {
      const id = row[x].districtId;
      if (id === null || id === undefined) continue;
      const n = count.get(id);
      if (!n) continue;
      const d = Math.hypot(x - sumX.get(id)! / n, y - sumY.get(id)! / n);
      const cur = best.get(id);
      if (!cur || d < cur.d) best.set(id, { x, y, d });
    }
  }
  const out: LabelSite[] = [];
  for (const [id, b] of best) out.push({ id, tx: b.x, ty: b.y, tiles: count.get(id)! });
  out.sort((a, b) => b.tiles - a.tiles || a.id - b.id);
  return out;
}

/** A label's screen rectangle (CSS px, centre + size) and how important it is. */
export interface LabelBox {
  id: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** Larger wins. */
  priority: number;
}

export function boxesOverlap(a: LabelBox, b: LabelBox, gap = LABEL_GAP_PX): boolean {
  return Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 + gap && Math.abs(a.cy - b.cy) < (a.h + b.h) / 2 + gap;
}

/**
 * Greedy declutter: walk the boxes from most to least important and keep each one that does not overlap a kept box.
 * Ties go to the lower id, so the result never flickers between frames. Returns the kept boxes, most important first.
 */
export function declutterLabels(boxes: readonly LabelBox[], gap = LABEL_GAP_PX): LabelBox[] {
  const order = [...boxes].sort((a, b) => b.priority - a.priority || a.id - b.id);
  const kept: LabelBox[] = [];
  for (const b of order) {
    let clash = false;
    for (const k of kept) {
      if (boxesOverlap(b, k, gap)) {
        clash = true;
        break;
      }
    }
    if (!clash) kept.push(b);
  }
  return kept;
}

export interface LabelCandidate {
  id: number;
  /** Screen position (px) of the district centre. */
  sx: number;
  sy: number;
  w: number;
  h: number;
  priority: number;
}

/** How far above its anchor a label floats, in screen px (the label's own half height is added). */
export const LABEL_LIFT_PX = 26;

/** Turns candidates into on-screen boxes: lifts each above its anchor, drops the ones outside the viewport. */
export function candidateBoxes(cands: readonly LabelCandidate[], vw: number, vh: number): LabelBox[] {
  const out: LabelBox[] = [];
  for (const c of cands) {
    const cx = c.sx;
    const cy = c.sy - LABEL_LIFT_PX - c.h / 2;
    if (cx + c.w / 2 < 0 || cx - c.w / 2 > vw || cy + c.h / 2 < 0 || cy - c.h / 2 > vh) continue;
    out.push({ id: c.id, cx, cy, w: c.w, h: c.h, priority: c.priority });
  }
  return out;
}

/** The id of the label under (px, py), topmost (most important) first, or null. Labels below LABEL_MIN_ALPHA are skipped. */
export function pickLabel(shown: readonly (LabelBox & { alpha: number })[], px: number, py: number): number | null {
  for (const b of shown) {
    if (b.alpha < LABEL_MIN_ALPHA) continue;
    if (Math.abs(px - b.cx) <= b.w / 2 && Math.abs(py - b.cy) <= b.h / 2) return b.id;
  }
  return null;
}

// [review-fix] L1: a label that would sit on a burning building is ghosted so the fire stays readable.
/** Opacity cap for a label that overlaps an active incident (fire, crime, ...). */
export const LABEL_INCIDENT_ALPHA = 0.25;

/** An active incident on screen: its anchor (CSS px) and how far its flames / smoke reach from it. */
export interface IncidentSpot {
  sx: number;
  sy: number;
  /** Half width (px). */
  rx: number;
  /** Reach above the anchor (px, flames and smoke rise). */
  up: number;
  /** Reach below the anchor (px). */
  down: number;
}

/** True when the label rectangle touches any incident's footprint (anchor +- radii). */
export function labelOverlapsIncident(b: Pick<LabelBox, 'cx' | 'cy' | 'w' | 'h'>, spots: readonly IncidentSpot[]): boolean {
  for (const s of spots) {
    if (Math.abs(b.cx - s.sx) >= b.w / 2 + s.rx) continue;
    if (b.cy + b.h / 2 <= s.sy - s.up || b.cy - b.h / 2 >= s.sy + s.down) continue;
    return true;
  }
  return false;
}

/** The opacity a label heads for: `target`, capped at LABEL_INCIDENT_ALPHA while it overlaps an incident. */
export function incidentAdjustedAlpha(target: number, overlapsIncident: boolean): number {
  return overlapsIncident ? Math.min(target, LABEL_INCIDENT_ALPHA) : target;
}
