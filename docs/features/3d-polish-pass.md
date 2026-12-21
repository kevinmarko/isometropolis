# 3D polish pass (edge smoothing, road wear, meadow, floodlights, calmer water)

Why: a graphics polish track agreed with the player: check anti-aliasing on a real GPU path, add subtle road wear,
vary open grass and add grass tufts, floodlight the town hall and wonders at night, and tone down over-saturated
water. No colour grading, no tilt-shift. Plan: `docs/superpowers/plans/2026-12-20-3d-polish.md`. Shader and LOD
design (written by Opus): `docs/superpowers/plans/2026-12-20-3d-polish-design.md`. Judgment calls: 
`docs/superpowers/ledger/2026-12-20-3d-polish-ledger.md`.

## What the player sees
- **Smoother edges on medium and high quality.** Before, the canvas had `antialias: true` but the post-processing
  chain drew into single-sample render targets, so only the low tier was smoothed. High now renders the scene into a
  4x multisampled target (`MsaaRenderPass`, `src/render3d/postfx/antialias.ts`); medium adds SMAA after tone mapping
  and before the grade. High still draws its composer at 1x and stretches to the 1.25x canvas, so MSAA does not remove
  that softness. MSAA is only chosen when the driver reports 4 samples for RGBA16F (`getInternalformatParameter`).
  On the first 3 frames of an MSAA composer a health check (`probeMsaaHealth`, `msaaHealthVerdict` in `antialias.ts`)
  reads the multisampled framebuffer status, drains GL errors and reads 16 pixels back; a bad status, any GL error or
  an all-black frame logs one `console.warn`, switches to SMAA for the rest of the page, redraws the frame and reports
  the reason in `stats3D().aa.fallback`.
- **Fine detail stays crisp on high.** At 1x a lit window or a lane dash is one or two pixels, and every detail is its
  own small triangle, so MSAA averaged that detail along with the long diagonals (edge-gradient measure -14% to -19%
  against no AA). The grade pass now runs a light contrast-adaptive sharpen (after AMD FidelityFX CAS, 5-tap cross,
  `src/render3d/postfx/sharpen.ts`) when the composer is multisampled: window grids and road markings come back,
  MSAA's smooth outlines stay, flat areas and lamp cores are left alone. SMAA (medium) keeps its detail and is not
  sharpened.
- **Roads look used.** Carriageways get a broad, smooth shade variation (about 3.5%), a finer one (1.2%), a faint warm
  shift and up to 5% darker junction centres (`roadWearFactor`, `applyRoadWear` in `roads/surfaceRoads.ts`).
  Roundabouts (ring and approach stubs), toll plazas (apron) and pedestrian streets (pavers, half strength) are worn
  too. Dirt and bike-green lanes are untouched, cobble gets half. An avenue stays darker than a street at every wear value.
- **Open grass varies.** A slow hue tint (sun-bleached hay, damp deep green, seed-head patches) from `meadowField` /
  `meadowClump` (`terrainField.ts`) applied in `terrain3d.ts` `applyMeadowTint`; autumn strengthens it, mild winter
  halves it, snow gets none. Near zoom also shows small grass tufts (`planGrassTufts`, `emitGrassTuft` in
  `vegetation3d.ts`), removed at far zoom with the far trees.
- **Town hall and wonders glow at night.** Floodlight lamps moved off the flickering neon band to steady 2.75 and 2.55
  (`FLOOD_LAMP_E`, `FLOOD_SPILL_E` in `buildings/landmarks.ts`). `floodWash` adds a faint steady wash (0.06 walls,
  0.10 towers and domes) to the hall body, dome, clock tower and portico of both civic town hall designs, the three
  real-world halls (`realWorld/globalCivic.ts`), and the five wonders (`buildings/wonders.ts`). The Solar Colossus
  statue and Poseidon's trident (metal batch) glow too.
- **Calmer water.** Each depth band's HSL saturation is capped (`WATER_SAT_CAP` in `climatePalettes.ts`) and the reef
  lip, halo and coral boosts in `water3d.ts` are trimmed. Foam, the sand-to-shallow ramp and the night tint are
  unchanged.
- **Water seam fix.** Open water showed thin white dashes once edges were multisampled (a deep 1x1 tile next to finer
  tiles leaves T-junction cracks showing the sky). Coarse near water tiles now overlap their neighbours by
  `NEAR_WATER_SEAM_OVERLAP` = 0.006 tile.

## Rates and limits
| Rule | Value |
|---|---|
| Sharpen after MSAA | `AA_SHARPEN_MSAA` 0.4 (0..1; 1 = CAS's strongest -1/5 neighbour weight); 4 extra texture reads per pixel, no extra pass |
| MSAA samples (high) | `COMPOSER_MSAA_SAMPLES` 4, only if the driver offers >= 4 for RGBA16F (`getInternalformatParameter`), else SMAA |
| Road wear | `ROAD_WEAR_AMP` 0.035, `ROAD_WEAR_FINE_AMP` 0.012, `ROAD_WEAR_WARM` 0.012, `ROAD_JUNCTION_STAIN` 0.05 |
| Meadow weights | `MEADOW_WARM_MAX` 0.36, `MEADOW_LUSH_MAX` 0.21, `MEADOW_CLUMP_MAX` 0.12 (1.5x the first values; green-to-red spread over the map is at least 0.03 in all five climates, asserted in `meadowTint.test.ts`) |
| Tufts | `TUFT_MAX_PER_TILE` 4, `TUFT_TRIS` 3, `TUFT_CHUNK_TRI_CAP` 600, `TUFT_MAP_TRI_CAP` 150,000 |
| Wash bands | `FLOOD_WASH_E` 0.06, `FLOOD_CROWN_E` 0.10 (below the 0.12 window bands) |
| Water saturation caps | shallow 0.58, lagoon 0.55, shelf 0.58, mid 0.60, deep 0.60, abyss 0.62 (+0.06 tropical / atoll) |

## A/B switches (`window.__perfAB`, `src/render3d/perf/perfFlags.ts`)
`composerAa` (applies at the next `setQuality3D()`), `roadWear`, `meadowTint`, `grassTufts`, `floodWash` (these four
need `__isoDebug.r3d().invalidateAll()`), `waterSatCap` (read every frame). `window.__isoAaForce = 'off' | 'smaa' |
'msaa'` forces an AA mode at the next quality change; `stats3D().aa` reports `{ mode, samples, maxSamples }`.
`aaSharpen` (read every frame) turns the post-MSAA sharpen off; `window.__isoAaSharpen = 0..1` sets its strength live
(any mode), for tuning.

## Rendering
- `floodWash` for solid pieces is a move, not a recolour: it draws into the solid batch first and then moves those
  vertices into the emissive batch with the glow tag, so the city colour grade and triangle counts are unchanged and
  dark, abandoned, damaged or battle-scorched lots stay byte-identical.
- Metal-batch pieces (Helios bronze, Poseidon trident) are tagged in place instead, because the emissive material is
  matte (roughness 0.55) and would flatten their metal look. For that the metal material gained the night-glow
  patch (`patchMetal` in `materials3d.ts`, replacing `patchReflect` for it; reflection unchanged under its own uniform
  `uMetalReflect`). A metal vertex with any tag above 0 now glows at night, so `metalNightGlow.test.ts` fails if a
  showcase metal vertex carries a tag of 0.12 or more. Probed before the change: 0 tagged metal vertices over the
  whole showcase map, 1,639 designs and 182 structure types.
- Tufts go into `treeNear` only when a far tree batch exists, so far zoom and builds without the tree LOD pair are
  unchanged.

## Measured (SwiftShader capture, `artReview`, base `df39271`, frozen clock)
| Shot | Triangles base -> head | Draw calls base -> head |
|---|---|---|
| coast | 700,047 -> 701,674 (+0.2%) | 144 -> 146 |
| downtown | 681,224 -> 682,113 (+0.1%) | 131 -> 132 |
| wide | 408,012 -> 408,003 (0.0%) | 176 -> 177 |
| night | 722,440 -> 724,067 (+0.2%) | 153 -> 155 |

Whole showcase map (`perfBudget` log): trees near 2,400,467 -> 2,495,603 (tufts, +95,136 = 31,712 x 3; limit 3.13M),
trees far unchanged at 397,312, far ground +1,242, meshes 1043 -> 1046. Vegetation build about +0.45 ms per chunk.

Sharpen tuning (one page, frozen clock, 1440x900, `closeup` / `night` / `coast`): with no AA the edge-gradient measure
was 12.72 / 8.13 / 11.13; MSAA alone 10.94 / 7.66 / 8.98; MSAA + sharpen 0.4 13.21 / 8.78 / 10.91 (0.6: 15.05 / 9.67 /
12.47, grainy window grids; 1.0: 21.86, crunchy). Mean brightness unchanged at every strength. A one-switch-at-a-time
run showed the road wear, meadow, tufts, floodwash and water cap do not change sharpness; MSAA alone did.

AA edge probe on the live game (`tools/aaEdgeProbe.mjs`, `downtown`, SwiftShader): intermediate-edge ratio
high 0.633 vs 0.385 with AA off (1.6x), medium 0.584 vs 0.317 (1.8x), ambient-occlusion strength 6.27 vs 5.96.

## Tests
`composerAa.test.ts` (106), `aaSharpen.test.ts` (18), `roadWear.test.ts` (34), `meadowTint.test.ts` (8), `grassTufts.test.ts` (9),
`floodlitLandmarks.test.ts` (18), `metalNightGlow.test.ts` (whole-map build, about 6 s; move it to `HEAVY_TESTS` if it
creeps past 8 s), `waterPalette.test.ts` (56). All run in the fast set.

## Playtest
Headless captures only (SwiftShader): the four art-review bookmarks, a coast crop used to find the water seams,
floodlight on/off pairs at night and by day for both town hall designs, the Solar Colossus, Poseidon's harbour and the
wonder (stamped with `__isoDebug.setStructure`), and an auto-built River Delta grown 400 ticks from a fresh
"Generate & Play Map" world (3,236 people, 215 structures; day, night and wide; 0 console errors, MSAA stayed on).
By day the wash-on and wash-off pairs differ by at most 6/255 on about 2,100 pixels of the 3D view, from the washed
solid walls using the slightly glossier emissive material; the metal parts were compared in a shader test and were
pixel-identical. Not seen on a real GPU, and not in a hand-built city (the grown one was built by the auto-builder).

## GPU check for the Mac
`npm run build && npm run perf:bench -- --ab aa --tier high` (then `--tier medium`, and `--ab polish`); see
`docs/perf/perfbench.md` for the acceptance checklist and the escape hatch.

Measured on Apple M4 (`ANGLE Metal`, `1440x900 @2x`, 300 frames + 60 warm-up):
- **`high` (`msaa/4`, `MAX_SAMPLES=4`, ~203.6 MB est.):** 0 MSAA fallbacks, 0 warnings/errors, ~52–90 fps (`11.00–19.10 ms` rAF medians). AA-on vs AA-off deltas exceeded the advisory `<= 1.5 ms` threshold at 2x Retina (`+4.70` to `+6.75 ms` rAF, `+8.57` to `+14.13 ms` GPU; see `docs/perf/crispness.md`).
- **`medium` (`smaa/0`):** 0 warnings/errors (`5.55–8.40 ms` rAF medians). AA-on vs AA-off deltas exceeded `<= 0.6 ms` on `closeup` (`+1.75 ms` rAF) and `wide` (`+4.07 ms` GPU).

## Known limits
- **Real-GPU AA delta vs 1x target:** MSAA/4 and SMAA were verified on Apple M4 (`1440x900 @2x`) with 0 MSAA fallbacks, 0 GL warnings/errors, and clean non-black frames, though 2x Retina fillrate puts the AA-on delta above `perfbench.md`'s 1080p-derived `1.5 ms` / `0.6 ms` gates. The runtime guard still only detects incomplete framebuffers, GL errors, or black frames in the first 3 frames. Manual escape hatch: `window.__isoAaForce = 'smaa'` then `setQuality3D('high')`.
- Remaining unlit wonder/town-hall metal has now been wired through `floodWash` (Solar Colossus bronze drum/pauldrons/chlamys/armillary ring, Poseidon's Harbor collar/cage/finials/trident tips, Paris Hotel de Ville, Vienna Rathaus, Siena Palazzo Pubblico, and Stockholm City Hall `buildCrownTowerHall` with tower `floodlights`).
- The toll apron is one quad, so its wear is a corner-to-corner gradient, subtler than on street ribbons.
- Absolute triangle counts moved by main's own content after the merge (wide 408,012 -> 428,794 at the merge point, no
  change from this branch); the per-change deltas above were taken before the merge, and the 1.5x meadow was measured
  against the merged base: +54 triangles on wide, 0 on coast.
- In a tuft-capped chunk (118 of 256 on the showcase) an edit can reshuffle which tufts survive (`thinEvenly`).
- The wash changes washed walls from roughness 0.86 to 0.55 on powered lots, so a powered hall has a tighter sun
  highlight by day than an unpowered one. Captures showed no visible difference.
