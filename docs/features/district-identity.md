# District identity (floating names, renaming, four new specialties, street props)

Why: districts should feel like places. Each district shows its name over the map, the player can rename it by clicking the name, four new specialties give a district a character with a real (small) bonus and a real cost, and the streets inside a specialty district show it with props. Brief: `.claude/worktrees/_briefs/E_district_identity.md` (branch `feat/district-identity`).

## What the player sees
- A soft name label floats over the middle of every district of the player's civ. It fades out as the camera zooms in, never overlaps another label (the bigger district keeps its name), and is gone in Photo Mode and while the camera swings through a 90 degree turn (`src/render3d/districtLabels3d.ts`, `src/render3d/districtLabelLogic.ts`).
- Click a label to rename the district. A small text box opens over it: Enter saves, Esc cancels, an empty name keeps the box open with a red outline (`src/ui/districtRenameBox.ts`, `pointerdown` hook in `src/main.ts`). The City Hall rename path and the label click both end in `WorldState.renameDistrict`.
- Four new specialties, in the City Hall picker (`#city-district-spec`) and the district brush (`DISTRICT_SPEC_DEFS` in `src/sim/districts.ts`): Arts District, Financial District, Historic Waterfront, Night Market. A specialty that cannot be picked yet says why in plain words ("This specialty needs Age II or later.", or "needs water within 3 tiles of the district"), from `districtSpecBlocker`.
- Street props show the specialty (see Rendering).

## Rates and limits
All numbers live in `DISTRICT_IDENTITY_DEFS` and the gold tables in `src/sim/districtIdentity.ts`. They apply per district, only while the owning civ is at or past the specialty's minimum age. Existing specialties are unchanged.

| Rule | Arts | Financial | Historic Waterfront | Night Market |
|---|---|---|---|---|
| Needs | Age II (`civ.era >= 2`) | Age II | any age, water within 3 tiles of a district tile | Age II |
| Land value on district tiles | +4 | +6 | +3, and +4 more within 3 tiles of water | -2 |
| Heritage tourism multiplier | +0.05 | none | +0.04, plus the charter below (+0.06) | none |
| Labour staffing multiplier | none | +0.02 (not when blighted) | none | none |
| Gold from buildings | tourist Gold per culture venue and cafe (table below) | office Gold per bank and office (table below) | tourist Gold per quay-side shop (table below) | tourist Gold per evening shop and venue (table below) |
| Mood (happiness needs) | culture +min(8, 2 per culture venue); fun +min(4, 1 per venue) | commute -min(4, 0.5 per building) | culture +min(3, 0.5 per building) | fun +min(6, 1.5 per nightlife venue); air -min(5, 1 + venues); safety -min(4, 0.8 per venue) |
| Other | none | office towers count as the tech-district kind for growth | heritage charter built in: old buildings become Historic, no teardown (`canRedevelop`); ferry, dock, cruise gateway weight x1.25 (`WATERFRONT_GATEWAY_MULT`); building tier capped at 2 (`WATERFRONT_TIER_CAP`) | nightlife venue income +10% of its own `nightlifeGold`; +0.6 per evening shop |

Gold per building (Gold per tick before the existing yield weighting; `identityStructureGold`):
- Arts (tourist): museum 1.4, art_museum 1.8, natural_history_museum 1.6, opera_house 2.2, library 1.0, cathedral 1.0, amphitheater 1.2, bistro 0.6, cocktail_bar 0.6, taproom 0.5, boutique_arcade 0.8, tavern 0.5.
- Financial (office): bank 2.0, stock_exchange 4.5, office_tower 3.2, business_park 2.0, data_center 1.6, showroom 0.8, department_store 1.0.
- Waterfront (tourist): tavern 0.7, bistro 0.8, market 0.8, grocer 0.5, emporium 1.2, grand_hotel 1.5, boutique_arcade 0.6, museum 0.8.
- Night Market (tourist): market 1.0, bistro 0.8, grocer 0.6, tavern 0.9, taproom 0.9, cocktail_bar 0.9, plus a flat 1.0 for any real nightlife venue.

Trade-offs by design: Night Market costs land value, air and safety. Financial costs commute mood. Historic Waterfront forbids teardown and caps tiers. Arts has no direct cost (needs Age II and culture buildings to pay off).

Label constants (`districtLabelLogic.ts`): full strength at zoom 1.2 or lower (`LABEL_ZOOM_FULL`), gone at 2.8 or higher (`LABEL_ZOOM_GONE`), smoothstep between; 0.25 s fade (`LABEL_FADE_SECONDS`); 6 px minimum gap (`LABEL_GAP_PX`); 26 px lift above the district centre (`LABEL_LIFT_PX`). Names are capped at 28 characters (`DISTRICT_NAME_MAX`), trimmed, whitespace collapsed, control characters removed (`cleanDistrictName`).

## Determinism and saves
- Bonuses are recomputed every pass from `district.specialization`. Nothing new is saved for them, no `Math.random`, no calendar reads.
- Saved: `CityDistrict.customName?: boolean`, set true by a rename. It rides the district objects the snapshot already copies (`toSnapshot` / `restoreFromSnapshot` spread each district; `serialize()` writes `districts` whole), so no `setExtra` and no `schemaRevision` change. A save without it loads as "not custom" (undefined). Specialization values are strings, so an old save never contains the new ones.
- Props are a pure function of tile coordinates and zone (`districtPropPlan`), so nothing about them is saved.

## Rendering
- Labels: one mesh, one draw call (`DistrictLabels3D`, renderOrder 60, depth test and write off). All names are drawn into one 512x2048 canvas atlas (one 44 px row per district, 46 rows); the quads are one dynamic geometry with per-vertex alpha. No per-label mesh. The label update runs inside `Renderer3D.render()` right after the camera sync, so labels do not trail a pan. Sites are rescanned at most once a second or when the district list changes.
- Props (`src/render3d/buildings/districtDressing.ts`, called from `buildBuildingsChunk` after the spring cafe umbrellas): all geometry goes into the existing chunk batches, inside `detail()`, so it exists only at near zoom and costs no extra draw call. Only lots whose tile belongs to a district with one of the four specialties get props; abandoned, damaged and scorched lots get none. Props sit in the last 0.058 of the lot on the street side and inside the side walls.
  - Arts: banner flags on poles (about 35% of lots), cafe tables (about 25% of shops).
  - Financial: planters (45%), benches (20%), brighter cool-white lamps (30%), steady emissive 2.9 (band 2.5+), only on powered lots.
  - Historic Waterfront: cafe tables with parasols (30% of shops), warm brass lanterns (25%), emissive 2.75, only on powered lots.
  - Night Market (shops only): food truck (20%) or neon arch (18%); neon emissive 1.5 (band 0.90 to 2.0), only on powered lots, otherwise a dark tube.
  - The percentages are the constants in `PROP_CHANCE`.
- A specialty change calls `markAllRenderDirty()`, so props appear and vanish at once.

## Tests
- `src/__tests__/districtSpecialties.test.ts` (14 tests): definitions, old specialties untouched, per-specialty measurable change against a `general` district (gold, land value, tourism, staffing, mood, nightlife gold), every bonus small (land value within 8, gold under 1.25x), Age I does nothing, waterfront land value and tier cap, teardown protection, gateway weight, blockers, name cleaning.
- `src/__tests__/districtLabelLogic.test.ts` (16 tests): fade monotone over a zoom sweep, Photo Mode and swing hide, no overlaps across 8 dense layouts of 60 labels, priority and tie rules, input-order independence, picking, label sites on district tiles, rename validation, rename round trip through `serialize`/`deserialize` and through JSON snapshot, old save without `customName`.
- `src/__tests__/districtProps.test.ts` (20 tests): only inside the district, only in near-detail LOD (core and far batches unchanged), nothing when no tile is in the district, deterministic, emissive bands, nothing lit on unpowered lots, sparse plans.
- None is in `HEAVY_TESTS`; each file ran in under 3 s on the author's Mac (14: 1.8 s, 16: 2.3 s, 20: 0.9 s).

## Playtest
Not done by the author of this branch. Nothing here was looked at in a browser.

## Known limits
- Not measured: draw calls, frame time, label atlas upload cost, props triangle counts in a real city. The "at most one draw call" and "no meaningful added draw calls" claims come from the code structure (one label mesh; props in existing batches), not from a profile.
- Not verified in a browser: label look and legibility at day and night, label placement against the sky or tall buildings, the click-to-rename box position, and that the capture-phase `pointerdown` listener in `src/main.ts` runs before the map click handler in every tool mode.
- Prop look (size, colour, density) was never seen; sizes were chosen from the lot-local frame (`hu`, `hv`) and the ordinance dressing precedent.
- Eras in code run 1 to 3 (`EraId`), so "Age II or later" means `civ.era >= 2`; the HANDOFF text mentions more ages.
- Labels do not show for other civs' districts.
- Labels hide while the camera swings through a 90 degree turn and fade back in afterwards.
- `shotMode` in `__isoDebug` only pauses the sim; labels hide on the real Photo Mode flag, not on it.
- The sim bonuses are plumbed through `civAi.ts` (`accumulateStructureCount`, `highestSupportedTier`, two tech-district checks), `citySystems.ts` (land value), `tourism.ts`, `happiness.ts` and `neighborhoods.ts`, not only `neighborhoods.ts`.
- The City Hall picker's one-line strings are long; they are shown as the existing hint line.
