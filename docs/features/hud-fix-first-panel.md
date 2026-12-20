# Fix-first HUD (Problems, Layers and Inspect tabs, one-row top bar)

Why: the player found the HUD confusing. The right-hand panel was a long stack of cards that did not help them find and
fix problems, and the map overlay buttons were hard to read. They asked for a panel that makes it easy to navigate, fix
and rebuild. Design: `docs/superpowers/specs/2026-12-20-hud-fix-first-panel-design.md` (its **Amendment** overrides the
text above it). Plan: `docs/superpowers/plans/2026-12-20-hud-fix-first-panel.md`. Draft PR #168.

## What the player sees

### Right panel

- A **health strip** at the top: the minimap with problem pins, appeal and mood, and the R/C/I bars.
- Three tabs below it, **Problems**, **Layers** and **Inspect** (`index.html` `#dock-tab-*` / `#dock-pane-*`).
  - Arrow keys, Home and End move between tabs (`src/ui/dockTabs.ts` `tabAfterKey`).
  - The last tab is remembered under the localStorage key `isometropolis.dock.tab` (`DOCK_TAB_STORAGE_KEY`).
  - Clicking a tile with the Inspect tool switches to the Inspect tab (`main.ts`, the `activeTool === 'inspect'`
    branch of the map left-click).
- The panel is 340 px wide, set by the CSS variable `--dock-w` in `src/ui/panel.css`. `.workspace` and
  `.underground-bar` in `style.css` both use it.

### Problems tab

- Every advisor recommendation is grouped by urgency into **Fix now** (`critical`), **Soon** (`high`) and **Ways to
  grow** (`opportunity`). A fourth group, **Rebuild**, lists burned-down ruins that will not rebuild on their own.
  - The model is `src/ui/problemsModel.ts` `buildProblemGroups`, the HTML comes from `src/ui/problemsView.ts`, and
    `src/ui/problemsPanel.ts` writes it to the DOM.
  - The `thriving` filler ("All City Desires Met!") is never shown or counted.
- The tab badge counts Fix now plus Soon only. It is red while there is anything to fix and green at zero. The line
  "Nothing urgent. Your city has no open problems." shows only when every group is empty: Fix now, Soon, Ways to grow
  and Rebuild. With only growth ideas or ruins listed, the badge is green but that line stays hidden.
- Each row shows its cost and up to two buttons:
  - **Show** flies the camera to the spot and outlines it, and never arms a tool. The outline is tied to whichever
    tool is already active, so it stays until the player picks another tool or 45 s pass (`SMART_FIX_MARK_MS` in
    `main.ts`). Show appears only on rows with a map spot.
  - **Fix** arms the row's tool (`rec.toolId`), then does what Show does.
  - The cost is the tool's base cost from `TOOL_DEFS`, listing non-zero wood, stone, gold, then faith, for example
    "12 wood, 14 stone, 8 gold". The cost is blank when Infinite Mana is on (`formatToolCost`).
- The outline:
  - covers the exact tiles for the five problem kinds (plague, trash, road, power, water) through `problemTileKeys`;
  - is otherwise a ring of tiles within 6 of the focus (`OUTLINE_RING_RADIUS`, `ringTileKeys`);
  - is drawn through the existing `smartFixMark`.
- **Rebuild** rows:
  - A lot is a 4-connected cluster of collapsed ruins on unzoned tiles (`zone === 'none'`), one row per lot, nearest
    first (`findRuinLots`).
  - The scan is cached and refreshed every 10 ticks, not every frame (`createRuinLotCache`). Each refresh of the list
    re-checks the cached tiles, so a lot the player just cleared leaves the list at once, even while paused.
  - Their Fix runs Smart Fix on the lot's nearest tile, which offers Clear Ruins.
- A **Why** toggle opens each row's explanation. An open explanation survives the per-tick refresh.
- The list does not rewrite itself while the pointer or keyboard focus is inside it.
- Minimap pins use the same Show behaviour. `src/ui/smartToolClick.ts` reads
  a clicked button's `data-advisor-*` attributes into one request, and `main.ts` `onAdvisorClick` runs it. The same pair
  serves rows, pins, the Layers fix button and the Inspect strip.

### Layers tab

- The overlay buttons are in four labelled groups (`src/ui/overlayGroups.ts` `OVERLAY_GROUPS`), with Normal first:
  - **Safety and services:** services, threats, utilities, network gaps.
  - **Economy:** traffic, land value, zoning, trade.
  - **Land:** fertility, resources, noise, defense (high ground, forest cover, narrow passes).
  - **People and culture:** realms, faith, civic, tourism.
- The legend is a card on the map, bottom left (`#overlay-legend`, `#overlay-legend-title`, `#overlay-legend-note`).
  It is hidden for Normal and says in one sentence what the layer shows (`OVERLAY_COPY`).
- The traffic lens chips show only with Traffic (`showsTrafficTools`, `#traffic-lens-slot`).
- Each layer's legend name is the same as its button text, pinned by `overlayGroups.test.ts` ("Land value",
  "Ore and wood").
- On the Services layer, **Fix the weakest area** arms the tool for the worst Fix now or Soon service gap of the
  chosen kind (`weakestServiceGap`, `#layers-fix-slot`, `renderLayerFixHtml`). A Fix now row always beats a Soon row;
  within a group the row with the most underserved residents wins (`underserved`, carried from the advisor's
  `BuildRecommendation`). With every service showing, that picks the worst service, not the first in the list.
- `UxTooling` injects some controls into the dock at runtime: Transit lines, Replay tour, the trip lens and the
  Traffic Diagnosis card. They land in stable slots (`#layers-extras`, `#traffic-lens-slot`), with the old selectors
  kept as a fallback.

### Inspect tab

- An action strip sits above the tile inspector (`src/ui/inspectActions.ts`, `#inspect-actions`). It has three
  buttons:
  - **Fix** uses the Smart Fix pill's own tool and tile. It is hidden when Smart Fix would only pick Inspect.
  - **Upgrade** shows only when the inspector already renders an `upgrade-*` button, and forwards the click to it
    (`src/ui/upgradeButton.ts` `findUpgradeButton`, `forwardInspectorAction`). Its cost keeps its units ("gold",
    "stone"). If that button has gone or is disabled by the time of the click, the player hears "That upgrade is not
    available right now. Select the building again to see what it can do." instead of nothing.
  - **Demolish** arms the Clear tool (`smite_clear`). It never removes a building on its own, and is hidden on empty
    ground.
- There is no Rebuild button for a standing building: the game has no such action.

### Top bar

- One 48 px row, in this order:
  - the city name button, date and era badge;
  - the speed buttons;
  - the resource chips with their rates;
  - Undo and Redo;
  - the **City**, **World** and **View** menu buttons.
- The menus are native `popover` elements (`#menu-city`, `#menu-world`, `#menu-view`):
  - **City:** civ selector, patron chip, City Hall, Utilities, Pantheon, Ages.
  - **World:** Oracles (with its badge), Wrath, Map generator, World / Save.
  - **View:** Infinite Mana, Day Cycle and Audio switches; the time-of-day slider; Sky & Audio; X-Ray; Follow;
    Catalog; Blueprints; Photo.
- When the window is narrow, only the resource chips scroll sideways. Undo/Redo and the menu buttons always stay
  visible. Each menu opens under its own button, right edges lined up, kept 8 px inside the window
  (`src/ui/menuPlacement.ts`, set on `beforetoggle`, which the popover polyfill fires too). Sky & Audio opens just left
  of the View menu. The panel.css spot under the bar's right end is only the fallback.
- Rates of 100 or more show whole numbers (`+1009/t`). Smaller rates keep one decimal (`-31.0/t`)
  (`src/ui/rateText.ts`).
- Photo mode still hides the bar, and hides any open menu too. Leaving Photo mode does not bring a menu back.
- The tour's Follow and Time of day steps point at controls inside the View menu. The tour opens that menu for those
  steps and closes it afterwards, but leaves alone a menu the player had already opened (`src/ui/tourMenus.ts`
  `syncTourMenus`, called from `uxTooling.ts`).

## Rates and limits

| Rule | Value |
|---|---|
| Dock width | `--dock-w: 340px` |
| Generic outline ring | 6 tiles (`OUTLINE_RING_RADIUS`) |
| Outline lifetime | 45 s (`SMART_FIX_MARK_MS`) or until another tool is picked |
| Ruin lot rescan | every 10 ticks (`createRuinLotCache(10)`) |
| Problems badge | Fix now + Soon only |
| Top bar | one row, 48 px, no wrap; chips scroll below about 1440 px |

## Tests

New test files (test counts from the source):
- `problemsModel` (33)
- `problemsView` (24)
- `problemsPanel` (16)
- `dockTabs` (19)
- `dockLayout` (7)
- `smartToolClick` (8)
- `overlayGroups` (7)
- `inspectActions` (14)
- `topBarLayout` (14)
- `tourMenus` (9)
- `menuPlacement` (7)
- `upgradeButton` (9)

`uxTooling.test.ts` gained tests for the dock slots and the tour opening the View menu.

Browser test: `node tools/hudMenusE2E.mjs` (dev server on 5190, or `BASE_URL`) clicks the real City, World and View
menus, a switch, Sky & Audio, City Hall and the tour at 1440x900 and 1280x800, and exits 1 on any failure. 46 checks
passed on 2026-12-20. None of these are in
`HEAVY_TESTS`. Most are pure-function or markup-string tests, because vitest here has no jsdom.

## Playtest

Every playtest ran in headless Chromium against the dev server on port 5190, with the showcase city at 1440x900. All
clicks were scripted.

- **Slice 1:**
  - all three tabs render;
  - Show flies without arming a tool, and Fix arms its tool;
  - pins, the Why toggle, a Rebuild row and the tour's Layers step work.
- **Slices 2 and 3:**
  - the four layer groups render, and the legend card sits on the map and hides for Normal;
  - the traffic lens shows only with Traffic;
  - an Inspect click switches tabs;
  - Upgrade forwarding spent resources;
  - Demolish armed `smite_clear` and did not remove the building;
  - the weakest-area button showed for police, fire, health and all.
- **Slice 4:**
  - at 1440 the View button ends at x=1434;
  - at 1280 the chips scroll and Undo/Redo and the menus stay visible;
  - the menus open at x=1201 to 1428;
  - City Hall opens its dialog, and Sky & Audio opens inside View;
  - the Day Cycle switch toggles;
  - the tour's Follow and Time of day highlights are visible with the View menu open;
  - no page errors.

The playtests found and fixed:
- the list rewriting under the pointer;
- emoji in button labels;
- a small pin hit area;
- the layer groups squeezing into two columns;
- Fix offered when Smart Fix would only pick Inspect;
- Demolish shown on empty ground;
- the layer sentence shown twice;
- the top bar overflowing at 1440;
- menus opening past the window edge;
- the tour pointing at hidden controls.

To capture the panel: `node tools/hudShots.mjs --url http://127.0.0.1:5190 --out captures/hud/<label> --tab all`.
`--overlay <name>` also captures a layer.

## Known limits

- **Dim everything else** (spec Task 10) was dropped. One shader uniform (`uDim` in `materials3d.ts`) darkens the
  ground and buildings without a new pass, but roads, water, trees and vehicles would stay bright. Doing it properly
  means patching each of those materials, which is more than the cheap tint the design allowed.
- The popover polyfill path was not run in a browser: Chromium cannot switch native popovers off, and deleting the
  native API leaves Chrome's own popover styles in place, which would give false failures. `menuPlacement.ts` uses
  only `beforetoggle` (with `newState`), which the polyfill source dispatches. The `switch` polyfill IS covered:
  Chromium has no native switch, so `hudMenusE2E.mjs` runs the polyfilled Day Cycle switch inside the View menu.
- 1440 px has about 22 px to spare. Late in a big game, five-digit stockpiles can make the chips scroll at 1440 too.
  The menus stay visible.
- On the tour's Follow step, clicking the map closes the View menu (normal popover light-dismiss) and hides the
  highlight until the step changes.
- Show outlines the exact spot only where the game already knows it. Hospitals, schools, farms and the like get a
  ring around the focus. Better spot-finding belongs in `locateSmartFixTarget`.
- The Rebuild group lists only ruins on unzoned tiles. Closed or vacant shops are not included.
- Real-GPU look and frame time were not measured. This work is DOM and CSS only and touches no `src/render3d/` file.
