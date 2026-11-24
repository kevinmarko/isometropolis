# AD3 Round 2: Landscape / Water / Lighting / Night (prioritized)

Captures reviewed: captures/final/f1_{coast,wide,night,bridges,closeup,downtown}.png vs ref1, ref3, ref4.
AD1 items (value-noise grass, limestone bands, shelf water, new lights, grade pass) are largely in. What remains is mostly about scale of relief, night colour, haze and beach/promenade value separation.

## 1. Night ground is charcoal-green mud, not indigo (f1_night: whole top-left hill, left of city, bottom water)
- Wrong vs ref4: ref4 ground/roofs are navy-indigo (~#1b2748 midtone) with warm amber ribbons on streets. Ours: hill at top-left is near-black grey-green (~#1c2a26), sea at bottom-left almost black navy, streets between towers flat dark. The Purkinje mix in the GradeShader pulls toward teal `vec3(0.7,0.88,1.12)`, which keeps green albedo green.
- Why: night mood is the single biggest gap to ref4; the dark half of the frame reads as dead.
- Fix:
  - renderer3d.ts GradeShader: dim target `vec3(0.7,0.88,1.12)` -> `vec3(0.58,0.70,1.18)` (indigo), strength `dim*0.55` -> `dim*0.8`; `uLift` at night 0.02 -> 0.045 so shadows lift to ~#18244a not black.
  - nightAmbient `0x4a64b0` @ 0.4 -> `#5a6cc8` @ 0.7; C_HEMI_SKY_NIGHT `#3a5aa8` -> `#4a66b8`, hemi night intensity 0.42 -> 0.55 (currently lerp(0.42,0.42) i.e. constant); moon C_MOON `#8fb0ff` intensity 0.55 -> 0.8, so hills get a cool rim from the sun direction.
  - water3d.ts night: `wc*vec3(0.35,0.45,0.75)*0.8` -> `wc*vec3(0.55,0.68,1.05)*1.0`; add moon/lamp glints (specular streak, roughness 0.12 at night; ref4 water shows amber dotted reflections) with `mat.roughness = mix(0.22,0.12,uNight)`.
  - Target value: night grass ~#1f3566 lit by moon, hill shadow side ~#142245, water mid ~#17305a.

## 2. Lamp pools and street light are missing on the ground (f1_night: streets between towers, promenade only partly)
- Wrong vs ref4: amber light puddles on road/pavement, intersections glow, stations spill light onto plaza. Ours: windows and a few sand-coloured pools, but roads read as flat dark ribbons; grand-central vault is lit but casts no light on its forecourt.
- Fix: in the lamp emission code (materials3d.ts `uGlow`/aEmis path plus buildings/kit.ts lamp geometry; grep `lamp`), add an additive ground decal quad per lamp: radius 0.55 tile, colour `#ffb35a`, peak alpha 0.38, quadratic falloff, multiplied by uNight; place one per ~2 tiles along sidewalks and 1.1-tile radius pool at the station entrances (`#ffc47a`, 0.45). Bloom: strength night 0.5 -> 0.62, threshold 0.88 -> 0.8, radius 0.38 -> 0.5 so pools and windows halo like ref4.

## 3. No atmosphere or depth at wide zoom (f1_wide: top of frame is as saturated as bottom; no horizon, no diorama edge)
- Wrong vs ref1: ref1 has gentle aerial perspective and a cropped, framed diorama feel. f1_wide shows grass to every edge at identical saturation, so scale reads flat and "infinite carpet".
- Fog is configured near 400-0.1*span / far 400+6.5*span (renderer3d.ts ~line 1155), with camera DIST=400, i.e. ~15% at top of frame in theory, but visibly ~0. Likely the materials ignore fog or `span` uses a small halfH. Verify `fog: true` on terrain/vegetation materials and that scene.fog is assigned.
- Fix: make the top of the frame ~22% haze: `fog.near = 400 - span*0.35`, `fog.far = 400 + span*3.2` (day), fog colour `#c3dff2`. Add a 0.14 vignette (uVignette day 0.12 -> 0.16). At zoom-out, fade the island perimeter into a pale-blue ocean plane (`#6fb3df` -> background) with a 6-tile soft alpha edge on the outer terrain skirt so the playfield reads as an island, not a clipped plain.

## 4. Hills and cliffs lack scale (f1_wide, f1_coast upper-left, f1_bridges upper-right)
- Wrong vs ref1/ref3: ref1 has 3-4 tile tall cream cliff faces, a bright grass terrace on each step, and strong light/dark between lit top and shaded wall. Ours: hills are 1-2 units, one thin tan strip (about 0.3 tile) between lime terraces; limeA `#d9cdb4` vs limeB `#c4b394` are too close so strata disappear; cliff face value ~= grass value.
- Fix:
  - terrainField.ts: multiply natural elevation delta for `hill`/`mountain` by 1.5 before `terraceH` (or lower the `RISER` 0.12 -> 0.08 and keep ELEV_UNIT steps of 1.0); target >= 2.5 ELEV_UNIT cliff faces at least along the island backdrop.
  - terrain3d.ts C palette: limeA `#e6dcc4` (sunlit), limeB `#b9a888`, limeLedge `#8f7f62`; add a 0.05-tile dark ledge shadow strip (`#7e705a`) under each grass lip, and a 0.1-tile bright lip `#8fcb4f` on top edge.
  - Shaded-side cliff faces should drop to ~55% luminance (rely on sun; also set cliff wall AO vertex colour 0.78 at toe).

## 5. Beach, seawall and promenade merge into one beige slab (f1_coast lower-right and bottom-left; f1_bridges left foreground)
- Wrong vs ref1: ref1 beach is narrow warm-yellow with darker wet edge, rocks, and a distinct grey stone seawall/riprap. Ours: sand `#ecd9a6` and seawallTop `#d6cfbf` are the same value, widths 4-6 tiles of flat cream with comb-like brown ticks (f1_bridges left, likely riprap/pier boxes) that read as stripes.
- Fix (terrain3d.ts):
  - sand `#f1dc9c`, sandWet `#c9ad72`; wet band 0.7 tile from the waterline (current `(sdf+0.9)/0.75`), add per-vertex noise +-4% at 0.3 tile^-1 plus 2% ripple streaks; limit beach width to <= 2.5 tiles (taper `beach` weight by SDF).
  - seawallTop `#d6cfbf` -> `#b4aea0` (grey, 12% darker), seawall face `#8f877a` -> `#7d766b`; paving `#c5bfb0` -> `#bdb7a8` so promenades are greyer than sand.
  - Riprap: swap the comb pattern for 4-5 irregular rounded rocks with 0.06-0.12 tile size, colours `#8d8a82/#a39f95/#76736c`, 40% density. Check the brown tick marks in f1_bridges (about x 280-480, y 640-690) are not misplaced pier posts.
  - Add 0.04-tile dark contact line `#4d5a5c` at waterline and a foam strip (item 6).

## 6. Water: pool-like bands, no foam at walls, flat deep (f1_wide lake, f1_bridges lower right, f1_coast)
- Wrong vs ref1: ref1 shelf is ~2 tiles then a clean cobalt step and deep navy with subtle swell. Ours: the turquoise shelf spans ~4-5 tiles in lagoons (f1_bridges lower right, f1_wide right lagoon) so it looks like a swimming-pool; deep water is one flat royal-blue (`#1b5fb0` to `#123f8a`) with no texture; foam line along seawall is invisible.
- Fix (water3d.ts):
  - shelf->mid smoothstep `(2.05, 2.3)` -> `(1.5, 1.8)`; mid->deep `(3.1, 3.6)` -> `(2.6, 3.2)`; abyss start 4.9 -> 6.5 so the middle stays `#1b5fb0`, not navy.
  - cMid `#1e90c8` -> `#1f86cc`; cDeep `#1b5fb0` -> `#1d66b8` (brighter to match ref1 cobalt).
  - Deep-water swell: multiply by `0.94 + 0.10*wNoise(vWPos.xz*vec2(0.5,0.18) + t*0.05)` for long diagonal swell bands, and a sparse white sparkle `pow(wNoise(xz*7+t*0.6),12)*0.35` in daylight.
  - Foam: base width 0.17 -> 0.28, wobble amplitude 0.12 -> 0.2, add second breaker line at dep 0.55-0.7 with alpha 0.45; boost foam colour `#f4fbf9`.

## 7. Trees are an even polka-dot sprinkle on open ground, not groves (f1_wide whole plain, f1_coast upper-left)
- Wrong vs ref1: dense dark-green clumps on slopes and cliff tops, open lawns elsewhere. Ours: grass tiles outside grove cores get `r0 < 0.035` single trees (vegetation3d.ts), which sprinkles isolated dots across every plain; hills/mountains have almost no trees on steep sides.
- Fix (vegetation3d.ts): remove the `r0 < 0.035` single-tree branch (or reduce to 0.008); raise grove threshold smoothing: core `> 0.56` -> `> 0.52`, count in cores 5-8 for forest, 3-5 for hill; on tiles adjacent to a cliff top (steep neighbour) add a 0.8 chance of 2 conifers. Tree colours: add dark pine `#1d4a2e` as 20% of conifers; darken tree base 12% (fake AO) by shading the lower cylinder/dome ring with `shade(col, 0.82)`. Add a soft dark blob (0.22 tile, alpha 0.28 `#1c3a1c`) under each tree as contact shadow so trees stop floating (f1_closeup trees have no read on the ground).

## 8. Shadows and AO are too gentle for ref contrast (f1_downtown, f1_closeup)
- Wrong vs ref1/ref4: ref buildings throw long shadow wedges across streets and parks, and lit/shade faces differ ~2:1. Ours: cast shadows are faint, hemi 0.42 + env 0.28 fill nearly equals the key's shadow contribution, so shaded building faces and shadows on grass are only ~15% darker.
- Fix (renderer3d.ts updateLighting/ctor): sun 2.6 -> 3.0; hemi day 0.42 -> 0.34; hemi ground `#5d7660` -> `#4c6482` (cool bounce); env 0.28 -> 0.2; shadow.radius hi 2 -> 3.2 (soft penumbra); GTAO: radius 0.6 -> 0.9, blendIntensity 0.9 -> 1.0 and samples 8 -> 12 on high so tree feet, building bases, cliff toes darken; grade `uShadowAmt` 0.06 -> 0.09. Check exposure after: lower toneMappingExposure 1.0 -> 0.96 to avoid sunlit roofs clipping.

## Keep (do not regress)
1. Terrain macro colour + grove clumping at city edge (f1_downtown top-left forest, f1_closeup): the value-noise grass with fbm variation and dense dark pine groves reads like ref1.
2. Water band ordering and soft shoreline (foam -> turquoise -> cobalt), including smooth rounded coastlines (f1_coast, f1_bridges): keep the SDF-based depth and SUB=4 near shore.
3. Day lighting direction and warm/cool split (sun from upper-left, cool grade shadows, GTAO) plus the lit amber windows and station vault at night (f1_night centre): window glow and grand-central glow are the right idiom; build on them rather than replacing.
