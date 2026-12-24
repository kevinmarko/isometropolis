# AD11: light and atmosphere (round 4)

Scope: the lighting rig, sky, fog, grade and post-fx wiring (`renderer3d.ts`), the terrain moonlight (`materials3d.ts`).
Everything below was looked at in captures (day, dawn, golden hour, twilight, night, world edge) before anything was
changed. The grade touches every pixel, so the changes are small and each constant is listed with its old value.

## Verdict on the look before this pass

- **Day** was already good: bright toy-city mood, readable tree shadows, lit and shaded faces separated (the earlier
  `SIDE_SHADE_DAY` work). Offline previews of more shadow tint / contrast / saturation (+0.04 to +0.05) were barely
  visible, so the day grade was left alone. A first attempt at a stronger key/fill ratio (sun 3.0 to 3.25, hemisphere
  0.46 to 0.42) made every colour 4 to 8 percent darker (forest -8 percent, city core -5 percent) for a gain you had to
  crop to see; it was reverted.
- **Golden hour (0.72), twilight (0.79) and blue hour (0.85)** read well, with no muddy mids or hard steps. Left alone.
- **Dawn (0.15 to 0.24)** was the weak phase: a neutral, slightly green, slightly dull day, with no sunrise warmth.
- **Night** downtown was already strong and was kept. The land was too dark to separate from the sea: the contrast
  pivot at 0.5 crushed every dim pixel, and the meadow's moon fill was small.
- **World edge at night**: the sea edge melted into the sky (horizon haze almost the same blue as the water).

## Changes (all uncommitted)

| # | File | Constant | Old | New | Seen in |
|---|------|----------|-----|-----|---------|
| 1 | `renderer3d.ts` | `C_SUN_DAWN` | `#ffcfb0` | `#ffc298` | dawn |
| 2 | `renderer3d.ts` | GradeShader dawn multiply | `(1.04, 0.97, 0.96) * 0.65` | `(1.07, 0.975, 0.935) * 0.75` | dawn |
| 3 | `renderer3d.ts` | GTAO `blendIntensity` | 1.0 all day | `AO_BLEND_DAY` 1.22 by day, back to 1.0 by night (`gtaoBlendFor(nightVis)`) | downtown, coast |
| 4 | `renderer3d.ts` | `g.uContrast` | 0.12 (cleanGrade) / 0.08 | day unchanged; eases to `NIGHT_CONTRAST` 0.085 (0.065 without cleanGrade) at full night | night |
| 5 | `materials3d.ts` | `MOON_FILL` | `[0.06, 0.099, 0.16]` | `[0.09, 0.1485, 0.24]` (x1.5) | night |
| 6 | `renderer3d.ts` | `C_SKY_HOR_NIGHT` | `#1a2a58` | `#2a4682` | world edge at night |

Why:

1. and 2. The dawn sun is rosier and lower in colour, and the dawn grade pushes a little more red and less blue, so
   sunrise reads as sunrise and not as a pale day. Weight and tint stay inside the existing `uDawn` window, so noon and
   dusk are unchanged.
3. Contact shadows under eaves, at building feet and at tree bases deepen about 22 percent by day. The blend returns to
   1.0 as night falls so lit windows stay clean. Day mean luma moves by about -1.5 percent.
4. By day the grade is untouched. At night the contrast pivot no longer crushes forest, meadow and sea; windows and
   lamps are unchanged (their pixels sit well above the pivot).
5. Terrain moonlight only (the water has its own moonlit shader, owned by the Land director, and was not touched).
   The meadows now rise above the sea and the forest reads as a separate mass.
6. The night horizon is lighter, so the dark sea has an edge to read against at the map border.

New exports: `AO_BLEND_DAY`, `NIGHT_CONTRAST`, `gtaoBlendFor()` (all in `renderer3d.ts`). New test
`src/__tests__/adLight.test.ts`.

## Numbers (night, 22:00 capture, mean of region, 0 to 255)

| Region | Before (R,G,B) | After |
|--------|----------------|-------|
| Forest (top left) | 9.7, 24.8, 31.6 | 11.3, 27.1, 34.6 |
| Terrain (middle) | 17.2, 35.6, 55.3 | 20.8, 41.7, 61.3 |
| Sea (bottom left) | 2.6, 10.4, 39.2 | 3.2, 11.1, 39.8 |
| Downtown windows | 64.8, 67.8, 78.0 | 65.4, 68.6, 79.4 |
| Frame mean luma / p99 | 0.151 / 0.843 | 0.161 / 0.831 |

Day and dawn (whole map frame, mean luma): coast 0.385 to 0.379 (-1.6 percent), downtown 0.398 to 0.392, dawn 0.370 to
0.363 with the green channel down 3 percent and blue down 4 percent (warmer), dusk 0.368 to 0.363 (look unchanged).

Triangles and draw calls are identical to baseline in every shot (no geometry or pass was added).

## Looked at and deliberately left alone

- Day key/fill, exposure, saturation, vignette, shadow and highlight tint (see verdict).
- Golden hour, twilight, blue hour: already good.
- Night downtown close-up: warm cream windows, bloom modest, no clipping to white.
- World view and map edge by day: clean sky gradient, thin brown diorama lip, fine.
- Weather and seasonal particles: not touched (not cheap to verify with the capture budget).
- Bloom: strength and threshold unchanged. At wide night zoom a few white discs appear at bridge ends and floodlights;
  those are emissive accents and light dots (`dynamic/lightDots.ts`), not the bloom pass.

## Risks

- The AO blend and the night contrast are global. Other directors tune albedo, so the lead should look at the
  integrated build once; both are one constant each (`AO_BLEND_DAY`, `NIGHT_CONTRAST`).
- No kill switch: `perfFlags.ts` is not in this director's files.
- SwiftShader captures are flatter than a real GPU; the AO bump will read a little stronger on hardware.

## Found but not mine

- Wide zoom (0.55): moire-like diagonal stripes on tall building facades near "Midtown Deco Core" (buildings).
- Wide night: white light-dot discs at bridge ends (`src/render3d/dynamic/lightDots.ts`).

## Tests

`npx tsc --noEmit` clean. One file per command with `npx vitest run --maxWorkers=1`: adLight (5), cleanGrade (4),
gfxLight (10), nightLights (17), faceShadeAndPostfx (6), graphicsPass2 (4), graphicsPass3 (4), pr62ReviewFixes (7),
gtaoCrisp (7), edgeAccent (20), composerAa, aaSharpen (21), weather3d (11), render3dBlackoutAndPostfx (9), wideCalm,
crispShadow (7), smoke (9), lighthouseBeamSoft (3), railGrade (7), perfBudget (18): all pass. No existing test needed an
edit.
