# District identity (floating names, renaming, four new specialties, street props)

Why: districts should feel like places. Each district shows its name over the map, the player can rename it by clicking the name, four new specialties give a district a character with a real (small) bonus and a real cost, and the streets inside a specialty district show it with props. Brief: `.claude/worktrees/_briefs/E_district_identity.md` (branch `feat/district-identity`).

## What the player sees
- A soft name label floats over the middle of every district of the player's civ. It fades out as the camera zooms in, never overlaps another label (the bigger district keeps its name), drops to 25% opacity while it sits over a burning building or other active incident (`LABEL_INCIDENT_ALPHA`), and is gone in Photo Mode and while the camera swings through a 90 degree turn (`src/render3d/districtLabels3d.ts`, `src/render3d/districtLabelLogic.ts`).
- Click a label to rename the district. A small text box opens over it: Enter saves, Esc cancels, an empty name keeps the box open with a red outline and an inline message under the box, "Give the district a name" (`.district-rename-msg`, `src/ui/districtRenameBox.ts`, `pointerdown` hook in `src/main.ts`). The City Hall rename path and the label click both end in `WorldState.renameDistrict`.
- Four new specialties, in the City Hall picker (`#city-district-spec`) and the district brush (`DISTRICT_SPEC_DEFS` in `src/sim/districts.ts`): Arts District, Financial District, Historic Waterfront, Night Market. A specialty that cannot be picked yet says why in plain words ("This specialty needs Age II or later.", or "needs water within 3 tiles of the district"), from `districtSpecBlocker`.
- Street props show the specialty (see Rendering).

## Rates and limits
All numbers live in `DISTRICT_IDENTITY_DEFS` and the gold tables in `src/sim/districtIdentity.ts`. They apply per district, only while the owning civ is at or past the specialty's minimum age. Existing specialties are unchanged.

| Rule | Arts | Financial | Historic Waterfront | Night Market |
|---|---|---|---|---|
| Needs | Age II (`civ.era >= 2`) | Age II | any age, water within 3 tiles of a district tile | Age II |
| Land value on district tiles | +4 | +6 | +3, and +4 more within 3 tiles of water | -2 |
| Heritage tourism multiplier | +0.05 | none | +0.07, plus the charter below (+0.06) | none |
| Labour staffing multiplier | none | +0.02 (not when blighted) | none | none |
| Gold from buildings | tourist Gold per culture venue and cafe (table below) | office Gold per bank and office (table below) | tourist Gold per quay-side shop (table below) | tourist Gold per evening shop and venue (table below) |
| Mood (happiness needs) | culture +min(8, 2 per culture venue); fun +min(4, 1 per venue) | commute -min(7, 0.8 per building); air -min(2, 0.15 per building) | culture +min(3, 0.5 per building) | fun +min(6, 1.5 per nightlife venue); air -min(5, 1 + venues); safety -min(4, 0.8 per venue) |
| Other | none | office towers count as the tech-district kind for growth | heritage charter built in: old buildings become Historic, no teardown (`canRedevelop`); ferry, dock, cruise gateway weight x1.4 (`WATERFRONT_GATEWAY_MULT`); building tier capped at 2 (`WATERFRONT_TIER_CAP`) | nightlife venue income +16% of its own `nightlifeGold`; +1.0 per evening shop |

Gold per building (Gold per tick before the existing yield weighting; `identityStructureGold`):
- Arts (tourist): museum 1.4, art_museum 1.8, natural_history_museum 1.6, opera_house 2.2, library 1.0, cathedral 1.0, amphitheater 1.2, bistro 0.6, cocktail_bar 0.6, taproom 0.5, boutique_arcade 0.8, tavern 0.5.
- Financial (office): bank 1.5, stock_exchange 3.4, office_tower 2.4, business_park 1.5, data_center 1.2, showroom 0.6, department_store 0.8.
- Waterfront (tourist): tavern 1.3, bistro 1.4, market 1.4, grocer 0.9, emporium 2.2, grand_hotel 2.7, boutique_arcade 1.1, museum 1.4.
- Night Market (tourist): market 1.7, bistro 1.4, grocer 1.0, tavern 1.5, taproom 1.5, cocktail_bar 1.5, plus a flat 1.8 for any real nightlife venue.

Trade-offs by design: Night Market costs land value, air and safety. Financial costs commute and air mood (and pays Gold, where the older Tech Office park is the Lore district: its office towers, business parks and data centers add Lore). Historic Waterfront forbids teardown and caps tiers. Arts has no direct cost (needs Age II and culture buildings to pay off).

Label constants (`districtLabelLogic.ts`): full strength at zoom 1.2 or lower (`LABEL_ZOOM_FULL`), gone at 2.8 or higher (`LABEL_ZOOM_GONE`), smoothstep between; 0.25 s fade (`LABEL_FADE_SECONDS`); 6 px minimum gap (`LABEL_GAP_PX`); 26 px lift above the district centre (`LABEL_LIFT_PX`). Names are capped at 28 characters (`DISTRICT_NAME_MAX`), trimmed, whitespace collapsed, control characters removed (`cleanDistrictName`).

## Determinism and saves
- Bonuses are recomputed every pass from `district.specialization`. Nothing new is saved for them, no `Math.random`, no calendar reads.
- Saved: `CityDistrict.customName?: boolean`, set true by a rename. It rides the district objects the snapshot already copies (`toSnapshot` / `restoreFromSnapshot` spread each district; `serialize()` writes `districts` whole), so no `setExtra` and no `schemaRevision` change. A save without it loads as "not custom" (undefined). Specialization values are strings, so an old save never contains the new ones.
- Props are a pure function of tile coordinates and zone (`districtPropPlan`), so nothing about them is saved.

## Rendering
- Labels: one mesh, one draw call (`DistrictLabels3D`, renderOrder 60, depth test and write off). All names are drawn into one 512x2048 canvas atlas (one 44 px row per district, 46 rows); the quads are one dynamic geometry with per-vertex alpha. No per-label mesh. The label update runs inside `Renderer3D.render()` right after the camera sync, so labels do not trail a pan. Sites are rescanned at most once a second or when the district list changes.
- Props (`src/render3d/buildings/districtDressing.ts`, called from `buildBuildingsChunk` after the spring cafe umbrellas): all geometry goes into the existing chunk batches, inside `detail()`, so it exists only at near zoom (zoom 0.65 and up) and costs no extra draw call. Only lots whose tile belongs to a district with one of the four specialties get props; abandoned, damaged and scorched lots get none. Props sit in the strip in front of the facade on the street side and inside the side walls. Sizes are about 2.3x the first version so they read from zoom 1.2: banner poles 0.38 tall, cafe tables 0.05 radius under parasols, planters 0.12 wide, food trucks 0.30 long, neon arches 0.32 tall and up to 0.52 wide.
  - Eligibility is by building type (`STREET_SHOPS`: market, bistro, grocer, tavern, taproom, cocktail_bar, boutique_arcade, emporium), not by zone: an office tower or bank on commercial land is not a shop.
  - Arts: banner poles with a pennant and a hanging banner (about 50% of lots), cafe tables under saturated parasols (about 55% of shops).
  - Financial: stone planters with hedges (55%), benches (35%), tall twin-head cool-white lamps (45%), and a cool uplight strip on each planter face, steady emissive 2.9 (band 2.5+), only on powered lots.
  - Historic Waterfront: cafe tables with parasols (55% of shops and of lots beside the water), brass and harbour-green lanterns (45%, 80% of lots beside the water), emissive 2.75, only on powered lots. "Beside the water" (`isWatersideLot`) means a lot side faces water, water lies within 2 tiles of the footprint, or a quay, pedestrian street, plaza or town-square / boardwalk park touches it.
  - Night Market: food truck (30%) or neon arch (30%), only on `STREET_SHOPS` and nightlife venues (and the evening shops of `isNightMarketVenue`), never on offices or houses. Because a Night Market usually holds few real shops, apartments, townhouses, villas, houses, department stores, showrooms and hotels (`LANTERN_STRING_HOSTS`) get a string of paper lanterns across the frontage (40%) instead; offices, banks, industry and civic buildings get nothing. Neon emissive 1.5 (band 0.90 to 2.0), only on powered lots, otherwise dark.
  - The percentages are the constants in `PROP_CHANCE`.
- A specialty (or architecture theme) change is part of the chunk signature (`districtSigMap` folded into `computeChunkSignature` in `renderer3d.ts` for the tiles of each chunk), so it rebuilds exactly the chunks that hold that district's tiles, and clearing the specialty removes the props, with no `invalidateAll`. `WorldState.setDistrictSpecialization` still calls `markAllRenderDirty()` to start the scan.

## Tests
- `src/__tests__/districtSpecialties.test.ts` (14 tests): definitions, old specialties untouched, per-specialty measurable change against a `general` district (gold, land value, tourism, staffing, mood, nightlife gold), every bonus small (land value within 8, gold under 1.25x), Age I does nothing, waterfront land value and tier cap, teardown protection, gateway weight, blockers, name cleaning.
- `src/__tests__/districtLabelLogic.test.ts` (18 tests): fade monotone over a zoom sweep, Photo Mode and swing hide, no overlaps across 8 dense layouts of 60 labels, priority and tie rules, input-order independence, picking, label sites on district tiles, incident ghosting, rename validation, rename round trip through `serialize`/`deserialize` and through JSON snapshot, old save without `customName`.
- `src/__tests__/districtProps.test.ts` (23 tests): only inside the district, only in near-detail LOD (core and far batches unchanged), nothing when no tile is in the district, deterministic, emissive bands, nothing lit on unpowered lots, bounded plans, shop-type eligibility (no night market props or cafe tables on office towers), waterside widening.
- `src/__tests__/districtChunkSignature.test.ts` (5 tests): a specialty or theme change changes the signature of exactly the chunks that hold the district, clearing it restores the old signature, each specialty is distinct, the full dirty scan queues the chunk.
- `src/__tests__/districtPropsBudget.test.ts` (5 tests): on the showcase city, the props add triangles but stay within 8000 for a 48-lot district (measured 2026-12-12: Arts +5166 over 78 lots, Financial +7955 over 78, Historic Waterfront +5005 over 29, Night Market +3340 over 78).
- `src/__tests__/districtRenameBox.test.ts` (2 tests): the empty-name message shows and clears, and is removed with the box.
- None is in `HEAVY_TESTS`; each file ran in under 3 s on the author's Mac (14: 1.8 s, 16: 2.3 s, 20: 0.9 s).

## Playtest
Not done by the author of this branch. Nothing here was looked at in a browser.

## Known limits
- Not measured: frame time and label atlas upload cost. Props triangle counts are measured in `districtPropsBudget.test.ts`; draw calls do not change (props go into the existing chunk batches). The "at most one draw call" and "no meaningful added draw calls" claims come from the code structure (one label mesh; props in existing batches), not from a profile.
- **Visual QA (2026-12-26, Chrome Metal on `:5190`, `feat/player-tools-camera-ux`):** Inspected `"Midtown Deco Core"` and `"Bayshore District"` floating pills in the showcase city at day (`0.38`) and night (`0.94`). Confirmed crisp legibility over towers and terrain, clean hide in Photo Mode, and fade-out when zooming in. Verified via real CDP mouse/keyboard clicks: clicking `"Midtown Deco Core"` in Inspect mode opened `input.district-rename-input` dead-center over the label (`406, 322, 170×28`), empty Enter kept it open with `#district-rename-msg` (`"Give the district a name"`), renaming to `"Midtown Arts"` saved and closed cleanly, and clicking the label while `civ_road` was armed did not open the rename box (tool keeps the click). Note: because `DistrictLabels3D` steps fade alpha using `timeSec`, calling `__isoDebug.freezeTime(t)` right after leaving Photo Mode or a swing keeps labels hidden until time advances again.
- Prop look was reviewed in a browser on the showcase city (2026-12-12) and enlarged about 2.3x after the first review found them nearly invisible; props stand on the street side of each lot, so from a given camera angle the lots that face away hide theirs behind the building (rotate the camera to see them).
- Eras in code run 1 to 3 (`EraId`), so "Age II or later" means `civ.era >= 2`; the HANDOFF text mentions more ages.
- Labels do not show for other civs' districts.
- Labels are pure WebGL quads, so there is no DOM hover cursor or tooltip ("Click to rename"); a hover hint needs a `pointermove` hook in `src/main.ts` that calls `districtLabels.pick`.
- While the Zones overlay or the district paint / erase tools are active the 2D centroid labels of `sprites.ts` (name plus specialty badge) are drawn; the 3D labels step aside (`Renderer3D.districtLabelsLegacyShown`, set by `src/main.ts` each frame) so the two sets never overlap.
- Labels hide while the camera swings through a 90 degree turn and fade back in afterwards.
- `shotMode` in `__isoDebug` only pauses the sim; labels hide on the real Photo Mode flag, not on it.
- The sim bonuses are plumbed through `civAi.ts` (`accumulateStructureCount`, `highestSupportedTier`, two tech-district checks), `citySystems.ts` (land value), `tourism.ts`, `happiness.ts` and `neighborhoods.ts`, not only `neighborhoods.ts`.
- The City Hall picker's one-line strings are long; they are shown as the existing hint line.
