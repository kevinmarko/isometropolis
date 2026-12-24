# ad11: land and water art pass

Branch `art/land` (worktree `ad-land`), uncommitted. Baseline: `captures/art-review/baseline/head_*.png` in the main
checkout. After-images: `captures/r3/` in this worktree (`head_coast.png`, `head_wide.png`, `head_night.png`), and
`captures/r2/head_zig.png` for the open defect below. Captures are frozen (`--freeze`), SwiftShader, 1440x900.

## Verdict on the current look

Land and water were already strong: the turquoise shelf and lagoon, foam line, wakes, shelf-break lip, terraced
limestone hills, soft tan country tracks and low-poly trees all read well and were left alone. Three things were weak:

1. The open sea was one flat ink-blue. Measured at `coast` and `wide`: `#00296f` (H218, L0.21, S1.00, red clipped to 0).
   Cause: the post grade (`renderer3d.ts` GradeShader, contrast about 1.08x - 0.04 on linear HDR) takes any linear
   channel under ~0.04 to zero, and the capped deep and abyss blues have a linear red of 0.012 and 0.006. The existing
   swell bands and mottling had no headroom to show in.
2. Open grass at `wide` was one even lime, and the damp-meadow tint (`MEADOW_LUSH_MAX` 0.21, pulling toward a colour only
   ~22% darker than the grass) was too weak to see at any zoom.
3. Broadleaf stands swung from deep green to very bright lime, but at the scale of a few tiles, so a wood read as one
   even mid-green with speckle.

## Changes

| File | Before | After | Why / shows in |
|---|---|---|---|
| `water3d.ts` fragment (day only, `uWCalm` = `waterSatCap` on) | deep/abyss as the palette | `cMid *= (1.5,1.1,1.0)`, `cDeep *= (3.4,1.9,1.6)`, `cAbyss *= (4.0,2.1,1.65)`, faded out with `uNight` | Rendered deep `#002669` -> `#0b4583` (H211, L0.28, S0.85); red no longer clipped. `coast`, `wide`. Night is unchanged (`#040e31` -> `#040d30`), so the sea stays darker than the land. Luma order shelf > mid > deep > abyss kept. |
| `water3d.ts` gfxWater branch | two mottling scales (~9 and ~3 tiles) | third scale ~25 tiles (`gwBig`, 0.046 x 0.030 cycles per tile, drifts with `uTime`) feeds the mottling and a regional tint (teal where low, indigo where high, value unchanged, only past depth 1.8) | Broad current-like regions at `wide`. Behind `uWGfx`, so `__perfAB.gfxWater = false` removes it. |
| `water3d.ts` cache key | `iso-water-v10` | `iso-water-v11` | Shader text changed. Two tests pin the key; updated (see Tests). |
| `terrain3d.ts` `applyMeadowTint` | lush weight 0.21 toward `forestFloor`, ramp field 0.46..0.26 | `MEADOW_LUSH_MAX` 0.55, ramp 0.50..0.28, target `forestFloor` x 0.80 (a damp patch is now a value step: darkest tinted vertex <= 0.86 x plain grass luma); hay unchanged (0.5..0.72, `MEADOW_WARM_MAX` 0.36) | Large damp and dry regions across open grass. `wide`. New exports `MEADOW_WARM_LO/HI`, `MEADOW_LUSH_LO/HI` (the tufts in `vegetation3d.ts` read the hay ramp from them, so tufts still follow the hay patches). Colour only, no geometry. |
| `vegetation3d.ts` `planStandTile` | one ~5-tile value field (0.82..1.08) | times a ~15-tile grove weight (0.84..1.10); an ~20-tile olive stand field pulls broadleaf area colour up to 60% toward a dry olive (`OLIVE_STAND_MIX`); conifer stands run `1.14 - 0.1 x stand` | Wood weight changes between groves: 12-tile block means of tree luma span >= 1.3x, in both LODs (the far-LOD colour inherits it through `farTreeColour`). `wide`, `coast` hills. |
| `climatePalettes.ts` | `standYoung #9cc84a` | `#90c045` | Young stands slightly less neon. |

Triangles and draw calls (frozen capture): coast 687,012 / 149 -> 687,012 / 149; wide 407,215 / 185 -> 407,353 / 185
(+0.03%); night 677,717 / 156 -> 677,717 / 156. All other bookmarks are untouched by these files' code paths except
through the water and meadow colours.

## Looked at and left alone

- Hill terraces and cream cliff bands (`downtown`, `coast` hills): read as natural limestone terraces, not stripes.
- Tan country tracks: soft, with a grass crown, not saturated.
- Night: forest teal, sea navy, shore foam separate in hue and value enough. Global night grade is the Light
  director's.
- Foam, wakes, shelf-break lip, reef, buoys, low-poly tree silhouettes.
- Orange-red pads on the promenade (`closeup`, `people`, `coast`): not terrain, not `beachLife.ts`, not `seasonProps.ts`.
  Probably a lot pad in `buildings/parksAndAttractions.ts` or `parkStyles.ts` / `waterfrontParkStyles.ts` (not mine).

## Open: sawtooth coast (not fixed)

At `zig:156,150,1.2,0.38,0` (`captures/r2/head_zig.png`) and in the `wide` baseline at the lower-left coast, the water
edge against grass is a hard sawtooth of cream-white triangular teeth, one tile apart, edges along the iso axes. It
appears at near zoom too, so it is not a far-LOD merge problem. What was measured (showcase world, tiles x 158..166,
y 152..160, chunk 10,9):

- It is a stretch where elevation-1 grass (and a 1-tile `sand` strip at x 162..163, y 155..158) meets water in a
  1-tile staircase.
- Ground vertex colours there are smooth tan or green; no ground, water or building triangle in the region is pale.
- The water mesh ends on the tile staircase (x 161, 162, 163 on rows 154, 155, 156) and the ground dips to y -0.14
  under `WATER_Y` (-0.02) along that edge. So the cream is the water shader's depth-0 sand colour plus foam showing
  through where the ground bank is below the water plane, cut along the tile triangulation.
- Likely fix: make the bank toe follow the smooth shore contour for these tiles (`naturalTileSurface` / the shore field
  in `terrainField.ts`), or stop the water shader painting cream where the ground is above water. Needs a look at the
  near LOD with `__isoDebug.focusTile(160, 154, 3)`.

## Tests

- `npx tsc --noEmit`: clean.
- New `src/__tests__/ad11LandWater.test.ts` (5 tests, ~1 s): sea lift gated by the cap and absent for shelf/lagoon,
  regional field low-frequency and inside the gfxWater branch, damp meadow a real value step and smooth, forest grove
  weight spread in both LODs.
- Run one by one with `--maxWorkers=1`, all pass: `ad11LandWater`, `meadowTint`, `waterPalette` (56, palette values
  untouched: the lift is in the shader), `gfxWater`, `gfxForest`, `wideCalm`, `gfxCliffs`, `grassTufts`, `waterShore`,
  `waterAndCivicVariety`, `educationAndSanitationPass4`.
- Two guard tests changed, both only the pinned shader cache key `iso-water-v10` -> `iso-water-v11`
  (`waterAndCivicVariety.test.ts:137`, `educationAndSanitationPass4.test.ts:538,541`); the key has to change when the
  shader text does.
- Not run (main session): `perfBudget`, the full suite, `npm run check`.
