---
name: add-building
description: Add a new building type to Isometropolis, or a new look for an existing one, so it is fully playable - placeable from the toolbar, grown by zoning or the AI where it fits, drawn in 3D, saved and loaded, and tested. Use whenever the user asks to add, create, redesign or vary a building, shop, landmark, civic structure or other placeable structure, even if they only describe the look.
---

# Add a building

The rendering walkthrough is `docs/guides/adding-a-building.md` - read it for the 3D side. This skill adds the part the guide doesn't cover: a new type has to be wired into the game, not just drawn. A building that renders but has no tool button, zoning or AI hook can't appear in a real city.

## 1. Pick a sibling and follow it everywhere

Choose the existing structure closest in role (a shop → `tavern` or `market`; a civic service → `fire_station`; housing → `house`). Then list every place it appears:

```bash
grep -rn "'tavern'" src --include=*.ts | grep -v __tests__
grep -n 'tavern' index.html
```

Add the new type next to the sibling in each list where it belongs. Typical hits, for orientation (the grep is the source of truth - lists change):

| Area | Where | Why |
|---|---|---|
| Type + definition | `src/types.ts` `StructureType`; `STRUCTURE_DEFS` in `src/sim/constants.ts` (cost, `minEra`, size, zone category) | the sim knows it exists |
| Save format | `PACKED_STRUCTURES` in `src/sim/engine.ts` | **append at the end only** - inserting shifts every saved city's ids |
| Placement | `civ_<name>` tool → type mappings in `src/sim/engine.ts` and `src/sim/smartTools.ts`; toolbar `<button data-tool="civ_<name>">` in `index.html` | the player can place it |
| Growth | zoning tier lists and AI picks in `src/sim/civAi.ts` | it appears on its own in cities |
| Economy | `src/sim/citySystems.ts` (jobs, demand), `supplyChain.ts`, `neighborhoods.ts`, shopper sets in `src/sim/units.ts` / `src/render/routeQuery.ts` | it behaves like its kind |
| Damage | `src/sim/disasters.ts` lists | fires and floods can hit it |
| 3D lists | `src/render3d/terrain3d.ts`, `renderer3d.ts` sets the sibling is in | lots, lights, ground treatment |
| HUD | `src/ui/hud.ts` checks like `isShop` | inspector shows the right panel |

Skip a list only when the sibling's reason doesn't apply, and say which ones you skipped in your summary.

## 2. Build the 3D look

Follow the guide: route the type in `src/render3d/buildings/registry.ts` (and `STRUCTURE_COVERAGE`), write `build<Name>(lot)` in the family file that matches (`modular.ts` for small shops), compose from `kit.ts` helpers, wrap fine props in `detail()` and give thin far-zoom stand-ins with `farOnly()`. Take all randomness from the lot so a building looks the same every load - never `Math.random`. Respect the lot's lit/abandoned/damaged flags so it goes dark when unpowered.

Several sessions edit building files at once: keep 3D edits to your family file plus the registry lines.

## 2b. A new look for an existing building (casino resort designs, per-tile variants)

Most "make it look like the real X" requests add a **look**, not a type. The casino is the worked example (`neon_casino`, `Tile.casinoTheme`, `src/render3d/buildings/nightlife.ts`). Steps:

1. **Research the real thing first** (WebSearch, standard mode, one query per landmark, run in parallel). Write down what is verifiable (height or floors, shape, materials, signature features, what stands where) and say which details were not confirmed. Cite the sources in your reply.
2. **Add the id** to the `CasinoTheme` union (`src/types.ts`), `CASINO_THEMES` and `CASINO_THEME_DEFS` (`src/sim/nightlife.ts`, picker order), a `case` in `buildNeonCasino`, and a `data-casino-theme` button in `index.html`. The picker, engine placement, `cas` save extra and `hud.syncCasinoThemeSelection` are generic and need no change. A new per-tile visual field is a different job: it must touch engine save/load, `tileShape.ts` and the chunk signature in `renderer3d.ts`.
3. **Random pool vs player pick.** `CASINO_VARIANTS` (the `lot.r` roll pool) must keep its length and slot order, or every existing city's random casinos change look on reload. A new design that should not disturb old cities is a **player pick only** (in `CASINO_THEMES`, not in `CASINO_VARIANTS`). To retire a design, replace it in the same slot and migrate the old id when loading (`engine.ts` deserialize maps `volcano` to `resorts_world`).
4. **Model it from the kit** (`windowedBlock`, `rbox`, `glowBox`, `resortFrontage`, `lightBeam`, `detail`/`farOnly`). Reuse what exists: `casinoSphere` shows the LED-screen trick (cells tagged with `lcdEmisTag(row, col)` are animated on the GPU by the chunk shader with zero CPU cost, and work on any flat face via `ledWall` in `casinoResortsWorld`); `casinoGuitar` shows a silhouette built from stacked floor slabs whose width follows a profile function. Recognisability at the 45-degree iso angle comes from lit outline edges and signature props, not from fine dark detail.
5. **Pitfalls found the hard way.** A glow slab whose top face is level with the floor top below it is a coplanar overlap and fails the z-fight guard: sink it 0.01 to 0.02 under the roof. Keep everything inside the lot (about +/-1.45 local u and v). Unpowered or boarded lots must emit nothing emissive. Budget under about 12,000 triangles.
6. **Tests** (in `src/__tests__/nightlife.test.ts`): overlap-free, inside the lot, finite, dark when unpowered, glows when powered, different triangle count from every other design, plus a save round trip and any id migration. `CASINO_VARIANTS` loops do not cover a player-pick design, so give it its own test. A static `index.html` check (`?raw` import with `// @ts-ignore`) is how to test markup in this repo: the node env has no DOM.
7. **A picker for a variant must be a floating panel** in `.viewport-wrap` (class `picker-float`, like `#district-brush-card` and the casino and park cards), never a card inside a `.rail-flyout` popover: picking a tool closes the flyout and hides it.

## 2b-2. Real-world looks for ordinary buildings

Homes, offices, commerce and civic types take looks modelled on real places from `src/render3d/buildings/realWorld/`. To add one, append a `RealWorldDesign` (`types.ts`: structure, era and footprint limits, builder) to the matching file there; `index.ts` routes it.

- Every catalog design that fits a lot has one equal share of one draw (`src/render3d/buildings/cityMix.ts`, `docs/features/building-mix.md`). Painted districts take no real-world looks, and the old town and port skip them for district-styled types. That is deliberate: the player's district choice wins.
- The pick must depend only on the tile's dice, footprint, era and district, so the renderer and the inspector agree.
- A service building's real-world look keeps the yard markings of the base design (fire apron and keep-clear lines, police patrol bays, hospital emergency lane), or the later-era station looks bare.
- Tests: `realWorldBuildings.test.ts` and `realWorldRouting.test.ts`.

A catalog look (real-world, shops and works, homes, civic, city style) needs no share or pick order: every one that fits a lot joins one equal draw (`src/render3d/buildings/cityMix.ts`, `docs/features/building-mix.md`).

## 2c. World Architectural Styles & Multi-Density Skyscraper Catalog

All **8** architectural district styles (`nyc_brownstone`, `parisian_haussmann`, `tokyo_modern`, `nordic_timber`, `classical_mediterranean`, `brick_art_deco`, `glass_metropolis`, `living_pantheon`) live in `src/render3d/buildings/worldStyles.ts`, `worldSkyscrapers.ts`, and `world/{shared,nycBuildings*,parisBuildings*,tokyoBuildings*,nordicBuildings*,mediterraneanBuildings,artDecoBuildings,glassMetropolisBuildings,solarpunkBuildings}.ts` (with district summaries in `src/sim/districts.ts` and Living Inspector labels via `describeExplicitWorldStyleBuilding`).

Follow these art-direction and shader rules whenever adding or editing world-style buildings or skyscrapers:
1. **Watertight gridded curtain walls + Near/Far LOD (`world/shared.ts`):** Always build curtain-wall shafts with `emitCurtainRingStack` / `emitWindowedBand` (flush shared-edge rings with discrete mullioned window panes — never unbroken horizontal glass bands without mullions, and never recessed/gapped rings that look see-through). Keep fine per-pane mullions in `lodNear` and emit clean 1-quad-per-edge ribbons in `lodFar` so zoom `0.55–0.65` never aliases into stipple/moiré.
2. **Daytime albedo & `materials3d.ts` emissive shader bands (critical!):**
   - `lot.lit` is true **24/7** on powered lots (night glow is driven by `uNight` in the fragment shader, not by rebuilding chunks). **Never** bake solid yellow/amber (`WARM_LIT` / `AMBER_LIT`) into daytime glass vertex colors — use `dayGlassTint(baseGlass, litTint, on, 0.14..0.16)` so facades stay sleek reflective glass by day while steering night hue.
   - Route **both** lit and unlit glass curtain-wall panes into `f.b.g` (`getGlassMaterial()` already runs `patchEmissive` + Fresnel sky reflection) so facades never split into mismatched matte/glossy patches.
   - Use the exact `materials3d.ts` emissive bands: **`0.12..0.228`** = Office window schedule (cool LED + warm neutral mix), **`0.23..0.88`** = Residential window schedule (warm sodium), **`0.90..2.0`** = **Neon signs & beacons ONLY** (7 Hz flicker + dropouts, never dims via `winOffFrac`), **`2.5+`** = steady architectural accents (clock dials, lanterns, water basins). Never tag building windows `>= 0.90`.
3. **Density height envelopes & 5th-facade silhouettes:**
   - Keep clean non-overlapping vertical bands: **D1** `~0.22–0.42`, **D2** `~0.45–0.74`, **D3** `~1.15–2.15` (with varied heights and landmark peaks so skylines never form a flat plateau).
   - Articulate the 5th facade (rooftops) in isometric 3/4 view: use recessed dark membranes, perimeter parapets, and mechanical penthouses rather than bare flat slabs. Frame every green/turf sky-garden roof with a crisp bright white/silver/timber parapet so it separates cleanly from grass terrain.
   - Lift very dark obsidian/charcoal/bronze materials above ~22% luminance (with bright eave/trim accents on dark timber roofs) so lit and shaded planes separate clearly.
   - Pass `clutter: false` to `windowedBlock` whenever placing custom rooftop gardens/decks so auto-clutter never creates coplanar overlaps.

## 2d. Commercial & Industrial Parks, Supply-Chain Businesses & Anti-Clustering

- Supply-chain commercial & industrial businesses (`bistro`, `grocer`, `taproom`, `cocktail_bar`, `boutique_arcade`, `department_store`, `business_park`, `showroom`, `data_center`, `food_plant`, `brewery`, `furniture_mill`, `textile_plant`, `electronics_plant`, `logistics_hub`, `pharma_lab`, `auto_plant`) live in `src/render3d/buildings/businesses.ts` and `src/render3d/buildings/commercialIndustrialVariants.ts`, with economy/synergy wiring in `src/sim/businessEcosystem.ts` and `src/sim/supplyChain.ts`.
- **Spatial anti-clustering (no repeat neighbors):**
  - Never pick from a multi-variant pool with plain `Math.floor(lot.r(salt) * pool.length)` when variants can stand side-by-side — use `stratifiedPick(pool, lot.tx, lot.ty, salt)` / `stratifiedIndex(tx, ty, len, salt)` from `src/render3d/buildings/spatialVariety.ts` so neighboring tiles spread cleanly across the entire catalog with zero adjacent repeats for pools of size ≥ 4 (and zero chunk-halo/signature churn because it is a pure function of `(tx, ty)`).
  - In `src/sim/civAi.ts`, zone growth (`pickArchetypeForZone`) applies local-neighbor diversity damping (`diversifyZoneOptions`) so adjacent commercial and industrial lots grow a varied mix of companies, factories, and warehouses instead of identical rows.
  - Keep `describeRealWorldBuilding` and `describeExplicitWorldStyleBuilding` using the exact same `stratifiedIndex` math as the renderer so the Living Inspector always matches the rendered 3D model.

## 3. Tests

- Coverage tests hard-code type counts (`render3d_e2e_matrix.test.ts`, `graphicsMeshAndCache.test.ts`); bump them.
- Add a small `src/__tests__/<name>.test.ts`: definition (era, zone category, cost), and that the builder emits geometry for a few eras.
- The z-fighting guards (T5-01, T5-25 in `render3d_tier5_adversarial.test.ts`) must stay green; see "No shared face planes" in the guide, especially for anything built on a roof.
- Run the touched tests and the sibling's sim tests with `npx vitest run --maxWorkers=1 <files>`, then `npx tsc --noEmit`.

## 4. Look at it

Use the `playtest` skill: place it with its tool, view it in 3D at day and night from two rotations. Then land it with `land-change`.

In a Claude cloud session (claude.ai/code) there is no preview browser and `playtest` / `land-change` don't apply: capture with the `art-review` skill (`node tools/artReview.mjs --shots ... --base <commit>`, production builds in headless Chromium), and finish with a draft PR instead of merging.

## Summary for the user

Say whether it is placeable, whether it grows on its own, which sibling lists you skipped and why, and the test counts. For a real-world design, name the real building, what you modelled from it, and what you could not verify.
