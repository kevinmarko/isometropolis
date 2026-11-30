---
name: add-building
description: Add a new building type to Isometropolis, or a new look for an existing one, so it is fully playable - placeable from the toolbar, grown by zoning or the AI where it fits, drawn in 2D and 3D, saved and loaded, and tested. Use whenever the user asks to add, create, redesign or vary a building, shop, landmark, civic structure or other placeable structure, even if they only describe the look.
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
| 2D | `src/render/sprites.ts` | the flat renderer draws it |
| 3D lists | `src/render3d/terrain3d.ts`, `renderer3d.ts` sets the sibling is in | lots, lights, ground treatment |
| HUD | `src/ui/hud.ts` checks like `isShop` | inspector shows the right panel |

Skip a list only when the sibling's reason doesn't apply, and say which ones you skipped in your summary.

## 2. Build the 3D look

Follow the guide: route the type in `src/render3d/buildings/registry.ts` (and `STRUCTURE_COVERAGE`), write `build<Name>(lot)` in the family file that matches (`modular.ts` for small shops), compose from `kit.ts` helpers, wrap fine props in `detail()` and give thin far-zoom stand-ins with `farOnly()`. Take all randomness from the lot so a building looks the same every load - never `Math.random`. Respect the lot's lit/abandoned/damaged flags so it goes dark when unpowered.

Several sessions edit building files at once: keep 3D edits to your family file plus the registry lines.

## 3. Tests

- Coverage tests hard-code type counts (`render3d_e2e_matrix.test.ts`, `graphicsMeshAndCache.test.ts`); bump them.
- Add a small `src/__tests__/<name>.test.ts`: definition (era, zone category, cost), and that the builder emits geometry for a few eras.
- The z-fighting guards (T5-01, T5-25 in `render3d_tier5_adversarial.test.ts`) must stay green; see "No shared face planes" in the guide, especially for anything built on a roof.
- Run the touched tests and the sibling's sim tests with `npx vitest run --maxWorkers=1 <files>`, then `npx tsc --noEmit`.

## 4. Look at it

Use the `playtest` skill: place it with its tool, view it in 3D at day and night from two rotations and in 2D. Then land it with `land-change`.

In a Claude cloud session (claude.ai/code) there is no preview browser and `playtest` / `land-change` don't apply: capture with the `art-review` skill (`node tools/artReview.mjs --shots ... --base <commit>`, production builds in headless Chromium), and finish with a draft PR instead of merging.

## Summary for the user

Say whether it is placeable, whether it grows on its own, which sibling lists you skipped and why, and the test counts.
