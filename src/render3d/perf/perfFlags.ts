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
  /** per-frame: adaptive resolution on high (postfx/adaptiveResolution.ts): render at min(dpr, 2), stepping down
   *  through 1.75 / 1.5 / 1.25 / 1 when frames are slow; GTAO follows, the MSAA sharpen scales by 1 / resolution.
   *  Off = high at renderer dpr min(dpr, 1.25), composer 1, exactly as before. Console pin: `__isoResForce = 1.5`. */
  adaptiveRes?: boolean;
  /** per-frame: light contrast-adaptive sharpen in the grade pass after MSAA (postfx/sharpen.ts); off = unsharpened. */
  aaSharpen?: boolean;
  /** per-frame: tighter PCF radius on the sun shadow (high 1.8, medium 1.2 instead of 3.2 / 1.8): crisper shadow
   *  edges (perf/shadowFit.ts `shadowBaseRadiusFor`); off = today's softer radii exactly. */
  crispShadow?: boolean;
  /** composer rebuild/resize: GTAO at the composer's full resolution (composer dpr <= 1.25, half above) with a stricter,
   *  edge-preserving denoise and 8 samples; off = half viewport size and the old 12-sample / loose-denoise numbers. */
  gtaoCrisp?: boolean;
  /** rebuild: low-frequency wear and junction staining on road carriageways (colour only). */
  roadWear?: boolean;
  /** rebuild: low-frequency meadow hue variation on open grass (colour only). */
  meadowTint?: boolean;
  /** rebuild: near-only grass tufts in the tree-near batch. */
  grassTufts?: boolean;
  /** rebuild: facade wash and steady lamps on the town hall and wonders at night. */
  floodWash?: boolean;
  /** per-frame: canvas text (district name atlas) is painted at the renderer's pixel ratio, 1:1 with device pixels (off = the old fixed 2x atlas). */
  crispText?: boolean;
  /** per-frame: per-depth saturation cap on the water palette and trimmed reef boosts (read every frame, no rebuild). */
  waterSatCap?: boolean;
  /** per-frame: cleaner grade on high/medium (contrast 0.12, lighter vignette, haze starting further out, tighter bloom
   *  radius 0.25-0.35); off = the previous grade, fog and bloom numbers exactly. Read by computeEnvironmentLighting. */
  cleanGrade?: boolean;
  /** per-frame: faint depth edge accent on silhouettes on high with MSAA (postfx/edgeAccent.ts); off = no accent. */
  edgeAccent?: boolean;
  /** rebuild: wide-zoom calm (zoom < 0.75): far-LOD window bands grouped into 2-floor x ~0.2-wide cells, far trees pulled
   *  toward their stand colour, lane-marking dashes near-only. Damps sub-pixel alternation at the source; off = today. */
  wideCalm?: boolean;
  /** per-frame: dim background world (ground, buildings, roads, water, trees, dynamic units) while 3D data overlays
   *  or Smart Fix focus marks are shown (`uDim` uniform); off = full un-dimmed background. */
  focusDim?: boolean;
  /** per-frame: richer nighttime harbor light reflections (vivid neon/amber columns under bridges, piers, waterfront
   *  towers) in the water shader; off = softer baseline shimmer. */
  nightWaterReflect?: boolean;
  /** per-frame: storm lightning flashes (sun/hemi/sky glint boost) and coastal/river mist proximity mask. */
  stormLightning?: boolean;
  /** per-frame: grounded soft contact shadow ellipses beneath moving vehicles, boats, people, and aircraft. */
  contactShadows?: boolean;
  /** per-frame: seasonal ambient particles (Spring blossoms, Autumn leaves, Winter hearth woodsmoke). */
  seasonalParticles?: boolean;
  /** per-frame: GPU wind sway and backlit foliage translucency on near wild trees & grass tufts. */
  treeWind?: boolean;
  /** per-frame: sky-to-horizon reflection gradient and sun specular glints on glass curtain walls. */
  glassSheen?: boolean;
  /** per-frame: derivative-antialiased procedural micro-grain on asphalt, masonry, and terrain at close zoom. */
  surfaceGrain?: boolean;
  /** per-frame: directional dawn/golden-hour sun scatter and subtle night horizon city glow. */
  atmoGlow?: boolean;
  /** rebuild/pool (default ON): offload non-urgent chunk geometry builds to a Web Worker pool (`src/render3d/worker/`).
   *  Set `window.__perfAB = { chunkWorker: false }` to opt out and build all chunks on the main thread.
   *  First-frame visible chunks and urgent interactive edits stay synchronous on the main thread; automatically
   *  falls back to the main thread when `Worker` is unavailable (e.g., Node/Vitest). */
  chunkWorker?: boolean;
  // [graphics five-area pass, docs/superpowers/plans/2026-12-23-graphics-five-areas.md] One switch per area.
  /** rebuild: calmer, layered hill and cliff rock faces and more varied open hillsides (terrain3d, terrainField). */
  gfxCliffs?: boolean;
  /** rebuild and per-frame: open-water surface detail and clearer channel buoys (water3d, infraLighting). */
  gfxWater?: boolean;
  /** rebuild: more natural forests: size and species variety, no planted-row look, soft forest edges (vegetation3d). */
  gfxForest?: boolean;
  /** rebuild: more natural country tracks and more detailed highway decks (render3d/roads). */
  gfxRoads?: boolean;
  /** per-frame: readable moonlit countryside at night and more depth at wide zoom (renderer3d lighting and grade). */
  gfxLight?: boolean;
}

export function perfOn(key: keyof PerfAB): boolean {
  const ab = (globalThis as { __perfAB?: PerfAB }).__perfAB;
  return !ab || ab[key] !== false;
}

/** True unless `window.__perfAB.chunkWorker === false` (default ON; main thread fallback applies when `Worker` is unavailable). */
export function chunkWorkerOn(): boolean {
  const ab = (globalThis as { __perfAB?: PerfAB }).__perfAB;
  return !ab || ab.chunkWorker !== false;
}
