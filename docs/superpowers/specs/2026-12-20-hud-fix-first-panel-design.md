# HUD: a fix-first right panel, clearer layers, one-row top bar

Status: approved by the player on 2026-12-20, then amended after a builder check (see "Amendment" at the end; where
the amendment and the text above disagree, the amendment wins). Nothing in this document is built yet.
Mockup the player signed off on (example data, not the game):
https://claude.ai/artifact/Cmj5SW33ZD1XECnGQzefCo

## Intent

The player (who also plays this build daily on port 5189) said the HUD is confusing, the map overlay feels wrong,
and the right-hand panel holds a lot of information that is not organised to help them *do* anything. They want it
to be easier to **navigate, fix and rebuild problems**.

Today a problem is spread across five stacked cards in a 252 px dock: the "What to Build Next" list shows at most
three items; the overlay buttons are a flat grid of 16; the Living Inspector (where you act on one building) sits at
the very bottom, below the fold; the minimap is a 196 px card of its own. Seeing a problem, finding it on the map and
fixing it takes jumping between those.

The player's original ask also included better 3D graphics and "up to 10 agents". After seeing the screenshots, the
HUD became the priority; 3D polish stays as a smaller, parallel track (see below).

## Goals

1. One place that answers "what is wrong with my city and what do I do about it": a **Problems** list, worst first,
   each row with **Show** (jump + outline on the map) and **Fix** (pick the right tool at the right spot, with its cost).
2. A **Layers** tab that groups the existing 16 map overlays by question ("Is anything unserved?", "How is the
   economy?"), shows one layer at a time, and puts its legend **on the map** instead of in a thin dock row.
3. An **Inspect** tab that opens when the player clicks the city, with the action buttons (Fix, Upgrade, Rebuild,
   Demolish) at the top instead of at the bottom of a long scroll.
4. A wider (about 340 px) dock with a permanent **health strip** (minimap, appeal, R/C/I demand, era).
5. A **one-row top bar**: city and date, speed, resource chips with rates, and three grouped menus (City, World, View).
6. A small set of safe 3D polish items, each shown before/after (secondary track).

## Non-goals

- No new simulation rules, no balance changes, no new buildings or tools.
- The left build rail and its flyouts are not redesigned.
- No light theme, no mobile layout, no new fonts shipped in the game (the mockup used Inter; the game keeps its
  current font stack unless the builder finds Inter is already bundled).
- No rewrite of `HudView.updateInspector` (about 1,000 lines). It gains an action strip and moves; its internals stay.

## Anti-goals (would make this a failure even if it "works")

- Any existing capability becomes unreachable. Everything in the current dock and top bar must still be reachable,
  just regrouped.
- The Problems list becomes a second, disagreeing source of truth. It must be driven by the same data as today's
  advisor cards, not a parallel computation.
- A wall of new text. Player-visible strings say what is wrong and what to build, in plain language (CLAUDE.md).
- Per-frame DOM churn. The dock already diffs its HTML before writing (`lastGrowthListHtml`); the new lists must too.

## What the game already has (checked in code, 2026-12-20)

| Mockup piece | Already in the game |
|---|---|
| Problem rows with a tool and a spot | `BuildRecommendation` in `src/sim/civAi.ts` (~4856): `priority: 'critical' \| 'high' \| 'opportunity'`, `headline`, `detail`, `toolId`, `focus {x,y}`, `problem` kind, `selectAtFocus`. The HUD shows only the first 3 (`hud.ts` ~1824). |
| Show = jump + outline | `main.ts` ~3394: the advisor click handler calls `selectTool`, `flyTo`, and sets `smartFixMark` with `problemTileKeys` (`src/sim/problemSpots.ts`; kinds plague, trash, road, power, water). |
| Fix = right tool at the right spot | **Corrected by the Amendment.** `hud.onSmartFix` (`main.ts` ~4995) picks its tool from the *tile* (`recommendSmartToolForTile`), not from a recommendation, and `locateSmartFixTarget` finds a real spot only for road, roundabout, subway, fire, power, aqueduct, police, sanitation and park; every other tool just outlines the one tile. The game does not already know where to put a hospital. |
| Tool cost | **Corrected by the Amendment.** `ToolDef` (`constants.ts` ~3806) has `woodCost`, `stoneCost`, `goldCost`, `faithCost`. `previewToolCost` returns faith only; `previewToolDetails` returns the wood/stone/gold bundle. |
| Rebuild group | Tiles with `ruinKind === 'collapsed'` (`types.ts` ~985) are buildings that burned or collapsed. Whether a dedicated "rebuild" tool exists is **not yet checked** (see Left to the builder). |
| Overlays | 16 `data-overlay` buttons in `#overlay-toolbar`, `#service-kind-picker`, `#utility-layer-picker`, `#overlay-legend` (`index.html` ~1341-1380); data in `src/render3d/overlays3d.ts`. |

So Slice 1 is mostly *re-presenting* data that exists, which is why it is the cheapest, highest-value slice.

## Constraints that bite

- **Tests read markup as raw text.** About 21 test files read `index.html`, `src/style.css` or `src/ui/hud.ts` as strings
  (no jsdom). Every `id`, `data-tool`, `data-*` and `aria-*` attribute must survive; so must the `#build-toolbar`
  boundary string, the `switch` input markup, `picker-float`, `.visually-hidden:not(.skip-link)`, the `#city-canvas`
  z-index rule, and `.event-banner-host` staying absent from `style.css`. `smartToolbar.test.ts` pins
  `PRIMARY_SMART_TOOLS` at most 43 and 235 tools in total. When a test must change because markup legitimately moved,
  the lead edits it and says so in the commit.
- **Perf and render budgets** (`perfBudget.test.ts`, near-LOD scene 4.65M of 5.4M triangles; trees 2.7M, ground 1.3M)
  apply to the 3D track. Keep vertex-colour merged batches; no per-object meshes (CLAUDE.md).
- **Post chain pins**: `faceShadeAndPostfx.test.ts` pins 5 passes (high) and 4 (medium). Adding a pass is a deliberate
  test change, not a side effect.
- **Player's port**: 5189 is the player's game. Agents use 5190, and only the main session starts servers or runs the
  full suite (CLAUDE.md).
- Dark theme only; the dock is fixed width today (252 px, becoming about 340 px; the viewport must still resize
  correctly, which `#app` grid columns drive).

## Approaches considered

1. **Cosmetic regroup only** (tokens, tabs that just re-parent today's cards, no Problems list). Cheapest and lowest
   risk, but it leaves the real complaint untouched: you still cannot see all problems in one place or fix them from
   there. Rejected.
2. **Slice by slice, in place (chosen).** Keep the existing DOM, ids and data flow. Ship in four slices, each one a
   playable build that passes `npm run check`, ordered by value: Problems, Layers, Inspect, top bar. New view code goes
   in new files; markup that tests pin is moved, not renamed. Trades: carries some of the old CSS debt (5,282 lines,
   170 ad-hoc font sizes) until new pieces are fully on tokens.
3. **Full HUD rebuild behind a flag.** New component set, swapped in when complete. Cleanest end state, but it
   duplicates 3,200 lines of `hud.ts` behaviour, risks two HUDs drifting, breaks the raw-string tests wholesale, and
   shows the player nothing until the end. Rejected for this scope.

The player gave the "how" to me ("go ahead with the plan"); approach 2 is my call.

## Design

### Shared foundation (done inside Slice 1, not its own release)

- `src/ui/panel.css` (new; `src/ui/reviewFixes.css` is the precedent for a separate stylesheet): design tokens for
  the new pieces only (space, radius, type scale, status colours: urgent red, soon amber, ok green, info blue, accent
  gold `#c89b3c`/`#f0cf7a`). Text contrast at least 4.5:1. Existing 14 CSS variables stay as they are.
- `src/ui/icons.ts` (new): a small inline-SVG icon set used by the new pieces. No emoji in new UI.
- `src/ui/problemsModel.ts` (new, no DOM): a pure function from game state to a view model: groups (Fix now / Soon /
  Ways to grow / Rebuild), each entry `{ id, severity, title, cause, tool, cost?, focus?, problemKind?, selectAtFocus? }`.
  It wraps `attract.recommendations` (all of them, not 3) and counts `ruinKind === 'collapsed'` tiles. Unit-tested.

### Slice 1: Right dock, health strip, Problems tab

- Dock about 340 px. Top: health strip (minimap scaled to about 112-148 px with problem pins that act as Show;
  appeal, R/C/I demand, era). Then tabs **Problems | Layers | Inspect** with a count badge on Problems.
- Problems tab renders `problemsModel` output. **Show** reuses the advisor handler (fly + `smartFixMark`). **Fix**
  selects the tool and uses the Smart Fix outline for the spot; clicking the map places it with the normal tool flow
  (the mockup's "Place here" bar is a proposal; first version may be "tool selected, spot outlined, click to place").
  **Why** expands `detail`. Cost shows when `previewToolCost` can price it, otherwise it is omitted (never invented).
- Where today's other dock content goes (my call, see Calls): Census, Rival Realms and Regional accordions, doctrine
  and Auto switch, and the vitals row move into a collapsed **City details** disclosure at the bottom of the Problems
  tab, keeping their ids and the per-browser open/closed memory in `main.ts` (~3376). Traffic Diagnosis moves under the
  Layers tab and shows when the Traffic layer is on. The Living Inspector container moves into the Inspect tab.
- Keep `#city-growth-advisor` and `#growth-build-list` ids; the existing click handler keeps working (the new rows
  carry the same `data-suggest-tool`, `data-advisor-focus-x/y`, `data-advisor-problem`, `data-advisor-select`).

### Slice 2: Layers tab and on-map legend

- The 16 `data-overlay` buttons regroup into: Safety and services (services, threats, utilities, network gaps),
  Economy (traffic, land value, zoning, trade), Land (fertility, resources, noise), People and culture (realms, faith,
  civic, tourism). One active layer at a time (as today). Same button elements and attributes, new parent.
- The legend (`#overlay-legend`) renders as a card over the map's bottom-left, and the service/utility sub-pickers sit
  in the Layers tab beside the active layer's description.
- "Fix the weakest area" on Services reuses the worst-gap recommendation for that service.
- "Dim everything else" is a stretch item: only if it can be done as a cheap uniform/tint in the overlay path without a
  new post pass; otherwise it is dropped and reported.

### Slice 3: Inspect tab

- Clicking the city switches to Inspect. An action strip at the top: Fix (Smart Fix for that tile), Upgrade, Rebuild,
  Demolish, wired to the buttons and handlers that already exist in the inspector. The rest of the inspector is
  unchanged, just no longer buried.

### Slice 4: One-row top bar

- City name, date, speed segmented control, resource chips (with per-tick rates), undo/redo, and three menus (City,
  World, View) holding the buttons that today make the second row. Buttons keep their ids and their `commandfor`
  dialog bindings; they move into popovers. Last, because the markup is the most test-coupled.

### 3D polish track (secondary, parallel, disjoint files under `src/render3d/`)

Up to four items, chosen after Slice 1 lands, each captured before/after with `/art-review`, each inside the perf
budget. Candidates, from the research: (a) **verify anti-aliasing on a real GPU** and, only if it is missing, add a
cheap AA pass before the grade (high tier; updates the pass-count pin on purpose); (b) road wear in vertex colour
(patches, cracks, manholes); (c) ground cover tint and tufts inside the ground triangle headroom; (d) floodlit town
hall and wonders at night using the existing `floodlights()`; (e) tone down the saturated water in the wide shot. Bump
the shader cache keys (`iso-water-v8`, `terrain-wx1`) when a shader changes.

## Team and process

- **Lead (main session)**: owns `index.html`, `src/types.ts`, tests that read markup, the type contract
  (`problemsModel` shape) written *first*, port 5190 servers, the full suite, commits, the draft PR.
- **Wave 1 (parallel, at most 5 agents)**: model + unit tests (`src/ui/problemsModel.ts`, its test); icons + `panel.css`
  tokens; `hud.ts` tab/Problems rendering; `main.ts` handler changes; and, on the 3D side, one scout to confirm AA on
  a real-GPU build or by code reading. File ownership is disjoint; `index.html` and `style.css` stay with the lead
  to avoid conflicts, and new CSS goes in `panel.css`.
- **Waves 2 to 4**: one HUD agent per remaining slice (they share `hud.ts`/`index.html`, so run them one slice at a
  time), plus up to 3 render agents in parallel on distinct files. Never more than 8 agents at once.
- **Review**: after each slice a read-only reviewer checks anti-goals (nothing unreachable, no second data source) and
  the lead captures before/after screenshots.
- **Advisor**: when an agent fails the same step twice, or a design choice has real trade-offs, the lead sends a short
  read-only question to a fresh Opus agent, and to Fable only for the hardest (the player asked for either).
- Subagents never start dev servers or run the full suite. Every slice ends with `npm run check`.
- All work is commits on `goteamgo/practical-mendel-hl9vwd` and one draft PR. Slices are separate commits, each
  green on its own.

## Verification

- Unit tests for `problemsModel` (grouping by priority, all recommendations shown, rebuild count, empty state).
- Updated raw-string tests only where markup moved; a new test that every `data-overlay` value and every previously
  existing dock `id` still exists.
- `npm run check` (tsc, build, full suite) at each slice end; `perfBudget` for the 3D track.
- Screenshots of the dock in each tab at 1440x900, with example saves loaded via `__isoDebug.loadShowcase()`; compare
  with the mockup. Caveat: SwiftShader screenshots are flatter than a real GPU; frame time is not measured here.

## Calls I made (the player can overrule)

- Approach 2 (slice by slice, in place).
- Dock width about 340 px; minimap shrinks from 196 px to about 112-148 px with pins.
- Census, Rival Realms, Regional, doctrine, Auto and vitals go to a collapsed "City details" block under Problems.
- Severity mapping: `critical` = Fix now, `high` = Soon, `opportunity` = Ways to grow.
- Top-bar consolidation is last and may slip if it breaks too many pinned tests.
- "Dim everything else" and the "Place here" confirm bar are stretch items.
- 3D polish is capped at four items and starts after Slice 1.

## Left to the builder

- Whether the game has, or should reuse, an existing "rebuild" action for a collapsed ruin (a zone tool at that tile,
  Smart Fix, or the inspector). If none fits, the Rebuild group ships as Show only, or is cut and reported.
- Exact severity colours, spacing values and the icon artwork, within the stated contrast rule.
- How to scale the minimap canvas (`src/render/minimap.ts`) without breaking its click-to-jump.
- Per-recommendation cost pricing details and rounding.
- Final copy for each row, in the plain-language style the current advisor uses.

## Amendment (after the builder check, 2026-12-20)

A fresh reviewer checked this document against the code. I verified each point below before accepting it.

### Corrections to what the code does

- **Show and Fix.** One click on an advisor card today selects the tool, flies the camera and sets `smartFixMark`
  together; the mark is tied to its tool and cleared when a different tool is picked (`main.ts` ~1754). The outline
  only draws when a card carries a `ProblemKind` (plague, trash, road, power, water); service-gap rows (fire, police,
  hospital, school) carry only a focus point. Many recommendations (food, housing, jobs, goods, commerce, education,
  parks, `util_*`) have no focus at all.
- **Smart Fix is tile-driven**, so it can pick a different tool than a card shows. The Problems list must not use it
  to choose a tool (that would be a second source of truth). It is used only for the Rebuild row and the Inspect tab,
  where the tile is the subject.
- **Costs** are wood, stone and gold (plus faith) bundles from `TOOL_DEFS`, not one gold number.
- **The inspector has no Rebuild or Demolish button.** It has a Smart Fix pill (`hud.ts` ~2998, attributes
  `data-smart-tool`, `data-tile-x/-y`) and Upgrade buttons only for some buildings (`data-inspector-action="upgrade-*"`,
  `hud.ts` ~2411-2482). Demolish exists only as the drag tool `smite_clear` ("Clear / Demolish").
- **`UxTooling` builds part of the dock at runtime** (`src/ui/uxTooling.ts` ~146-232): the time-of-day slider, "Transit
  lines", "Replay tour", the trip-lens chips and the Traffic Diagnosis card, anchored with
  `getElementById('overlay-toolbar').closest('.panel-card')`. Moving the overlay buttons into a tab breaks that anchor.
- **Dock width** lives in `.workspace { grid-template-columns: 64px minmax(0,1fr) 252px }` (`style.css` ~348) and again in
  `.underground-bar { right: 252px }` (~3201). Both must follow the new width.
- **Test stubs.** Six test files build `HudView` against a hand-rolled `document` stub (for example
  `smartToolbar.test.ts` ~396): `getElementById` auto-creates mocks, `querySelector` mostly returns null, no
  `createElement`. New code in the `HudView` constructor or `updateMetrics` must not assume elements exist.
- **Filler recommendation.** When nothing else fires, `computeCityAttractiveness` pushes a `thriving` recommendation
  ("All City Desires Met!"). It is not a problem and must not appear in the list or the badge.
- **Ruins.** `ruinKind` is per tile (a burned 3x3 building is nine tiles), and ruins on zoned tiles can rebuild
  themselves when demand allows, while ruins on unzoned tiles (`zone === 'none'`) never do: the rebuild loop skips
  them (`civAi.ts` 1843, `if (t.zone === 'none') continue;`). Checked in code when the plan was written.
- **Click handlers are narrow.** The advisor handler (`main.ts` ~3394) listens on `#city-growth-advisor` only, and the
  Smart Fix handler (`hud.ts` ~542) on `#tile-inspector` only. Minimap pins, Rebuild rows and an Inspect action strip
  would do nothing until both are registered on the new elements (plan Task 5).
- **A Smart Fix outline is always tied to a tool** (`smartFixMark.tool`, cleared when a different tool is selected,
  `main.ts` ~1754).

### Decisions (my calls; the player can overrule)

1. **Fix** arms `rec.toolId`, flies to `focus` when there is one, and outlines the area: `problemTileKeys` for the five
   problem kinds, otherwise a generic ring of tiles within 6 of the focus, computed in UI code and drawn through the
   existing `smartFixMark`. **Show** appears only on rows with a focus. No new spot-finding for hospital, school, farm
   and the rest in this project; that is a later improvement to `locateSmartFixTarget`. **Show never arms a tool**: it
   flies and draws the same outline, tied to whichever tool is already active, so it stays until the player picks
   another tool or 45 seconds pass. **Fix** arms the row's tool first, then does the same.
2. **Cost text** lists the non-zero wood, stone, gold (and faith) costs of `TOOL_DEFS[rec.toolId]`, and nothing when
   Infinite Mana is on. It is the building's base cost, shown as it is; Fix only arms the tool, so no total is
   computed.
3. **Rebuild group** = lots (4-connected clusters of collapsed ruins) on unzoned tiles, one row per lot, nearest first.
   Its Fix is the existing Smart Fix on that lot's nearest tile, which offers "Clear Ruins" so the lot can be zoned
   and built again. No "Rebuild all" and no total cost. Closed or vacant shops are not included in this project.
4. **Inspect action strip** = Fix (the Smart Fix pill's own attributes), Upgrade (shown only when the inspector
   already renders an `upgrade-*` button; forwards the click), Demolish (arms `smite_clear`; it never demolishes
   instantly). **No Rebuild for a standing building**: the game has no such action and adding one is a new rule.
5. **"Ways to grow"** = the `opportunity` recommendations as compact rows, `thriving` dropped; the tab badge counts
   Fix now plus Soon only; the empty state reads "Nothing urgent. Your city has no open problems."
6. **Controls the mockup did not place:** civ selector and patron chip go in the City menu; Infinite Mana, Day Cycle and
   Audio switches go in the View menu (same `switch` inputs); the era badge stays beside the date; the rush, season and
   night pills, the beds/jobs/food chips and the growth-rate badge go in the collapsed "City details" block; Capital
   becomes an icon button beside the minimap; the Problem Badges switch goes at the foot of the Layers tab.
7. **`UxTooling`** is edited by the lead: the injected controls get stable slots in `index.html` (`#layers-extras`,
   `#traffic-lens-slot`) that it looks up by id, with the old selectors kept as a fallback.
8. **Dock width** becomes a CSS variable `--dock-w: 340px` used by both rules above.

### Differences from the mockup the player signed off

These are the places where the built version will not match the mockup, so they are easy to overrule:

- No Rebuild button on a standing building; Demolish arms the existing Clear tool.
- The Rebuild group shows burned-down ruins that will not rebuild on their own, one row per lot, with Show and Clear.
  No "Rebuild all", no closed shops.
- Show and Fix outline the exact spot only where the game already knows it (road, roundabout, subway, fire, power,
  aqueduct, police, sanitation, park, and the five problem kinds); elsewhere a ring around the focus.
- Costs read like "12 wood, 14 stone, 8 gold", not "800 gold" (the mockup's numbers were examples).
- "Ways to grow" are rows from real recommendations, not two lines of plain text.
