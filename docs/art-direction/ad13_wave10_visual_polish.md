# AD13 — Wave 10 Visual Polish (Two Art Directors)

Two independent art directors reviewed the Wave 10 additions (`baef9d08`) across five standard bookmarks (`artReview.mjs --dpr 2 --metrics --freeze` on Apple M5 Max Metal GPU) and five focused close-ups (`winter_ponds_cranes`, `autumn_park`, `summer_beach`, `era_commerce_day`, `era_commerce_night`). This pass lands their budget-safe upgrades across 12 files on branch `render3d/wave10-art-directors` with zero extra draw calls and `0.0%` triangle delta.

## Art Director 1 — Landscape, Meadows & Seasonal Micro-Life

- **Frozen ponds, rinks & snow contrast** (`parkStyles.ts`, `waterfrontParkStyles.ts`, `seasonProps.ts`, `terrain3d.ts`):
  - Deepened frozen formal-garden lily pond, Zen Koi Pond, and ice-rink sheet ice from `#b9e4f5` to `#76b3d1` (raised rink deck top `#9fd1e8`) so ice separates cleanly from winter snow.
  - Darkened frozen pond curbs from `#d8e4ec` to weathered granite `#8292a1` with a thin `#c9d6e0` snow-dust top lip (stepping stones on frozen Zen Koi Pond also shifted from `#e5edf2` to `#c9d6e0`).
  - Enlarged `farOnly` rink skaters (`0.020 × 0.042 × 0.016` → `0.026 × 0.050 × 0.020`).
  - Modulated snowy winter terrain in `seasonGrass` using `pal.snowShade` and `fbm2` (`0.76 + drift * 0.07`, keeping `applyMeadowTint` returning exact `c` on snowy winter so `meadowTint.test.ts` and `meadowBiomeTint.test.ts` remain green).
- **Park variant sync & bridge-clear skaters** (`kineticInfra.ts`):
  - Replaced the mismatched 4-variant formula on classic parks with `pocketParkStyleIndex(tx, ty, t.variant)` (9 styles, matching `buildings3d.ts:129`) and removed the unused `stratifiedIndex` import.
  - Kept frozen Zen Koi Pond skaters inside one bridge-clear half-basin oval (`vOffset = ±0.080 * ck`, `rz = 0.024 * ck`, `maxSkaters = 2`) so skaters never clip through the arched cedar footbridge (`|v| <= 0.04 * ck`).
- **Summer beach swimmers** (`kineticInfra.ts`):
  - Raised `beachSwimmerCap` from `48` to `96` and prioritized shoreline tiles adjacent to `beach_resort` / `beach_boardwalk` ahead of a wild-sand reserve pass so central/southern coves are never starved by northern beaches.
  - Enlarged the swimmer silhouette (foam ring `r = 0.064`, shoulders `0.044`, bright cap `0.022`) bobbing at `WATER_Y + 0.008 + sin(...) * 0.004`.
- **Meadow moisture & upland warming** (`showcaseCity.ts`, `terrain3d.ts`):
  - Seeded smooth low-frequency `fbmN` `moisture` across `createShowcaseMetropolis()` (`26..82` on grass, `68..88` on fertile/forest) to move open plains out of `applyMeadowTint`'s `[45, 55]` neutral deadband.
  - Strengthened upland plain warming in `applyMeadowTint` (`0.16` → `0.22` weight, `0.35` → `0.48` `pal.dryGrass`).
  - Kept `src/sim/mapPresetLayouts.ts` intentionally untouched because `src/__tests__/mapPresets.test.ts` fingerprints `t.moisture` across all 10 pinned map presets.
- **Autumn leaf drifts & park particle priority** (`seasonProps.ts`, `seasonalParticles3d.ts`):
  - Deepened `AUTUMN_LEAF_PATCHES` to `#9c3820`, `#bd5626`, `#cc842a`, `#7e2e1d` to contrast against khaki autumn turf, skipped `beach_boardwalk` and `sports` park styles, switched from isolated rectangles to clustered multi-lobe drifts hugging corners/edges, and raised the Y-step (`0.0002` → `0.0012`).
  - Added `priority?: boolean` on `SeasonalEmitter` for urban `park` tiles (Spring & Autumn), emitting up to `600` priority particles unthrottled before throttling remaining forest emitters inside `MAX_SEASONAL_PARTICLES = 1800`; bumped `mode === 0` `sizeArr` from `3.4` to `4.4`.
- **Compact construction crane legibility** (`constructionAnim.ts`, `constructionSite3d.ts`):
  - Boosted compact crane cross-section (`scaleX/Y = Math.max(0.75, jibScale * 1.4)`, `scaleZ = jibScale`), shifted compact hue to crisp amber-orange `0xd97706`, and thickened compact masts (`mastW`: `0.026` → `0.031`, `leg`: `0.006` → `0.007`).

## Art Director 2 — Era Commerce & Merged-Lot Architecture

- **Shader emissive-band hygiene** (`commerceVariants.ts`, `modular.ts`, `logisticsVariants.ts`):
  - Moved facade windows off the steady `2.5+` beacon band into the `0.12–0.228` office schedule: `buildPalazzoBank` (`2.68` → `0.195`), `buildBrickBourse` (`2.68`/`2.58` → `0.195`/`0.185`), `buildMarket` brick arcade (`2.54` → `0.195` on `f.b.g`), `buildBank` brick arcade (`2.54` → `0.195` on `f.b.g`), `buildGoodsShed` side windows (`2.68` → `0.195`).
  - Moved `buildMarket` and `buildBank` cupola windows onto `f.b.g` at steady `2.55` (keeping steady architectural glow without occupying `f.b.e`), dialed `buildDriveUpBank` glass cube from `2.55` → `2.36` (so pylon `2.92` and canopy downlights `2.78` lead), `buildCrossDock` skylight `2.52` → `2.28`, and `buildDecoGarage` ribbon `2.75` → `2.58`.
- **Era 5 sedum roof anti-camouflage & grounded skylight** (`modular.ts`, `commerceVariants.ts`):
  - Shifted Era 5 green roofs on `buildMarket` and `buildDriveUpBank` to deeper, cooler sedum `#557f52`.
  - Framed `buildMarket` Era 5 roof with a raised `#e8e4da` parapet (`0.026` tall, `0.018` thick flush at `slabY + 0.022`) and seated the ridge skylight on a dark-steel curb (`slabY + 0.022..0.030`, glass starts at `slabY + 0.030`, removing the 2 mm float).
  - Widened `buildDriveUpBank` `roofEdge` from `0.022` to `0.034` in crisp white `#ecebe6`, and added a lit walk-up kiosk ATM screen (`e: 2.65` in `detail()`).
- **Lifted dark roofs, pads, carports & plazas** (`commerceVariants.ts`, `logisticsVariants.ts`):
  - `buildJewelBoxBank`: main flat roof lifted from `shade(brick, 0.7)` to `wc(P.flatRoof[1])` with disjoint `roofEdge` frame above cornice; added sandstone-rimmed skylight & compact HVAC unit inside `detail()` on the annex roof.
  - `buildTradingPavilion`: plaza lifted from `wc(P.modern[3])` to `wc(P.paving)`.
  - `buildGoodsShed`: slate roof lifted from `P.slate` to `#607082`.
  - `buildCrossDock`: pad lifted from `#646a72` to `#737982`, dock doors from `DARK` to `#3c434d`, and truck-apron lane stripes widened from `hu >= 0.9 && hv >= 0.9` to `hu >= 0.9 || hv >= 0.9` (keeping the corner staging crate gated to `2×2+` so `1×2` stays within its `300`-triangle budget).
  - `buildDecoGarage`: roof deck lifted from `#5d646e` to `#838890`.
  - `buildParkAndRide`: solar `PV` lifted from `#2b3d5a` to `#3f5c87`, hardstand to `#595e66`, bus shelter roof to `#59616c`.
- **Era 1–5 progression gaps** (`modular.ts`):
  - `buildMarket`: widened Era 4/5 modern/eco hall from `variant === 0` to `variant <= 1` and gave Era 3 stalls dark-steel valances (`P.steelDark`).
  - `buildTavern`: gave Era 4 & 5 (`style === 'glass'`) crisp `P.steelDark` trim.
  - `buildBank`: added an Era 4 modernist concrete/limestone + `P.steelDark` flat-parapet branch (reusing the skylight pyramid) and shifted Era 5 podium to `P.modern[1]` + `P.steelDark`.

## Before / After Verification (Apple M5 Max Metal GPU, DPR 2)

Command: `node tools/artReview.mjs --shots wide,coast,downtown,closeup,night --base baef9d082d8e47dd8233a16f5e2e49775410366a --dpr 2 --metrics --freeze`
Captures: `captures/art-review/2026-12-27T01-00-11/` (zero errors, zero WebGL warnings).

| Shot | Draw calls (base → head) | Base tris | Head tris | Tri delta | Sharpness Δ | Mean Δ | SD Δ | Bright Δ |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `coast` | 151 → 151 | 685,522 | 685,522 | 0.0% | +0.1% | +0.1% | +0.1% | +0.1% |
| `downtown` | 140 → 140 | 703,621 | 703,621 | 0.0% | +0.0% | +0.0% | +0.0% | +0.1% |
| `closeup` | 127 → 127 | 616,223 | 616,223 | 0.0% | +0.0% | +0.0% | +0.0% | -0.1% |
| `wide` | 189 → 189 | 404,484 | 404,482 | -0.0% | +0.2% | +0.2% | +0.3% | -0.0% |
| `night` | 158 → 158 | 676,157 | 676,157 | 0.0% | +0.0% | +0.1% | +0.0% | -0.0% |

Focused close-up checks (`captures/wave10-ad-after/`, 0 errors/warnings):
- `wide_compare.png`: moisture/elevation meadow variation visibly breaks up flat green plains around the city at zero draw-call cost (`-2` tris).
- `winter_ponds_cranes.png`: softer drifted snow shading, crisp blue-ice/granite pond contrast, and punchier amber-orange compact derrick cranes.
- `autumn_park.png`: clustered rust/crimson/amber leaf drifts hug park edges and read cleanly against autumn turf.
- `era_commerce_day.png` / `era_commerce_night.png`: clearer Era 1–5 silhouette separation, lifted garage/bank/depot roofs, framed Era 5 sedum roof with grounded skylight, and calmer facade windows at night.

## Noted Future Follow-Ups

- `buildDriveUpBank` and `buildDecoGarage` draw grass verges via `hardstand(..., wc(P.lawn))` inside the static solid batch rather than terrain vertices, so those two yard strips stay green in snowy Winter until a future `seasonGrass`/snow-cover pass tints building-side lawns.
