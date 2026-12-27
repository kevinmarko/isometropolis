# AD14 — Multi-Climate & 4-Season Real-GPU Sweep + Living City Atmosphere

Date: 2026-12-26  
Hardware: Apple M5 Max (macOS Chrome headless, ANGLE Metal WebGL2, 1280×800)  
WebGL / Page Errors across all 9 captures: **0**

## Changes Landed

1. **Winter Snow on Building-Side Lawns & Yards (AD13 follow-up)**
   - Added `seasonalLawnCol(col)` in `src/render3d/buildings/kit.ts` driven by the existing `setLotSeason(season, snowy)` chunk-build hook (returns exact `col` in `'Summer'` so Summer chunk geometry stays byte-identical).
   - Wired `seasonalLawnCol` into `lawn()` (`kit.ts`), `hardstand()` verges (`src/render3d/buildings/logisticsVariants.ts`), `buildParkAndRide` median strips (`logisticsVariants.ts`), and `buildDriveUpBank` medians (`src/render3d/buildings/commerceVariants.ts`).
   - Verified zero draw-call overhead and clean snow-white coverage on `temperate_winter` and `nordic_winter` captures.

2. **Seasonal & Weather Civic Micro-Life (0 `ARCHETYPE_IDS` changes; stays 91)**
   - **Blizzard snowplows & salt trucks** (`src/render3d/dynamic/streetLife.ts`): added `isBlizzardActive(state)` activating snowplows during active blizzards (`warning`/`impact`/`recovery` or heavy `__wx.snow >= 0.45`) and surging fleet limit from 12 to `SNOWPLOW_CAP` (24).
   - **Harbor tugboats** (`src/render3d/dynamic/tugboats.ts`, wired in `src/render3d/dynamic3d.ts`): zero-idle-cost `InstancedMesh` pool (`TUG_CAP = 24`) escorting `cargo_ship` units approaching/berthing near `cargo_seaport`, `cargo_quay`, or `quay` (validated on navigable water, wakes + warm dusk/night cabin lights).
   - **Animated rain puddles & ripples** (`src/render3d/materials3d.ts`, `src/render3d/water3d.ts`): enabled `WX_GROUND_RIPPLES` on paved `WX_SURFACE` roads/plazas (preserving `std-wx1-side`) and upgraded open-water `uWaterRain` ripples to 3 staggered rings at `0.24` sheen (preserving `iso-water-v11`).
   - **Spring/Summer outdoor café patrons** (`src/render3d/dynamic/kineticInfra.ts`): zero-idle-cost `InstancedMesh` pool (`cafePatronCap = 192`) on finished `bistro`, `market`, `cafe_promenade`, and selected commercial street frontages strictly at street zoom (`!farLod`), Spring/Summer, dry weather, and `nightFactor < 0.72` (Summer static chunks untouched).

3. **Dawn / Golden-Hour Specular & Harbor Water Reflections**
   - `src/render3d/materials3d.ts`: rose-gold dawn and amber golden-hour grazing specular sweeps on glass curtain walls (`0.22 → 0.62`) and metal spires (`0.24 → 0.54`) using the already-bound `uHour` uniform (0 new uniforms, preserves cache keys).
   - `src/render3d/water3d.ts`: lifted `dawnW` warmth (`0.55 → 0.82`), richer `sunPathGlow`, and sunlit facade tinting on daytime building shore reflections (`warmReflTint`), preserving `iso-water-v11` and `uWGfx` branch count (`3`).
   - `src/render3d/dynamic/eventFx.ts`: rocket climb water-shimmer dot, 3 rippling harbor-water `flatDisc` spark reflections beneath over-water bursts, subtle colored water washes beside coastal parade floats, and night regatta gate-lamp water shimmers (0 extra draw calls; reuses `this.add`).

4. **Multi-Climate & 4-Season Pass**
   - `src/render3d/roads/countryTrack.ts`: climate-aware `seasonK` scaling in `verdureAt` so Arid and Tropical dirt-road verges keep natural sand/scrub hues instead of Temperate autumn/spring green tints.
   - `src/render3d/terrain3d.ts`: lowered & tightened Nordic/Alpine summit snow line (`3.7 → 3.05`, sharper drift noise), plus smooth Arid moisture-to-oasis greening (`moisture 58..86`) inside `applyMeadowTint`.
   - `src/render3d/climatePalettes.ts`: crisp Tropical / `atoll_lagoon` coral-reef shallows clarity within `WATER_SAT_CAP`.

## Real-GPU Apple M5 Max Capture Summary

| View | Climate / Season / Time | Triangles (initial stream) | Notes |
|---|---|---|---|
| `temperate_winter` | Temperate · Winter · `0.38` | 712,441 | Building-side lawns/verges now snow-white; strong road/building separation |
| `temperate_autumn` | Temperate · Autumn · `0.42` | 555,623 | Warm russet/amber hillsides & meadows balanced without saturation clipping |
| `temperate_spring_cafe` | Temperate · Spring · `0.40` | 629,787 | Sakura street trees and sunlit boardwalk/plaza readability |
| `temperate_dawn` | Temperate · Summer · `0.22` | 694,564 | Soft warm grazing glow on waterfront glass & harbor shallows |
| `temperate_golden` | Temperate · Summer · `0.68` | 694,564 | Rich amber curtain-wall & river shimmer highlights |
| `arid_summer` | Arid · Summer · `0.42` | 557,113 | Cohesive desert sand, oasis transitions & matching dirt-road verges |
| `nordic_winter` | Nordic · Winter · `0.40` | 558,171 | Crisp alpine snow line, dark conifer contrast, clear glacial water |
| `tropical_summer` | Tropical · Summer · `0.40` | 694,956 | Luminous turquoise coral-reef shallows cleanly separated from deep bay |
| `temperate_rain` | Temperate · Summer (Rain) · `0.42` | 693,786 | Clean wet asphalt darkening & rain-ripple surface sheen |

## Follow-Ups / Observations
- Completed dawn vs golden-hour separation: tuned dawn shadow/sky/fog/reflection fills in `src/render3d/core/environmentLighting.ts` (`C_HEMI_SKY_DAWN #a8b4e8`, `C_HEMI_GND_DAWN #635d78`, `C_SKY_TOP_DAWN #6688c8`, `C_SKY_HOR_DAWN #f2b8bc`, `C_FOG_DAWN #d8c2d6`, `C_REFL_DAWN #a4b2e2`, `C_GRADE_SH_DAWN #443e78`) and added cool rose-lavender shadow fill + rose scatter in `GradeShader` (`src/render3d/core/postfxConfig.ts`). Verified at peak dawn (`0.19`) vs peak golden hour (`0.68`) on Apple M5 Max Metal WebGL2 with 0 errors.
- Animated rain ripples and tugboats read best live in motion / close street zoom.
