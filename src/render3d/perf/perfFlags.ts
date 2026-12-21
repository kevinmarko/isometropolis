/**
 * Debug A/B switches for the perf-internals work. Every optimisation is ON by default; set a field of
 * `window.__perfAB` to `false` in the browser to turn that optimisation off, e.g.
 *   window.__perfAB = { farTrees: false }; __isoDebug.r3d().invalidateAll();
 * Build-time switches (marked "rebuild") only take effect for chunks built after the change, so call
 * `invalidateAll()` after flipping them. Per-frame switches take effect on the next frame.
 */
export interface PerfAB {
  /** rebuild: 8-triangle bipyramid far broadleaf / 4-triangle far conifer (off = the old 18 / 5 triangle trees). */
  farTrees?: boolean;
  /** rebuild: dense stands drop every third tree in the far LOD (survivors grow to keep canopy cover). */
  farThin?: boolean;
  /** rebuild: far water LOD (open water merged into big quads, shelf tiles 2x2) in the water batch's `lodFar`. */
  farWater?: boolean;
  /** rebuild: tree contact blobs are near-only; the far LOD gets one area-matched triangle per surviving tree (off = the 5-triangle fan at every zoom). */
  farBlobs?: boolean;
  /** per-frame: far zoom draws the merged (coplanar-quad) terrain LOD instead of the full terraced mesh. */
  terrainLod?: boolean;
  /** rebuild: far terrain LOD merges flat plain tiles across the chunk into larger rectangles and slices planar
   *  riser quads into strata as whole quads (perf/farTerrainMerge.ts). Off = the old far output, byte for byte
   *  (also disables `farStrataBands`). Near zoom is unaffected either way. */
  farTerrainMerge?: boolean;
  /** rebuild (needs `farTerrainMerge`): far terrain risers draw limestone strata two per band (mean colour) instead
   *  of one per band; the only part of the far terrain merge with a visible per-pixel difference. */
  farStrataBands?: boolean;
  /** per-frame: tight per-chunk culling against the view + sun-shadow footprint (off = the old padded box test). */
  tightCull?: boolean;
  /** per-frame: shadow camera fitted to the visible ground footprint (off = the old square around the target). */
  shadowFit?: boolean;
  /** per-frame: coarser shadow texel (up to SHADOW_FAR_TEXEL_PX screen px) below the far-zoom threshold (off = the
   *  tier's texel at every zoom; the map is still sized to the fitted window, see `shadowFit`). */
  shadowRes?: boolean;
  /** per-frame: static scene shadows refresh only when the sun moves noticeably (off = the old 0.002 day step). */
  shadowSun?: boolean;
  /** per-frame: moving casters (vehicles, people, boats) get their own shadow map re-rendered every frame
   *  (perf/dynShadow.ts), so their shadows follow them and the static map needs no timer refresh (off = moving
   *  casters in the static map, refreshed every 24 frames near / 96 far). */
  dynShadow?: boolean;
  /** composer rebuild: scene-pass MSAA on high, SMAA on medium (off = the old unsmoothed composer targets). Applies at the
   *  next setQuality3D() / composer rebuild, not at invalidateAll(). */
  composerAa?: boolean;
  /** per-frame: light contrast-adaptive sharpen in the grade pass after MSAA (postfx/sharpen.ts); off = unsharpened. */
  aaSharpen?: boolean;
  /** rebuild: low-frequency wear and junction staining on road carriageways (colour only). */
  roadWear?: boolean;
  /** rebuild: low-frequency meadow hue variation on open grass (colour only). */
  meadowTint?: boolean;
  /** rebuild: near-only grass tufts in the tree-near batch. */
  grassTufts?: boolean;
  /** rebuild: facade wash and steady lamps on the town hall and wonders at night. */
  floodWash?: boolean;
  /** per-frame: per-depth saturation cap on the water palette and trimmed reef boosts (read every frame, no rebuild). */
  waterSatCap?: boolean;
}

export function perfOn(key: keyof PerfAB): boolean {
  const ab = (globalThis as { __perfAB?: PerfAB }).__perfAB;
  return !ab || ab[key] !== false;
}
