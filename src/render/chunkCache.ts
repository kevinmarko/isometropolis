export type ZoomLodTier = 0 | 1 | 2; // 0: <=0.50 (0.5x), 1: <=1.15 (1.0x), 2: >1.15 (1.75x)

/**
 * Zoom level-of-detail tier and bitmap scale, used by the building stamp cache (buildingCache.ts).
 * (This file used to hold the 2D GroundChunkCache too. Nothing drew from it, so it was removed;
 * docs/reviews/calendar-r2-review.md #3.)
 */
export function getZoomLodTier(zoom: number): { tier: ZoomLodTier; scale: number } {
  if (zoom <= 0.52) return { tier: 0, scale: 0.55 };
  if (zoom <= 1.18) return { tier: 1, scale: 1.0 };
  return { tier: 2, scale: 1.75 };
}
