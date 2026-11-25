# AD Round 3 Review: Live Game vs ref1–ref4

Captures: `captures/ad4/ad4a_*.png` (10:59) and `captures/ad4/ad4b_*.png` (11:14), baseline `captures/gem/`.
Shots: coast, downtown, bridges, closeup, wide, night, dusk, rot (rotation 2). Screen coordinates are for the full 1440x900 frame; the viewport runs from x 64 to x 1190.

**Delta check.** Round A vs round B differs by only 1–4% of pixels (wide 4.3%, the rest about 1–2%). Most of that is animated water and traffic, plus small industrial and port roof edits near the arch bridge (`ad4b_bridges` around (930,440)). Compared with `gem/`, the map has been expanded: there is new land east of the strait, the coastline is reshaped and the left-hand headland is new. Night is slightly brighter. **None of the big problems below has been fixed yet.**

Reference palette, sampled from the refs: ref1 deep water `#165580`–`#1d669d`, shelf `#2eb3c6`, shadowed grass `#556735`, lit grass `#708343`, beach `#fbe6b1`, brick `#87533e`, cream stone `#e2d4c7`, tar roof `#7a7267`. ref4 night ground and roofs `#1d3d66`–`#273b60`, warm street `#846769`. ref3 highway deck `#7d7670`, cliff `#d9b883`.
Ours: deep water `#0045ad` (pure royal blue, about 30% too saturated), lit grass `#85b04e` (lime), night ground `#3e4573` (lavender, lifted), dusk grass `#60872d` (almost the same as day).

---

## 1. Buildings (modular.ts / kit.ts)
**Works:** The brick and cream-limestone palette now reads like ref1. The setback towers (`ad4a_closeup` (1000,620), (640,470)), green roofs, rooftop water tanks and the glass-curtain office mix are good.

**Problems**
- **B1. The roofscape is beige on beige.** Almost every roof is the same pale `#d0c6b0` slab, about the same value as sidewalks, plazas and the promenade. From the downtown/rot zoom the city reads as one flat cream mass (`ad4a_downtown` top half, `ad4a_rot` centre). In ref1, roofs vary: tar grey, green, terracotta, and darker than the walls.
  Fix (kit.ts roof material): pick a roof colour per building from `#6f6a64` (tar, 40%), `#8a8178` (gravel, 25%), `#5f7d4a` (green roof, 15%), `#9c5a3c` (terracotta, residential only, 10%) and `#bfb5a0` (pale, 10%). Keep the parapet and cornice pale (`#e2d4c7`) so the outline still reads.
- **B2. The octagonal arena/mall block** (`ad4a_downtown` (1020,420)) is a 6x6-tile red box with a featureless flat lid. It is the largest object downtown and the least detailed.
  Fix: add a 0.3-tile stepped roof ring, 4–6 HVAC units and a glass skylight band of `#9fc4d8` at about 60% of the radius. Or lower it to 0.7x its height.
- **B3. Window grids are uniform.** Every brick façade uses the same window size and spacing, so at closeup they read as a pattern, not as architecture (`cu_towers`).
  Fix (modular.ts): randomise the window column width (0.18–0.26 tile) per building. Add a ground-floor shopfront band (0.35 tile tall, `#2b2f36` glass plus an awning in an accent colour) on every commercial lot facing a road.
- **B4. Empty lots** show brown cracked-dirt decals beside the arena and in the rot view (`ad4a_rot` (700–1000, 650–760)). They read as broken textures. Replace them with gravel `#a59a86` and parked cars, or with grass.

## 2. Civic, landmarks and industry (civic.ts / landmarks.ts / industrial.ts)
**Works:** Grand Central has a good silhouette: barrel vaults, green copper roof and a dome (`ad4a_closeup` (800,560)). It glows convincingly at night. The domed capitol and its formal park are the best "ref1 moment" in the game.

**Problems**
- **C1. The station vaults are too saturated and too yellow** (`#d9c27a` with olive ribs). The ribs read as caterpillar segments.
  Fix: glass `#a9c3c8` at 0.85 metalness-look, iron ribs `#4a5550` at 0.06 tile, a 4–5 rib count per vault, and a lighter end lunette.
- **C2. The dock cranes and container yard** (`ad4a_bridges` (950,400)) are tiny and sit on a flat beige pad.
  Fix: cranes about 1.6x taller (tie them to ref1's blue and orange gantries), container stacks 2–3 high in `#c0392b`, `#2f6fae`, `#e0a030` and `#3c8d5a`, and a quay edge with bollards.
- **C3. There is no hero tower.** ref1's composition hinges on two or three tall spires. Our tallest building is about 4 storeys above the average. Add 2–3 landmark towers of 10–14 storeys around the station.

## 3. Terrain, coast and map expansion (terrain3d.ts / terrainField.ts / showcaseCity.ts)
**Works:** The terraced hills behind the city give a believable backdrop. The new eastern landmass makes the strait read as a strait. The beach and shelf transitions are cleaner than in `gem/`.

**Problems**
- **T1. Ghost and translucent terrain volumes (bug)** appear in three places.
  - (a) A pale green box with hard edges around the second tunnel portal (`ad4a_bridges` (930–1010, 180–240); zoomed crop in the scratchpad as `tr_box`).
  - (b) Washed-out triangles on the hills in the rot view (`ad4a_rot` (230,780) and (1150,800)).
  - (c) The sand headland "pyramid" on the coast (`ad4a_coast` (230–370, 440–540)) and the sand plateau by the suspension bridge (`ad4a_bridges` (240–520, 590–720)). Both look foggy and low in contrast, as if they are not shaded.
  At night, the coast sand pyramid stays neutral grey `#646665` while everything around it is indigo `#303772`. The likely cause is a mesh whose material skips the night tint, the fog or the grade, or a tunnel cover hill drawn with transparency.
  Fix: put these through `getTerrainMaterial()` with flat shading and fog, and make sure no tunnel or hill cover uses the ghost material (`materials3d.ts` `getGhostMaterial` opacity 0.55 is the suspect).
- **T2. The sand headlands are a single 4-sided pyramid** (coast) and a big flat-topped trapezoid (bridges). They look like placeholder geometry. A dark rectangular slot is also cut into the bridges plateau at (480,665), probably a tunnel or culvert mouth with nothing leading to it.
  Fix: replace them with a 1–1.5-tile-high rock bluff (`#d9b883` strata, the same as the hill cliffs) above a 2–3-tile beach `#f2deac`, with a scatter of 3–5 boulders `#9a8f80`.
- **T3. The cliff risers have a sawtooth triangle texture** that reads as noise or a zigzag, not as stratified limestone (`ad4a_bridges` (900–1190, 280–420), `ad4a_coast` (80–330, 340–440)). In ref3, the cliffs have horizontal strata bands.
  Fix (terrain3d.ts, about line 197): make the band colours horizontal and constant per height band (`#e6d8b8`, `#cbb38a`, `#a8916c`, in 0.25-tile bands). Remove the alternating triangle shading on riser quads by giving both triangles of each quad the same normal and colour.
- **T4. The wide shot reads as a rectangle of city on a carpet of trees.** The terrace ring around the city is a perfect rectangle with an orange dirt road tracing it (`ad4a_wide` (380–830, 210–420)). The surrounding land is a uniform lime with an even tree scatter.
  Fix (showcaseCity.ts): break the terrace into 2–3 irregular hill masses with heights of 2–4 ELEV_UNIT. Add one ridge with a ref1-style cream cliff face of at least 3 tiles. Cluster trees into forests: 70% of the trees in 6–12-tile blobs, plus open meadows.
- **T5. The grass is too lime and too even.** Lit grass is `#85b04e`; ref1 is `#708343` (lit) and `#556735` (shade).
  Fix: shift the base grass to `#7a9a48`, keep the value-noise variation ±6%, and darken the shade side of slopes by 18%.

## 4. Roads, bridges and highways (roads/*.ts)
**Works:** The road markings, arrows and crosswalks match ref2. The elevated highway swing with its tunnel portal and the cloverleaf loop is a real ref3 moment. The red suspension bridge and the grey arch bridge now both exist.

**Problems**
- **R1. The suspension bridge's far end dives** (bug or wrong heights). The deck drops steeply over the last span into the south abutment (`ad4a_bridges` (900–960, 700–790); zoomed crop `bridge_end`). The towers are short (about 1.3 tiles above the deck), so the main cables are almost flat and the bridge reads as a truss, not a suspension bridge.
  Fix (bridges.ts): keep the deck level until it is over land, then ramp at no more than 6%. Raise the towers to 3.0–3.5 tiles above the deck and sag the main cable to 0.15 of the span. Use tower red `#b0342a` with darker portal bracing.
- **R2. The elevated highway is about 4 tiles wide, unbroken, and dark charcoal `#2a2c30`.** It dominates the downtown frame (`ad4a_downtown` (720–1190, 560–866)). The ref3 deck is a warm grey `#7d7670` with white edge lines and a concrete parapet.
  Fix: lighten the asphalt to `#4a4c50`, add a parapet `#c9c2b6` 0.12 tile tall, and put pier caps every 2 tiles in `#bdb6aa`.
- **R3. The promenade and seawall are a single tall flat beige wall** with black pilaster lines (`ad4a_closeup` (64–700, 560–860); crop `closeup_promenade`). In ref1 the seawall is rip-rap/stepped stone.
  Fix: halve the wall height above water, give it a 0.2-tile rubble toe of grey boulders `#9b958c`/`#7e786f`, and break the plaza with planters every 3 tiles.
- **R4. The rural roads are bright orange `#c8742c` dirt** tracing the terraces (coast, wide, rot). They are the most saturated thing in the frame and draw the eye.
  Fix: use `#b58d5e` with grass edges (the ref2 tile 1 look).

## 5. Water (water3d.ts)
**Works:** The bands step cleanly (foam, lagoon, shelf, deep, abyss), the shelf break lip is good, and the wakes read.

**Problems**
- **W1. Speckle noise over all open water.** Thousands of white dashes read as TV static or snow, and as the zoom goes out they turn into grain (`ad4a_coast` (64–700, 540–860), `ad4a_wide` left half, `bridge_end`). ref1 water is clean, with only wakes and a few highlights.
  The cause is the daylight sparkle in `water3d.ts`: `pow(wNoise(xz*7.0+...),14.0)*0.25`.
  Fix: exponent 14 → 28, amplitude 0.25 → 0.07, multiply by `(1.0 - smoothstep(1.5, 4.0, dn))` so it only shows on the shelf, and fade it out when zoom is below 1.0.
- **W2. The deep water is too saturated and too purple-blue** (`#0045ad` vs ref `#165580`–`#1d669d`).
  Fix: `cDeep` → `vec3(0.11,0.40,0.62)`, `cAbyss` → `vec3(0.08,0.30,0.50)`, `cMid` → `vec3(0.13,0.52,0.72)` (sRGB before the pow).
- **W3. Night wakes are bright white chevrons** (`ad4a_night` (450,700), (620,820)). Multiply the wake colour by `(1 - 0.75*uNight)` in dynamic/wakes.ts.

## 6. Vegetation (vegetation3d.ts)
**Works:** The low-poly conifers and round deciduous trees fit the style, and the street-tree rhythm in town is nice.
**Problems:** The tree scatter is uniform (T4). Every deciduous tree is the same lime `#5cb03a`, too bright against the darker conifers. There are no shrubs or hedges along the park edges.
Fix: give deciduous trees 3 tints (`#4f8a32`, `#5f9a3a`, `#6e8f3a`) with scale variation 0.8–1.25. Add low hedge strips (0.15 tile, `#4a7a34`) around civic parks.

## 7. Lighting: day, dusk, night (renderer3d.ts)
**Works:** The daytime key light and shadows are crisp. Night windows, lamp pools and the station glow are clearly in place (`night_core`), and the night vignette is good.

**Problems**
- **L1. Night is lavender and lifted, not navy and amber.** Ground and roofs are `#3e4573`/`#525070`; ref4 is `#1d3d66`–`#273b60` with warm streets. The last round's lift overshot into violet. Lamp pools are cream, not amber.
  Fix: `nightAmbient` intensity 0.42 → 0.28 and colour → `#2c4a80`; `uLift` 0.045*nf → 0.025*nf. Grade night shadow tint → `#1a2c50`, which takes the red out of the violet. Lamp pool colour `vec3(1.0,0.6,0.24)` → `vec3(1.0,0.55,0.18)` at strength 0.62 → 0.8, so the streets carry warm ribbons like ref4.
- **L2. Dusk is about 95% the same as day** (`ad4a_dusk` vs `ad4a_coast`: grass `#60872d` vs `#85b04e`, so only darker, with no hue shift and no long shadows).
  Fix: at day = 0.72, golden should be about 0.8. Use sun colour `#ffb070`, a sun elevation that gives shadows of about 3x object height, a sky horizon of `#f6a96a`, and a highlight tint of +0.12 warm. Shadow tint `#4a4a78`.
- **L3. There is no atmospheric depth at the wide zoom.** The top of `ad4a_wide` is as saturated as the foreground.
  Fix: day fog `near = 400 - span*0.35`, `far = 400 + span*3.0`, colour `#c3dff2`.

## 8. Vehicles and people (dynamic/models.ts, pedestrians.ts)
**Works:** The cars, buses, trams, ferries and the container ship are at the right scale. Pedestrians populate plazas and sidewalks (closeup).

**Problems**
- **V1. Street lamps and bus shelters read as black mushrooms or umbrellas** (`ad4a_closeup` (225,415), (410,330), (580,610); crop `cu_civic`). The heads are oversized and pure black.
  Fix: lamp head 0.6x its current size, pole `#3b4048`, head `#2f343a` with an emissive lens; shelters `#5a6470` with a glass roof `#9fc4d8`.
- **V2. Traffic on the elevated highway is sparse,** with long empty stretches (downtown), so the 4-tile deck looks dead. Target about 1 car per 1.5 tiles per lane on highways.
- **V3. Car colours are muted;** ref1 uses many small saturated accents. Add a palette of `#d64541`, `#f2c14e`, `#3a7bd5`, `#ffffff` and `#2ecc71` for 30% of cars.

## 9. Overall composition and colour harmony
The city has good bones, but in the hero shots it reads as **one value band**: beige roofs plus beige plazas plus beige promenade plus pale highway edges, framed by royal-blue water and lime grass. The refs get their punch from **dark roofs against light walls, olive greens and teal-cobalt water**.

Three palette moves would fix about 60% of the harmony problem: B1 roof variety, W2 water desaturation and T5 olive grass. After that, the composition needs vertical accents (C3 hero towers) and a natural, non-rectangular landform (T4).

---

## Visual bugs found
1. **Translucent or ghost terrain volumes:** around the second tunnel portal (`ad4a_bridges` (930–1010,180–240)), hill faces in rot (`ad4a_rot` (230,780), (1150,800)), and the sand headlands (`ad4a_coast` (230–370,440–540), `ad4a_bridges` (240–520,590–720)). The headland also ignores the night tint (`ad4a_night` (200,520) is `#646665` vs surroundings `#303772`).
2. **The suspension bridge deck dives steeply at the south end** (`ad4a_bridges` (900–960,700–790)). This is a wrong-height or abutment mismatch.
3. **An orphan dark rectangular slot is cut into the bridges sand plateau** (`ad4a_bridges` (480,665)).
4. **Sawtooth alternating triangle shading on the cliff risers.** These are flat-shaded diagonal quads with differing normals and read as zig-zag artefacts (`ad4a_bridges` upper right, `ad4a_coast` upper left).
5. **Water sparkle reads as static or flicker** at every zoom (W1).
6. **A thin blue sliver (a water or stream quad) pokes out beside the tunnel portal** (`ad4a_bridges` (880,250)). It is probably a stray river tile at a wrong elevation.
7. **Brown cracked-ground decals** on empty lots look like missing textures (`ad4a_rot` (700–1000,650–760)).
No z-fighting flicker was visible between the A and B rounds on roads or roofs. Seams between terrain chunks were not observed.

---

## TOP 10 fixes by visual impact
1. **[Terrain]** Kill the translucent/ghost terrain volumes and the unshaded sand headlands. Route them through the terrain material with fog and the night tint, and audit for any ghost-material use (T1, bug 1).
2. **[Water]** Remove the water speckle: sparkle exponent 14 → 28, amplitude 0.25 → 0.07, shelf-only, fading out below zoom 1.0 (W1).
3. **[Buildings]** Roof colour variety: tar `#6f6a64`, gravel `#8a8178`, green `#5f7d4a`, terracotta `#9c5a3c`, with pale parapets (B1).
4. **[Lighting]** Night from lavender to navy and amber: ambient `#2c4a80` at 0.28, lift 0.025, shadow tint `#1a2c50`, lamp pools `(1.0,0.55,0.18)` at 0.8 (L1).
5. **[Roads/bridges]** Rebuild the suspension bridge profile: level deck, ramp of 6% or less onto land, towers 3–3.5 tiles above the deck, cable sag 0.15 (R1, bug 2).
6. **[Water]** Desaturate the deep water toward ref1 teal-cobalt: `cMid (0.13,0.52,0.72)`, `cDeep (0.11,0.40,0.62)`, `cAbyss (0.08,0.30,0.50)` (W2).
7. **[Terrain]** Replace the pyramid and trapezoid sand headlands with a rock bluff, a 2–3-tile beach and boulders. Remove the orphan slot (T2, bug 3).
8. **[Terrain]** Horizontal limestone strata on the cliff risers (`#e6d8b8`/`#cbb38a`/`#a8916c`, 0.25-tile bands) instead of the sawtooth triangles (T3, bug 4).
9. **[Lighting]** A real dusk: golden of about 0.8 at day 0.72, sun `#ffb070`, horizon `#f6a96a`, long shadows (L2).
10. **[Map layout/vegetation]** Break the rectangular terrace ring into irregular hills with one 3-tile cliff face. Cluster trees into forests (70% in blobs) and shift the grass to olive `#7a9a48` (T4, T5).

Next tier: B2 arena roof, C3 hero towers, R2 highway deck tone, R3 rip-rap seawall, V1 lamp heads, C1 station glass.
