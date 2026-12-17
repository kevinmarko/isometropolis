# Night lights

## Built
- **Window light schedules (shader only, no chunk rebuilds).** `patchEmissive` in `src/render3d/materials3d.ts` now takes an `uHour` uniform (set from `setMaterialsDayTime(dayTime)` in `renderer3d.updateLighting`). Each emissive pane hashes its own `aEmis` and vertex colour (both constant per pane) and compares that against `winOffFrac(hour, officeHint)`.
  - Residential: dark fraction ramps from 22:48 to 72% by about 01:30, recovering to ~0 by about 04:00.
  - Office: ramps from 17:30 to 92% dark by 23:30, so a few stay lit. Recovers 05:00 to 07:00.
  - Office hint comes from existing data: world height (`vWPos.y`, tall tiers) plus cool-white window hue. No new attribute.
  - Panes with `aEmis >= 0.9` (lamps, signs, bridge lights, floodlights) are never scheduled; the fully-lit slabs (0.8) and shops dim at 35% of the rate. Off panes are re-darkened to a glass tone so they do not show the pale lit vertex colour.
  - CPU mirror: `windowOffFraction(hour, office)` (kept in sync by `nightLights.test.ts`).
- **Car head/tail lights**: already present (`addHeadAndTailLights` in `dynamic/models.ts`, HDR emissive via `dynamic/materials.ts`, plus curved night trails in `trails.ts`). Left as is; a ground beam wedge was not added because the dynamic material tints by vertex colour and a pale quad would show in daylight.
- **Lamp pools**: existing instanced additive pools in `renderer3d` (`MAX_LAMP_POOLS`) judged good at night captures, unchanged.
- **Bridge cable lights**: a warm 0.032 emissive bulb at every hanger top on both main cables (`roads/bridges.ts`, `C.cableLight`).
- **Lava lakes** ([review-fix], `terrain3d.ts`): lava tiles are drawn per vertex (heat ramp: cooled crust at the shore, molten inside) into the emissive batch with tag 3.1 to 3.72 (the steady own-colour band), so they glow at night in their own colour and show no glow by day; a basalt rim darkens the vertices within about a tile of the lake, and `vegetation3d.ts` plants no trees within 2 tiles of lava.
- **Landmark floodlights**: `floodlights(lot, ...)` in `buildings/landmarks.ts` (exported). Four or five ground fixtures with an upward spill strip, only when `lot.lit > 0` and not abandoned/damaged. Applied to Grand Central and Opera House.

## Tuning
Edit the ramps in `windowOffFraction` and the matching GLSL `WIN_SCHEDULE_GLSL` (both). Bridge bulb size/spacing: the `gEmis.box` call in `emitSuspensionTile`.

## Known gaps
- Town hall (`civic.ts`) and wonders (`wonders.ts`) are not floodlit; call the exported `floodlights()` from those builders.
- Per-pane hash is not floor-correlated, and far-LOD merged bands hash per run.
- No headlight ground beams.

## Readable night streets (2026-12-12)

This replaces the lamp-pool and headlight notes above. Streets were unreadable at night because pools had a very steep
falloff, the night grade pushed dim amber light toward blue, and car light dots were under a pixel. Now: wider pools
with a soft skirt, dim amber stays amber at night, one faint wash quad per powered street tile
(`render3d/streetGlow.ts`, one draw call), headlight cones and tail glow per road vehicle
(`dynamic/headlightPools.ts`, one draw call). Day is unchanged. Checked by eye after the round-bloom fix (2026-12-13, `captures/fu3/G/`): low quality (no bloom pass at all, so no halo squares; cheaper than medium/high), rain and snow at night, and a classic `regional_airport` in snowy Winter all look right; no code change was needed.

## Round bloom halos (follow-up fix)
Tiny bright lights (bridge cable and hanger LEDs, harbour buoy lamps) used to show a faint hard SQUARE glow at night.
Cause: three's `UnrealBloomPass` blur uses `sigma = kernel radius` but only samples `radius - 1` taps, so each blur is
almost a flat box and a one or two pixel light bloomed into a box. `renderer3d.ts` now replaces the blur taps with
`bloomBlurCoefficients(radius)` (`materials3d.ts`, sigma = 0.45 x radius), which gives a round, soft halo of about the
same reach. Applies to every light, not just these; emissive bands are unchanged. Checked at zoom 1.15 and 2.4 on the
bridges view and a harbour (`captures/followups/R/`).

