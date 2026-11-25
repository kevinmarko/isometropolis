# weather-sky

Seasonal and weather visuals for the 3D view. Everything is cheap and uniform-driven, with no chunk rebuilds.

## What it does
- **Rain streaks / snowfall:** one `LineSegments` (4200 streaks) and one `Points` (3600 flakes). They animate in the vertex shader, inside a screen-aligned slab, so they cover any zoom and are depth-tested (they hide behind buildings and "land" on the ground). Each draws only when its amount is above 0.01.
- **Driver (`fx/weather3d.ts`):**
  - `precipitationAt()` reads `world.weather` cells (`rain` and `storm`), with distance falloff and a fade-in/out over the cell lifetime.
  - In Winter the same cells snow instead of rain, and light flurries (`WINTER_FLURRY` 0.32) fall when the sky is clear.
  - Values are smoothed per frame.
- **Wet roads:** `uWet` in the std and terrain materials. Up-facing surfaces darken. Asphalt (detected as dark, low-saturation, flat) gets a lower roughness and a sky-reflection sheen. Flat ground gets noise puddles.
- **Snow cover:** `uWinter`. Up-facing normals mix to snow, which covers roofs, tree tops and grass. Asphalt is "ploughed" and keeps about 85% of its colour. There is no chunk rebuild.
- **Cloud shadows:** a scrolling two-octave noise (`uCloud`) multiplies the albedo of the std and terrain materials. It fades out at night and in overcast weather. The water material is not patched, so the bay gets no cloud shadows.
- **Dawn fog banks:** two translucent noise planes at y=0.10 and y=0.34 that follow the camera. They are visible only when fog > 0.01, driven by `dawnFactor(dayTime)`, with a smaller contribution from rain. Terrain at elevation >= 1 occludes them, so they sit over the bay and the low coast.
- **Seasonal grade:** new GradeShader uniforms `uAutumn` (amber wash and olive-gold foliage), `uWinterG` (cool and slightly desaturated) and `uWetG` (overcast grey and dim). When overcast, the renderer also scales sun intensity by `1 - 0.5*overcast`.

## Tuning
- Constants at the top of `weather3d.ts` (`RAIN_STREAKS`, `SNOW_FLAKES`, `WINTER_FLURRY`) and the uniform defaults in the `Weather3D` constructor: `uAlpha`, `uFall`, `uLen`, `uPx`.
- Shader strings: `WX_SURFACE` (snow and wet) and `WX_CLOUD` in `materials3d.ts`. The fog look is in `FOG_FRAG`. Autumn/winter/wet grade lines are in `GradeShader` (renderer3d.ts).

## Debug
`window.__wx = { season?: 'Winter'|'Autumn'|..., rain?, snow?, fog?, wet?, winter?, cloud? }` (values 0..1) overrides the sim. `delete window.__wx` restores it. Dawn fog appears at `setDayTime(0.2)`.
Captures: `captures/weather-sky/` (`rain`, `rain_close`, `snow`, `snow_close`, `dawn`, `autumn`, `storm_wide`, `clear`).

## Files
`src/render3d/fx/weather3d.ts` (new), `src/render3d/materials3d.ts` (weather uniforms and std/terrain patches; `patchEmissive` untouched), `src/render3d/renderer3d.ts` (GradeShader uniforms/lines plus hook lines in the constructor and `render()`), `src/__tests__/weather3d.test.ts`.

## Cost (stats3D, coast shot 1440x900)
Clear: 79 calls / 518k tris. Rain: 80 calls (+1) with +368 tris (the lines count only as lines). Snow: 80 calls (+1), tris unchanged. Dawn: +2 fog draws. Frame cost for the particles is under 1 ms. The std and terrain shaders gain a few uniform-gated branches (zero cost when clear).

## Known gaps
- 3D seasons are forced to Summer for chunk geometry ("seasons disabled for 3D" in `Renderer3D.render`). That is deliberate and untouched: terrain whitening here comes from the shader, not from `seasonGrass`. Autumn only changes the grade, so tree colours do not truly change.
- Glass, metal and the emissive material do not get snow or wet effects. Water has no cloud shadows or rain rings.
- Rain particles are screen-attached, so they do not stay fixed in the world when the camera pans.
- Fog layers are flat planes, so they show a soft intersection line where buildings stand at elevation 0.
- Asphalt detection is a colour heuristic. Very dark, low-saturation roofs lose some snow cover.
