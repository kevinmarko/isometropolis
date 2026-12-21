/**
 * Pure sizing rules for canvas-drawn in-world text (the district name atlas). Kept free of DOM and three.js so the maths
 * is testable without a 2D canvas.
 *
 * The labels are screen-aligned quads drawn at a constant CSS size, so a texel should land on exactly one device pixel:
 * the atlas is painted at the renderer's pixel ratio and sampled with plain LinearFilter (no mipmaps, no anisotropy:
 * there is never a minified or oblique view of the text, and mipmaps would only blur it).
 */

/** Pixel ratios the atlas is painted at. 1:1 sampling at each; anything between rounds UP so text is never upscaled. */
export const TEXT_SCALE_STEPS: readonly number[] = [1, 1.5, 2];
/** Hard cap: dpr 2 is already 4x the texels of dpr 1; beyond it the text cannot get any crisper on screen. */
export const TEXT_SCALE_MAX = 2;

/** Atlas pixels per CSS pixel for a given renderer pixel ratio (the next step at or above it, capped). */
export function textAtlasScale(pixelRatio: number): number {
  const pr = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
  for (const s of TEXT_SCALE_STEPS) if (pr <= s + 1e-6) return s;
  return TEXT_SCALE_MAX;
}

/** Canvas size in device pixels for a logical (CSS px) atlas; whole numbers for every step in TEXT_SCALE_STEPS. */
export function atlasPixelSize(cssW: number, cssH: number, scale: number): { w: number; h: number } {
  return { w: Math.round(cssW * scale), h: Math.round(cssH * scale) };
}

/** Texture memory of an RGBA8 atlas in bytes (no mipmaps). */
export function atlasBytes(cssW: number, cssH: number, scale: number): number {
  const { w, h } = atlasPixelSize(cssW, cssH, scale);
  return w * h * 4;
}
