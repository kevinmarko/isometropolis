# Handover - Architecture Catalog, Pin/Reroll, 3 District Themes & Seasonal Living World

**Date:** 2026-12-11
**State:** Ready for final full-suite run and PR on branch `feat/architecture-seasons` (4 commits on top of `5ffae68`, PR #141) in worktree `/Users/kevinlee/.gemini/antigravity/scratch/isometropolis/.claude/worktrees/architecture-seasons`. Not pushed, no PR opened yet. `~/Isometropolis` is untouched.

Read `docs/HANDOFF.md` first for the stack, verify commands, and rules; this file only covers this branch.

## 1. What shipped

### Architecture Catalog & Lot Pin / Reroll Tool (`eac9294`, `76047f3`)
- Added per-lot saved architecture seed (`Tile.designSeed`, `Tile.designSeedSt` in `src/types.ts`, `src/sim/designSeed.ts`, `src/sim/tileShape.ts`, `src/render3d/buildings/designSeed.ts`, compact keys `dsd`/`dst` in `src/sim/engine.ts`, folded into `tileSig` in `src/render3d/renderer3d.ts`). Seed 0 is byte-identical to the original hash; automatically ignored if the lot is rebuilt as a different structure.
- `WorldState.setLotDesignSeed(x, y, seed?)` (`src/sim/engine.ts`): costs `LOT_DESIGN_COST = 5` gold (free with Infinite Mana), rejects transport/ruins/unfinished tiles, undoable via `pushEditHistory`.
- **Living Inspector & Floating Building Card:** `hud.ts`, `src/ui/lotDesignPicker.ts`, `src/ui/uxTooling.ts`, and `src/main.ts` expose `🎲 Reroll`, `📋 Pick…`, and `↺ Original` on owned finished buildings (world styles, real-world landmarks, RCI expansions, and `CIVIC_STYLE_TYPES` civic/station styles via `civicStyleCatalog.ts` & `registry.ts`). `lotDesignPicker.ts` matches the active design by label and disables clicking the already-active option; `hud.onLotDesign` refreshes gold metrics, undo buttons, `hasUnsavedChanges`, and the floating `#ux-building-card`.
- **Architecture Catalog (`📚 Catalog` button in `index.html`):** `src/render3d/buildings/designCatalog.ts` and `src/ui/architectureCatalog.ts` enumerate named designs across all 6 groups (`Real-world landmarks`, `Homes & housing`, `Shops & offices`, `Industry & works`, `City styles`, `Civic & transit`), classify `COMMERCIAL_INDUSTRIAL_VARIANTS` into industrial vs commercial via `getStructureZoneCategory` (skipping unlabeled internal camelCase names), and support live `<input type="search">` filtering plus click-to-fly camera jump (`scanSeenDesignCoords` + `onJump`) on seen designs.
- Tests: `src/__tests__/designReroll.test.ts` (12 tests).

### Three New District Architectural Themes — 60 New 3D Buildings (`1f20c65`, `76047f3`)
- Extended `DistrictArchTheme`, `DISTRICT_THEME_DEFS`, `WORLD_STYLE_THEMES`, `WORLD_STYLE_BUILDERS`, `resolveStyle`, and City Hall district theme selector (`src/types.ts`, `src/sim/districts.ts`, `src/render3d/buildings/kit.ts`, `src/render3d/buildings/worldStyles.ts`, `index.html`):
  - **London Victorian** (`src/render3d/buildings/world/londonVictorianBuildings.ts`, 20 buildings: 4 D1, 6 D2, 10 D3) — punched brick/stone masonry (`masonry = true` in `world/shared.ts`), Georgian/Victorian terraces, gin-palace pub, Leadenhall hall, St Mary Axe diagrid, Southwark shard, St Pancras Gothic tower.
  - **Venetian Waterfront** (`src/render3d/buildings/world/venetianWaterfrontBuildings.ts`, 20 buildings: 4 D1, 6 D2, 10 D3) — punched stucco/Istrian masonry (`masonry = true`), canal houses, palazzi, terracotta roofs/campaniles, copper Byzantine domes reserved for `SanMarcoArcade` and `DoganaDomeTower`.
  - **Cyberpunk / Neo-Seoul** (`src/render3d/buildings/world/neoSeoulBuildings.ts`, 20 buildings: 4 D1, 6 D2, 10 D3) — hanok neon courtyards, media-facade blocks, twin skybridge, tapering cyber spires using steady true-hue emissive washes (`e = 3.65..3.80`) and dark roof mechanical cores with neon collars.
- All 368 `WORLD_STYLE_BUILDERS` passed `nycSubwayBridgesStyles.test.ts` on `1f20c65` (zero coplanar overlaps, zero degenerate tris, strict lot bounds, LOD crown retention, zero dark-lot emissives).

### Seasonal Living World & City Festivals (`d12fcc1`, `76047f3`)
- **Seasonal foliage (`src/render3d/vegetation3d.ts`, `src/render3d/roads/surfaceRoads.ts`, `src/render3d/buildings/kit.ts`):** exported `seasonalLeafCol(base, season, snowyWinter, h)` and applied it consistently across wild forests, park lawns, boulevard/avenue street trees, and building/plaza courtyard `Frame.tree()` canopies (Spring cherry blossoms, Autumn golden-amber-crimson, Winter frost; Summer returns `base` unchanged).
- **Spring drifting petals (`src/render3d/fx/weather3d.ts`):** `PETAL_FLAKES = 550`, `blossom = 0.42`, wind `(2.4, 0.9)`, rotated oval `PETAL_FRAG` shader, `uAlpha = 0.62`, plus gentler night snow sizing/alpha.
- **Seasonal props (`src/render3d/buildings/seasonProps.ts`, `src/render3d/buildings3d.ts`, `src/render3d/buildings/parkStyles.ts`, `src/render3d/roads/surfaceRoads.ts`, `src/render3d/dynamic/boats.ts`, `src/render3d/dynamic3d.ts`):**
  - Spring: commercial street café umbrellas (`r = 0.068`).
  - Summer: expanded sailboat regattas in `BoatFleet` + beach parasols/towels on owned unbuilt coastal sand tiles (`vegetation3d.ts`, keeping `perfBudget` under `340k` and `roads3d`/`buildings3d` disjoint).
  - Autumn: harvest market stalls, pumpkins, and apple crates placed in clear park lawn quadrants (`-hu * 0.42, -hv * 0.42`).
  - Winter: park ice-skating rinks (`hasWinterIceRink(lot)` cleanly skips central fountain/gazebo/lily-pool so nothing clips; ice sheen `e = 3.18`, corner lamps `e = 2.85`) and festive overhead street lights in `surfaceRoads.ts`. Redundant flat-roof snow slabs were removed from `kit.ts` so `materials3d.ts` `uWinter` coats roofs cleanly without burying roof clutter.
- **Festivals & Harbor/Civic Fireworks (`src/sim/events.ts`, `src/sim/civAi.ts`, `src/render3d/dynamic/eventFxLogic.ts`):** added `harbor_fireworks` event kind, `triggerCityCelebration` on Era advances and seasonal holidays (`HOLIDAY_MIN_GAP_TICKS = 48`, respects `MAX_BIG_EVENTS`), inland fallback titled `Civic Fireworks`, and spectator-appropriate Chronicle announcements.
- Tests: `src/__tests__/seasonProps.test.ts` (8 tests).

## 2. Guardrails (do not break)
- **Summer byte-identity:** `seasonalLeafCol` returns `base` unchanged in Summer, and Summer building/park geometry is untouched so existing `perfBudget.test.ts` (`solid near <= 340000`) and building regression tests stay stable.
- **Disjoint renderer layers:** Unbuilt coastal beach props must stay in `vegetation3d.ts` (never `buildings3d.ts`) and require `t.ownerCivId !== null`, or `render3d_e2e_matrix.test.ts` and `perfBudget.test.ts` will fail.
- **Emissive bands (`materials3d.ts`):** Never put neon/signs in `0.9..2.0` (blends orange + flickers). Use `3.65..3.80` for true-hue steady neon/media, `3.15..3.25` for subtle floodlit ice/water sheen, and `2.75..2.90` for warm lamps. Zero emissive when `lit === 0`.
- **Save compatibility:** `Tile.designSeed` and `Tile.designSeedSt` are optional with clean defaults (no `schemaRevision` bump).

## 3. Verification
- **Ran after final commit `76047f3`:**
  - `npx tsc --noEmit` — pass (0 errors).
  - `npm run build` — pass (`dist/assets/index-DKy-KSJl.js`, 4.18s).
  - `npx vitest run --maxWorkers=2 src/__tests__/designReroll.test.ts src/__tests__/seasonProps.test.ts src/__tests__/weather3d.test.ts src/__tests__/eventFx.test.ts src/__tests__/cityEvents.test.ts src/__tests__/perfBudget.test.ts src/__tests__/calendarClockGuard.test.ts src/__tests__/buildingLod.test.ts src/__tests__/waterAndCivicVariety.test.ts src/__tests__/uxTooling.test.ts` — 10 files, 163/163 tests passed.
- **Playtest / visual check:** Verified Architecture Catalog, London Victorian, Venetian Waterfront, Neo-Seoul night, Spring blossoms, Autumn foliage/markets, and Winter ice rinks/festive lights/fireworks in headless Chrome (`channel: 'chrome'`, Metal ANGLE) with 0 console errors prior to `76047f3`; screenshots saved in conversation artifacts (`g2_*.png`).
- **Not checked:**
  - `nycSubwayBridgesStyles.test.ts` (~5 min heavy geometry audit over all 368 world style builders) passed on `1f20c65` but was **not re-run** after the `76047f3` `masonry = true` / Venetian roof / Neo-Seoul neon edits — **run it before opening a PR!**
  - Full `npm test` suite (~250+ files) was not run after `76047f3`; run `npx tsc --noEmit && npm run build && npx vitest run --maxWorkers=2` before opening a PR. (Note: `simBalanceOverhaul.test.ts > Tier-2 zoning stability` was already failing on clean base `5ffae68`.)
  - Post-`76047f3` visual recapture of the updated `PETAL_FRAG` petals, street-tree seasonal colors, non-clipping Winter rinks, punched masonry London/Venice facades, and `e = 3.7` Neo-Seoul neon was not re-shot; run a quick `playtest` visual check before merging.

## 4. Open follow-ups (none started)
1. **Run `nycSubwayBridgesStyles.test.ts` + full `npm test`:** confirm zero coplanar/bounds/dark-lot regressions from the `76047f3` `masonry` / Venetian hip-roof / Neo-Seoul collar edits.
2. **P2 Catalog & UX polish (optional):**
   - `src/render3d/buildings/designCatalog.ts`: organic world-style buildings in `auto_era` districts could also be matched in `describeLotDesign` so they count as seen in the Catalog.
   - `src/ui/architectureCatalog.ts`: offscreen miniature 3D thumbnail previews for catalog cards (currently text cards with group/age/seen badges and click-to-fly).
   - `src/sim/events.ts`: consider a visual celebratory toast or holiday banner when seasonal parades/fireworks launch.
3. **Sibling worktree / do not touch:**
   - Sibling worktree `.claude/worktrees/scenarios-ordinances` (`feat/scenarios-ordinances`) holds Group 1 (5 Scenarios, Council Ordinances, Chronicle Trends) — land independently or rebase cleanly.
   - Never touch `~/Isometropolis`, port 5189, `callingallships/*`, or `~/Isometropolis-perfbench`.

## 5. How to run and land it
- Start dev server inside this worktree (use a free port like `5191`, never `5189`): `npx vite --port 5191`.
- In game: click **📚 Catalog** in the top bar (search & click seen cards to fly the camera), click any owned building to use **🎲 Reroll / 📋 Pick…** in either the Living Inspector or floating card, assign **London Victorian / Venetian Waterfront / Cyberpunk Neo-Seoul** in **City Hall → Districts**, or switch seasons via `window.__isoDebug.setSeason('Spring' | 'Summer' | 'Autumn' | 'Winter')`.
- When ready to ship, run `npx vitest run --maxWorkers=2 src/__tests__/nycSubwayBridgesStyles.test.ts` and the full verify command (`npx tsc --noEmit && npm run build && npx vitest run --maxWorkers=2`), then follow `.claude/skills/land-change/SKILL.md`.
