# AD1: Landscape, Water, Lighting Critique (prioritized)

Files: `src/render3d/{terrain3d,water3d,vegetation3d,renderer3d,materials3d}.ts`. Captures: `captures/baseline/base_*.png`. Refs: ref1 (coastal city), ref3 (highways/bridges).

Overall: the HUD-free scene reads as "procedural flat tiles". Ref1 wins on three things we lack: (a) smooth, large-scale shapes (hills, shorelines, depth shelves), (b) strong limestone-vs-grass value contrast, (c) soft warm light with cool shadows. Fix 1-6 first; they carry ~80% of the gap.

## 1. Kill per-tile color noise on grass (biggest "checkerboard" cause)
- Wrong (base_wide, base_coast): `groundColor()` in terrain3d.ts picks grassA/grassB/grassC from `hash01(x,y,7)` per tile, plus a per-tile shade `v*0.06`. Result: random 1-tile mosaic.
- Ref1: grass is one hue family with slow, large-scale variation and light-direction-driven facet shading.
- Target: replace per-tile hash with value noise at 0.06 tiles^-1 (about 16-tile blobs), 2 octaves. Palette: base `#6fae3f`, light `#86c24c`, dark `#5a9a35`; blend only 0..1 across the noise. Per-triangle shade jitter max +/-2% (currently ~6%). Let sun-facing slopes get lighter naturally.

## 2. Terraced grass hills and layered limestone cliffs
- Wrong (base_closeup top-left, base_wide): slopes are tan/brown triangle wedges (`C.rock` `#bfa67a` blends in `groundColor` at steep>=0.8; non-stratified `steep>=1.35` branch) with no horizontal strata and no grass shelves.
- Ref1/ref3: vertical cream-grey cliff faces with 3-5 thin horizontal ledges, each topped by a bright grass lip; hills step in terraces of 1-2 tile depth.
- Target: in `canStratify` (steep>=0.95) raise to SUB=6 and band height `ELEV_UNIT*0.30` -> `0.16`, 2-tone alternate `#d9cdb4` / `#c4b394` (ref1 cliff) or `#b08a5e` / `#9a7650` (ref3 canyon variant by biome). Every band gets a 0.12-tile grass overhang `#7cba48` on top edge. Drop the brown fallback: slopes with 0.8<steep<0.95 stay grass (no `C.rock` mix). Stop wedges by emitting vertical walls (emitWall, kind rock) for any drop >= 0.5*ELEV_UNIT instead of sloped triangles.

## 3. Remove random sand speckle; make sand a coastal ribbon only
- Wrong (base_wide: inland tan blotches; base_coast: big sand slabs beside promenade): `t.terrain === 'sand'` is rendered wherever the generator marks it, not only near water.
- Ref1: sand exists only as narrow beaches (1-2 tiles) hugging water, with a darker wet-sand edge and rocks/cobble elsewhere.
- Target: in `groundColor`, draw sand only if within 2 tiles of water (use `mesh.vertexDepth` <= 0.9); otherwise treat as grass. Inland sand -> `#7cae44` (grass) or `#cdb98a` only if desert biome. Beach colors: dry `#ecd9a6`, wet `#d3bb84`, 0.5-tile wet band at the waterline. Also fix generator-side if easy (world-gen sand placement).

## 4. Water band order, saturation, and smoothness
- Wrong (base_wide/base_coast): `getWaterMaterial` in water3d.ts: cShelf `#3fd9db`-ish (0.24,0.85,0.86) is neon; cMid->cDeep->cAbyss is a saturated blue; shelf band is ~0.75 depth units but depth steps are quantized, so bands show as stair-stepped polygons; streaky `n1/n2` ripple lines.
- Ref1: foam edge -> bright turquoise shelf (about 2-3 tiles wide) -> abrupt-but-smooth cobalt step -> deep navy. Smooth iso-contour, no streaks.
- Target (sRGB, before pow 2.2): foam `#e9f7f4`, shelf `#2fc7c8`, mid `#1e90c8`, deep `#1b5fb0`, abyss `#123f8a`. Bands: foam 0-0.3, shelf to 1.3 (widen: `smoothstep(1.0,1.5,dep)` to mid), deep from 2.4, abyss 3.8. Ripple: drop n2 term, scale n1 to 0.9 tile^-1 world with amplitude 0.03 (now 0.08), slow time 0.12. Normal perturb 0.3 -> 0.1; roughness 0.3 -> 0.22; add soft fresnel sky tint `#9fd4f0` at grazing angles.

## 5. Smooth the depth field and coastlines (pixel staircases)
- Wrong (base_wide pools, base_coast): `vertexDepth` is per-vertex on the tile grid, interpolated only with SUB=2; shoreline follows tile edges, with square pools and notches.
- Ref1: shoreline curves with rounded corners and a continuous depth gradient.
- Target: in TerrainMeshCache build, run a distance-field blur (Gaussian sigma 1.2 tiles, 2 passes) over a land/water mask, then derive depth from the blurred field; in `buildWaterChunk` raise SUB from 2 to 4 and sample depth bilinearly. Round shoreline corners by chamfering terrain corner heights (0.35 tile) at land-water diagonal joints in terrain3d. Foam line: width 0.25 tiles with noise-wobbled edge (amplitude 0.08).

## 6. Lighting: add form, warm key, cool fill, soft contact
- Wrong (all captures): flat. Sun 2.15 / hemi 0.55 / env 0.36 at ACES exposure 0.98; sun elevation 0.78 rad is high so shadows are short, and faces differ little.
- Ref1: strong warm key from upper-left, shadowed sides distinctly cooler/darker (about 55-60% luminance), long soft shadows.
- Target (renderer3d.ts `updateLighting`, constructor): sun color `#fff0d0` intensity 2.6; hemi sky `#bcd8f5`, ground `#6a7f45`, intensity 0.42; env 0.28. Midday elevation 0.78 -> 0.62 rad (0.45 at golden). Shadow radius 2.5 -> 4, mapSize 4096 on high, bias -0.0003. Exposure 1.05. GTAO blendIntensity 0.78 -> 0.9, radius 0.35 -> 0.6 so building bases, tree feet, and cliff toes darken. Add a subtle lift: shadow tint via hemi ground color `#4f6a8a` for blue-ish shade.

## 7. Atmosphere, depth, and background
- Wrong (base_wide): hard cut from map edge to flat `#86b9de` background; no depth.
- Ref1: color separation by distance, slight haze; island/diorama presence.
- Target: `THREE.Fog` linear `#b9d8ee`, near = camera dist*0.9, far = *2.4 (density tuned so only far corners fade ~15%). Background gradient (CSS or large sky sphere) `#9fcdea` horizon -> `#5fa3d6` top. Add a faint vignette in OutputPass (0.12). Optional: 8-12 low-poly clouds with soft shadows, alpha 0.7.

## 8. Vegetation: density, clustering, and canopy shape
- Wrong (base_closeup, base_coast): trees uniformly sprinkled; icecream-cone conifers and sphere broadleaf with similar mid-greens; no tree shadows reading; forest floor flat.
- Ref1: dense clumped groves on hillsides and along cliffs, varied hue (yellow-green to dark pine), clean silhouettes.
- Target (vegetation3d.ts `buildVegetationChunk`): gate counts by low-frequency noise (grove mask at 0.09 tile^-1, threshold 0.5) so forests clump and meadows stay open; forest count 4-6 -> 6-9 inside grove cores, 0-1 outside. LEAF palette -> `#5bb33f, #3f9a3a, #7bc146, #2f7f36, #a0cc4d` (add one yellow-green); PINE `#25623a, #1f5434, #2e7242`. Broadleaf: 2 offset domes for lumpy canopy, scale 0.9-1.5 (add 10% tall specimens). Tree shade by height: darken base 12% for fake AO.

## 9. Night: lift readable ambient, add color separation
- Wrong (base_night): terrain is near-black green mud; hemi 0.26 with `#2c427a`/`#0f1628` yields indistinct value; cliffs vanish; water `wc*vec3(0.24,0.30,0.54)*0.65` is almost black.
- Ref4: deep indigo ambient with distinct silhouettes; warm window/lamp pools on cool ground; rim-lit water.
- Target: moon sun `#8fb0ff` intensity 0.26 -> 0.55; hemi night sky `#3a5aa8`, ground `#1d2b4a`, intensity 0.26 -> 0.42; bg night `#0a1530` -> `#101c3e` with fog `#101c3e`. Grass at night should land around `#1f3a3a`-`#264a46` (blue-teal, not black-green). Water night multiplier -> `vec3(0.35,0.45,0.75)*0.8` plus a moon-glint streak (specular, roughness 0.15). Bloom strength night 0.42 -> 0.55, threshold 0.92 -> 0.85; warm lamp pool radius +20%.

## 10. Shoreline dressing and seawall readability
- Wrong (base_coast): seawall (`C.seawall #9d9688`) and promenade are grey on grey with no edge shadow; beach slab abuts it with a hard seam.
- Ref1: stone riprap/rock edge, thin foam breakers, lighter cap, visible dark contact line to water.
- Target (terrain3d `emitWall`, seawall kind): top `#d6cfbf`, face `#8f877a`, 0.05-tile dark waterline strip `#4d5a5c`; scatter 1 rock cluster per 6 shoreline tiles (3 boxes `#8d8a82/#a39f95`); contact shadow via vertex AO 0.8 at wall base.

## 11. Soft macro-variation and slope-aware ground decals
- Wrong (base_wide): large grass plains are uniformly green; no worn paths, no darker hill creases.
- Target: vertex color multiply by `(0.94 + 0.12*fbm(x*0.04,y*0.04))`; darken concave creases 6% using height Laplacian (neighbor avg - h > 0.03 -> 0.94); lighten sun-facing convex ridges 4%. Autumn/winter mixes already exist; keep.

## 12. Color grading pass (final)
- Wrong: whole frame is slightly yellow-flat with ACES desaturating greens/blues.
- Ref1: punchy but harmonized: saturated greens/blues, warm cream stone, red-brick accents.
- Target: replace ACES with AgX or keep ACES + post LUT: contrast +8%, saturation +10% midtones, shadows tint `#2c3e66` at 6%, highlights tint `#fff1d6` at 4%. Keep sky/water within the ref's hue band (water hue 195-215 deg, grass 90-105 deg).

## 13. Cliff-to-water and cliff-to-city transitions
- Wrong (base_closeup top-right): tan slope meets dark grey buildings with no retaining wall or shadow, so hill and city fuse.
- Target: where a stratified slope borders an urban tile, emit a 0.15-tile stone retaining step `#bdb3a0` and rely on AO (item 6). Add 1-tile grass buffer strip `#78b845` before dense blocks.

## 14. Shadow quality on terrain relief
- Wrong: shadows from buildings are fine but cliffs/hills barely self-shadow (low sun, normalBias 0.025 flattens).
- Target: ensure terrain chunk meshes `castShadow=true` (when frustum extent allows); shadow camera `ext` clamp 64 with 4096 map = 0.031 tiles/texel; normalBias 0.025 -> 0.015 when map 4096.

## Quick-win order for engineers
1 (palette/noise) -> 3 (sand) -> 4 (water colors) -> 6 (lights) -> 2 (cliffs) -> 5 (coastline smoothing) -> 9 (night) -> 7, 8, 12, then 10, 11, 13, 14.
