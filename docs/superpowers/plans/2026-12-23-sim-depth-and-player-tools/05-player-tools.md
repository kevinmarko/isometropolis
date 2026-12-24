> Area spec for the plan in `../2026-12-23-sim-depth-and-player-tools.md`. It was written from a read-only check of
> `main` at 684caa3 on 2026-12-23. Line numbers move; search for the named function if one looks wrong.
> The throwaway probe scripts it mentions were not kept.

# Audit 5: player tools (palette and shortcuts, route query and follow-cam, inspection and polish)

Checked against `origin/main` 684caa3. No tracked file was changed.

**How things were checked.** Each finding is tagged:

- **[ran]**: reproduced with a vitest probe in a throwaway probe folder, or in headless Chrome with a harness in a throwaway probe folder (the real UI code bundled with esbuild into a copy of `index.html`; no server).
- **[read]**: from reading the code only. Confidence is high unless it says otherwise.

The dev server was not started and the full suite was not run. No jsdom is installed, so this repo's DOM tests use hand-made stubs. The test plans below lean on pure functions for that reason.

## Summary

| Item in the request | Verdict |
|---|---|
| Ctrl+K palette | Partly built |
| Arrow keys, Recent Tools, cost and hotkey badges, search beyond tools | Missing |
| `?` shortcuts sheet | Missing, and `?` is already taken |
| Route Query overlay | Built |
| Clickable rows, hover-isolate, category chips | Missing |
| Follow-Cam | Partly built (Next and Exit) |
| Prev, role filters, Street Zoom, Photo button, Ride Line | Missing |
| Lot Design Picker live preview | Missing |
| Catalog build hints and Arm Tool | Missing |
| Landfill Jump buttons | Missing |
| Bore button in X-Ray bar | Built |
| Water pipe button in X-Ray bar | Missing |
| Building card quick actions | Partly built (design buttons only) |
| Timelapse keeps its place across years | Missing (a confirmed bug) |

Fix first, whatever else is chosen:

1. Timelapse playback resets every new year.
2. The Architecture Catalog states the wrong age on 557 of 1,777 designs.
3. The palette opens over Photo Mode and lets clicks through to the map.
4. Follow-cam Next jumps to rival cities.

---

## Area 1: Command palette and shortcuts

### What exists

- **Open:** the Find button on the left rail (`index.html:218`) or Ctrl/⌘+K (`src/ui/hud.ts:687-699`). Ctrl+K is refused while a modal dialog is open.
- **Panel:** `#flyout-search` popover (`index.html:257-272`), styles at `src/style.css:412-505`.
- **Behaviour:** typing renders up to 12 hits (`hud.ts:738-761`) from `searchTools` (`src/sim/smartTools.ts:1136-1190`). Enter arms the first unlocked hit, click arms any unlocked hit (`hud.ts:556-585`), and `activateSmartToolChoice` (`hud.ts:717-736`) presses the toolbar button.
- **A small hint line** already sits in the footer (`index.html:1582`: "WASD pan · Q/E rot · \ X-Ray · ⇧F Follow · ⇧C Photo"). There is no shortcuts sheet.

### The real hotkeys

**23 tool keys**, out of 245 tools, with no duplicates **[ran]**:

- I inspect, H pan, B rally banner, X smite clear
- R road, Z house, F farm, T shrine, M market, K defence, U wonder, P forest
- Y fertility, O ore, C rain, N sun, J heal, V settlers, L avatar
- Shift+6 volcano, Shift+7 lightning, Shift+8 meteor, Shift+9 tornado

**9 overlay keys:** 0 to 8 (8 pressed again cycles services).

**About 22 global actions** (`src/main.ts:5260-5539`, `5953-5965`; `hud.ts:687`):

| Keys | Action |
|---|---|
| Ctrl/⌘+Z; Ctrl/⌘+Shift+Z or Ctrl+Y | Undo; redo |
| Ctrl/⌘+S | Quick save |
| Ctrl/⌘+K | Find a tool |
| WASD; arrows | Pan |
| Q, E | Turn the camera |
| + or =, - or _ | Zoom |
| G | Grid |
| [ ] | Road style |
| R | Rotate the building or stamp |
| Tab or R while dragging | Flip the bend |
| \ | X-Ray |
| Shift+F | Follow-cam |
| Shift+C; H | Photo mode; hide its bar |
| Shift+P | Master plan |
| Esc | Cancel or close |
| Space (tap; hold and drag) | Pause; pan |
| / or ? | Route Query |

**Blueprint stamp** (`main.ts:736-769`): Q/E rotate, X/Y mirror, M symmetry, Esc.

**Mouse:** Shift-drag straight line, Alt-drag block grid, Shift/⌘ box select, right-click cancel, middle or right drag pan.

So "35+" holds: the real figure is over 50.

### Claims that are wrong or out of date

- **`?` is not free.** It toggles Route Query together with `/` (`main.ts:5504`), and the inspector button advertises "(/)".
- **The palette says "181 tools"** (`index.html:218`, `262`). There are 245, and 247 after #212.
- **`smartTools.ts` holds only the tool search.** Keyboard handling is in `main.ts`, and `toolSelection.ts` has the key-name helper.

### Problems

1. **No arrow navigation.** After ArrowDown the focus stays in the box and nothing is selected. **[ran]**
2. **Photo Mode.** Ctrl+K opens a visible palette over the clean photo view with `pointer-events: none`. The point over a result returns the canvas, so a click goes to the map underneath. Enter still arms a tool. **[ran]**
3. **Keys go dead.** Open with the Find button, pick the tool that is already armed: focus returns to `#rail-btn-search` **[ran]**. `main.ts:5306-5308` then ignores WASD, overlay and tool keys until the map is clicked **[read]**. A locked hit is likely to do the same.
4. **Only tools are searchable.** "budget", "city hall", "save", "overlay", "catalog", "follow" and "timelapse" return nothing. "photo" returns only the solar farm. **[ran]**
5. **Cost badges would be wrong if taken from `TOOL_DEFS`.** Five tools disagree with what is charged: T-interchange, cloverleaf, Grand Central 4x4, landfill (shows 2/2/4 wood/stone/gold, charges 10/8/14) and outpost. Landfill and outpost charges were run **[ran]**; the three stamps were read from `engine.ts:7246-7280`. Road prices depend on the chosen road style.
6. **Non-QWERTY keyboards** **[read]**. Panning uses the physical key (`main.ts:5478`), while Q/E and tool keys use the typed letter (`5480-5503`). On AZERTY, the physical W key pans and also picks House. The physical A key pans and also turns the camera.
7. Locked results do not say which age unlocks them. **[read]**
8. The Pan (H) and Rally Banner (B) tooltips do not show their keys. **[ran]**
9. Minor **[read]**: Ctrl+K has no text-box guard (it pulls focus out of the district name box). Tool keys still work in Photo Mode.
10. Narrow screens are fine: the palette fits at 500 px wide. **[ran]**

### Improvements, ranked

1. Arrow keys, plus fixes 2 and 3. High value, low risk.
2. Shortcuts sheet built from one list, with the AZERTY fix. High value, low risk.
3. Cost and hotkey badges, Recent Tools. Medium-high value, low risk.
4. Search overlays, studios and dialogs. Medium value, low risk if it "clicks the existing button".

---

## Area 2: Route Query and Follow-Cam

### What exists

**Route Query**

- Open with the inspector's "🧭 Route Query" button (`hud.ts:3659`), `/`, or the citizen feed (`main.ts:4415`).
- `computeRouteQueryLinks` (`src/render/routeQuery.ts`) returns up to 8 links in five categories: commute, retail, freight, transit, civic.
- Arcs are drawn on the 2D pass over the 3D view (`src/render/sprites.ts:2829`).
- The inspector lists them as **coloured `<span>` words joined by " · "** (`hud.ts:3669-3680`). There are no rows, so "make rows clickable" means building them.

**Follow-Cam**

- Open with Shift+F, the rail or flyout button, or by clicking a car or person with Inspect (`main.ts:4677`, `5845-5930`).
- The card (`index.html:1611-1620`) has Next and Exit only.
- `cycleTarget(state, delta)` already accepts -1 (`followCam.ts:213`), so Prev is cheap.
- City Hall line cards (`modals.ts:2175-2280`) have edit, colour, rename, loop, fleet, capacity, schedule, fare and delete. No Ride button.

### Claims that are wrong or out of date

- "Smoothly interpolating along the line" is only needed for some lines.
  - A line may have a real sim unit with its `lineId` (follow that).
  - Otherwise the renderer draws a timetable vehicle (`src/render3d/dynamic/transit.ts:1564-1580`).
  - Not drawn: underground-only metro lines, and automatic ferry lines beyond the third (`transit.ts:922-936`). Only these need path interpolation.
- In the showcase city, 9 of 15 lines had no sim unit (3 metro, 6 ferry). **[ran]**

### Problems

1. **The inspector is rewritten every sim tick** (`hud.ts:4034`, called from `main.ts:6043`, about every 1.35 s). Any hover or focus inside it is lost. Clickable rows must live outside the rewritten element. **[read]**
2. **Next jumps to other cities.** The showcase had 262 units, 199 of them another civ's. 40 presses landed on a rival unit 14 times. `cycleTarget` has no civ filter, though `pickTarget` prefers your own. **[ran]**
3. **The line fallback uses the wall clock** (`followCam.ts:255-260`, `Date.now()/600`). It moves while the game is paused, ignores speed and hops tile to tile. **[read]**
4. Arcs are not drawn in the X-Ray view, and nothing says why. **[read]**
5. Photo Mode hides the follow card (`src/style.css:3390`) while following continues. A Photo button must say how to get back (Esc). **[read]**
6. **Performance is fine.** Link computation took 0.52 ms median, 4.6 ms p95 and 8.8 ms max, and is cached per tick. No optimisation task is needed. **[ran]**

### Improvements, ranked

1. Next stays in your city, plus Prev. High value, very low risk.
2. Ride Line on City Hall cards. High value, medium risk.
3. Clickable route rows with chips. Medium-high value, medium effort.
4. Role filters, street zoom, photo button. Medium value, low risk.

---

## Area 3: Inspection, catalog, utilities, timelapse

### What exists

- **Lot Design Picker** (`src/ui/lotDesignPicker.ts`): opened by "Pick…" (`main.ts:5644-5659`). A modal list of names and styles, with no picture. It charges `LOT_DESIGN_COST` (5 gold) through `setLotDesignSeed` (`engine.ts:2177`) when it closes.
- **Architecture Catalog** (`src/ui/architectureCatalog.ts`): opened by `#btn-arch-catalog` (`main.ts:5666-5674`). Seen designs are buttons that fly to the building. Unseen ones are inert, locked list items (line 95).
- **Utilities report** (`src/ui/utilityReport.ts:181-188`): landfill rows are text and a fill bar.
- **X-Ray bar** (`index.html:1589-1608`): Bore Tunnel, Curve, Station, Portal, New Line, Erase. Water pipes are the Aqueduct tool `civ_aqueduct` (`index.html:748`), which is not on the bar. The "Bores" filter means underground road and rail tunnels.
- **Building card** (`src/ui/uxTooling.ts:390-420`, `main.ts:5791-5842`): facts, Reroll, Pick, restore, close. 3D view only.
- **Timelapse** (`hud.ts:2588-2669`, `src/ui/timelapseView.ts`): play, speed, scrubber. Up to 60 frames, one per pace year.

### Problems

1. **Timelapse loses its place.** Scrub to the second year, press Play, let one year pass: the scrubber jumps to the newest year, Play stops and focus drops to the page. **[ran]** Cause: any new frame rewrites the panel and sets the index to the last frame (`hud.ts:2588-2600`). Keep the position by **year**, not index, because the 60-frame cap shifts indices.
2. **Wrong age in the catalog** (`architectureCatalog.ts:91`). `minEra` is a style era (1 to 5), and `src/render/styleEra.ts` maps Age I to 1, Age II to 2 or 3, Age III to 4 or 5. The label uses `ceil(minEra/2)`, so style 2 shows "Age 1+" (needs Age II) and style 4 shows "Age 2+" (needs Age III). That is 242 + 315 = 557 designs. **[read, counts ran]**
3. Build hints must allow for more than age **[ran counts, read filters]**:
   - Some designs stop appearing later (`maxEra` in `residentialExpansion.ts:1742`, `civicStyleCatalog.ts:2872`), and `DesignEntry` does not carry it.
   - City-style designs (578) also need a district set to that style.
   - Style eras 3 and 5 appear only in some neighbourhoods.
4. The X-Ray bar is 461x141 px at 900x700 and already covers the zoom and rotate buttons. Another button can make it wrap taller. **[ran]**
5. The picker is 640 px wide, centred and modal (`src/style.css:4608`), so a live preview behind it would be hidden. **[read]**
6. A side finding outside these areas: the outpost's placement preview reports 120/80/0 and "4 blueprints", while only 30 wood and 20 stone are charged. **[ran]**

### Improvements, ranked

1. Timelapse fix. High value, small.
2. Catalog age fix, then hints and Arm Tool. High value, small to medium.
3. Lot design preview. High value, medium. Cheaper than it looks, see U12.
4. Landfill Jump and water pipe button. Medium value, small.
5. Card quick actions. Medium value, small to medium.

---

## Plan tasks

Each new module keeps work out of the large shared files. Sizes are S, M and L.

### U1. Timelapse keeps your place (S, Sonnet)

- **Files:** create `src/ui/timelapsePlayer.ts` and `src/__tests__/timelapsePlayer.test.ts`; modify `src/ui/hud.ts` (timelapse fields near 510-515, `syncTimelapsePanel`).
- **Interfaces:**
  - `resolveTimelapseIndex(frames: readonly Pick<TimelapseFrame,'paceYear'>[], pos: { paceYear: number|null; followLatest: boolean }): number`
  - `class TimelapsePlayer { constructor(panel: HTMLElement, isVisible: () => boolean); sync(frames: readonly TimelapseFrame[]): void; stop(): void }`
- **Tests:**
  - "keeps the year being viewed when a new year is recorded": same `paceYear` after append.
  - "keeps the nearest year when the cap drops a frame".
  - "stays on the newest year if it was on it".
  - "empty history gives index 0".
  - "playback carries on across a new year": fake timers; button still says Pause and the index keeps rising.
- **Risk:** none with #212 or #213.

### U2. Palette keyboard use and fixes (M, Sonnet)

- **Files:** create `src/ui/toolPalette.ts` and `src/__tests__/toolPalette.test.ts`; modify `hud.ts` (556-596, 687-699, 738-761 move out), `index.html` (218, 257-272), `src/style.css` (412-505).
- **Interfaces:**
  - `movePaletteSelection(active: number, delta: 1|-1, locked: readonly boolean[]): number`
  - `shouldOpenPalette(e, ctx: { modalOpen: boolean; photoMode: boolean; typingElsewhere: boolean }): boolean`
  - `class ToolPalette { constructor(pop: HTMLElement, input: HTMLInputElement, results: HTMLElement, deps: { era(): number; activate(t: ToolId): void; isBlocked(): boolean }); open(): void }`
- **Behaviour:** listbox roles with `aria-activedescendant`; focus leaves the rail button on any choice; the label counts `TOOL_DEFS`; locked rows say "Needs Age II".
- **Tests:**
  - "arrows wrap and skip locked rows".
  - "Enter arms the highlighted row".
  - "Ctrl+K is refused in photo mode, over a dialog and while typing".
  - "choosing the armed tool leaves no button focused".
  - "the label states the real tool count".
  - "a locked row names its age".
- **Risk:** low. #212 edits other lines of `index.html` and one line of `hud.ts`.

### U3. Cost badges, key badges, Recent Tools (M, Sonnet)

- **Files:** create `src/ui/toolCost.ts`, `src/ui/recentTools.ts`, `src/__tests__/toolCost.test.ts`, `recentTools.test.ts`; modify `toolPalette.ts`, `main.ts` (`selectTool` records use).
- **Interfaces:**
  - `toolCost(tool: ToolId, roadStyle: RoadStyle): { wood: number; stone: number; gold: number } | null`, read from `STRUCTURE_DEFS` / `ROAD_STYLE_DEFS`, falling back to `TOOL_DEFS` for tools that place no structure.
  - `RECENT_TOOLS_KEY = 'isometropolis_recent_tools_v1'`
  - `readRecentTools(store: Pick<Storage,'getItem'>|null): ToolId[]`
  - `pushRecentTool(store: Pick<Storage,'getItem'|'setItem'>|null, tool: ToolId): ToolId[]`
- **Tests:**
  - "badge matches what placing charges", looping over structure tools, landfill included.
  - "roads use the chosen style's price".
  - "no badge for a free tool".
  - "blocked storage gives an empty list".
  - "unknown ids and bad JSON are dropped".
  - "newest first, no repeats, at most 6".
- **Risk:** after U2 and #212 (`smartTools.ts`, `constants.ts`).

### U4. Search overlays, studios and dialogs (M, Sonnet)

- **Files:** create `src/ui/paletteActions.ts` and `src/__tests__/paletteActions.test.ts`; modify `toolPalette.ts`.
- **Interfaces:**
  - `interface PaletteAction { id: string; kind: 'overlay'|'studio'|'dialog'|'command'; label: string; icon: string; keywords: readonly string[]; hotkey?: string; openerId: string }`
  - `PALETTE_ACTIONS: readonly PaletteAction[]`
  - `searchPalette(query: string, era: number): PaletteHit[]`
  - Running an action clicks `openerId`, so `main.ts` is not touched.
- **Tests:**
  - "budget, timelapse, follow, photo, catalog, save and overlay each find an action".
  - "every overlay is listed".
  - "every openerId exists in index.html".
  - "tool order is unchanged when no action matches".
- **Risk:** after U2.

### U5. Shortcuts sheet and keyboard fixes (M, Sonnet)

- **Files:** create `src/ui/shortcuts.ts`, `src/ui/shortcutsSheet.ts`, `src/__tests__/shortcutsSheet.test.ts`; modify `main.ts` (keydown: 5478 and 5504), `index.html` (footer button near 1582, new dialog, H and B tooltips), `src/style.css`.
- **Interfaces:**
  - `shortcutRows(): ShortcutRow[]`, with `ShortcutRow { keys: string[]; label: string; group: 'Tools'|'Overlays'|'Camera'|'Edit'|'View'|'Blueprint'|'Mouse' }`; tool and overlay rows derive from `TOOL_DEFS` and `OVERLAY_DEFS`.
  - `slashKeyAction(key: string): 'route'|'sheet'|null`
  - `isCameraKey(code: string): boolean`; camera keys (WASD, Q, E) go by physical key and never also pick a tool.
- **Tests:**
  - "every tool and overlay key appears once".
  - "no key is listed twice in one context".
  - "/ toggles routes and ? opens the sheet".
  - "on AZERTY the physical W pans and picks no tool".
  - "QWERTY behaviour is unchanged".
- **Risk:** `main.ts` keydown is one function, so only this task edits it.

### U6. Route Query panel (M, Sonnet)

- **Files:** create `src/ui/routeQueryPanel.ts` and `src/__tests__/routeQueryPanel.test.ts`; modify `index.html` (panel beside the inspector), `hud.ts` (3669-3680), `routeQuery.ts`, `sprites.ts` (2829), `main.ts` (handlers), `src/style.css`.
- **Interfaces:**
  - `routeLinkKey(l: RouteQueryLink): string`
  - `filterRouteLinks(links, cats: ReadonlySet<RouteQueryCategory>): RouteQueryLink[]`
  - `class RouteQueryPanel { constructor(root: HTMLElement, deps: { onHover(key: string|null): void; onFly(c: Coord): void; onInspect(c: Coord): void; onFilter(cats: ReadonlySet<RouteQueryCategory>): void }); update(origin: Coord|null, links: RouteQueryLink[]): void }`
  - `drawRouteQueryOverlay(..., timeSec, view?: { focusKey?: string|null; categories?: ReadonlySet<RouteQueryCategory> })`
- **Behaviour:** each row is a button. Hover or focus isolates its arc; click flies to the end that is not the origin. The DOM is rewritten only when the content changes. In X-Ray the panel says the arcs show above ground.
- **Tests:**
  - "one button per link".
  - "chips count and filter".
  - "the same links on the next tick do not rewrite the panel".
  - "click flies to the far end and keeps the origin selected".
  - "with a focus key only that arc is drawn".
- **Risk:** `hud.ts` `updateInspector` only.

### U7. Follow-Cam controls (M, Sonnet)

- **Files:** modify `src/render/followCam.ts`, `main.ts` (1713-1762, 3238-3275), `index.html` (1611-1620), `src/style.css` (3283-3306); create `src/__tests__/followCam.test.ts`.
- **Interfaces:**
  - `type FollowFilter = 'all'|'transit'|'freight'|'emergency'|'people'`
  - `followRoster(state, filter: FollowFilter, civId: number|null): number[]`
  - `cycleTarget(state, delta: 1|-1 = 1, opts?: { filter?: FollowFilter; civId?: number|null }): FollowTarget|null`
  - Buttons `#btn-follow-prev`, `[data-follow-filter]`, `#btn-follow-zoom` (street zoom on and off), `#btn-follow-photo` (Photo Mode, still following).
- **Tests:**
  - "Next stays in your city".
  - "Prev undoes Next".
  - "the transit filter returns only transit roles".
  - "an empty filter keeps the current target and says so".
- **Risk:** low.

### U8. Ride Line (M, **Opus**)

Why Opus: the camera has to stay smooth across three position sources (sim unit, renderer timetable, undrawn line), with pause, speed and culling.

- **Files:** modify `src/render3d/dynamic/transit.ts`, `src/render3d/renderer3d.ts`, `followCam.ts`, `main.ts`, `modals.ts` (button near 2257, delegation near 947); create `src/__tests__/rideLine.test.ts`.
- **Interfaces:**
  - `TransitManager.lineVehiclePose(lineId: string, vehicleIdx: number): { x; y; z; hx; hz } | null`. It must be recorded **before** the distance cull at `transit.ts:1597`.
  - `FollowCamController.followLine(state, lineId: string): 'unit'|'timetable'|'path'|'none'`
  - `FollowCamController.setLineSampler(fn: ((lineId: string, idx: number) => Pose|null) | null): void`
  - `advanceAlongPath(path: readonly Coord[], tiles: number, loop: boolean): { x: number; y: number }`, replacing the `Date.now()` fallback.
  - `data-transit-op="ride"`
- **Behaviour:** an underground line says so on the card and offers X-Ray.
- **Tests:**
  - "follows the line's own unit".
  - "else follows the drawn vehicle".
  - "an undrawn line holds still while paused".
  - "no frame-to-frame jump over one tile at 1x".
  - "every line card has Ride".
- **Risk:** after U7. #213 also edits `renderer3d.ts`, so land it first. It does not touch `dynamic/transit.ts` or `followCam.ts`.

### U9. Catalog: right age, hints, Arm Tool (M, Sonnet)

- **Files:** create `src/ui/catalogHints.ts` and `src/__tests__/catalogHints.test.ts`; modify `architectureCatalog.ts`, `src/render3d/buildings/designCatalog.ts`, `main.ts` (5666-5674).
- **Interfaces:**
  - `ageForStyleEra(styleEra: number): 1|2|3` (1→1, 2-3→2, 4-5→3)
  - `DesignEntry` gains `maxEra?: number; theme?: DistrictArchTheme`
  - `buildHintFor(entry: DesignEntry, ctx: { age: number; toolFor(st: StructureType): ToolId|null }): { text: string; tool: ToolId|null; lockedUntilAge?: 2|3 }`
  - `openArchitectureCatalog(state, onJump?, onArm?: (tool: ToolId) => void)`
- **Tests:**
  - "age label matches the styles each age draws".
  - "an unlocked unseen design offers a tool that places it".
  - "city-style designs name the district style".
  - "designs that stop appearing say so".
  - "Arm Tool arms and closes the catalog".
- **Risk:** **after #212**, which edits `GROUPS` (line 13) and `designCatalog.ts`. The age fix alone can ship first as an S.

### U10. Landfill Jump and water pipe button (S, Sonnet)

- **Files:** modify `utilityReport.ts` (188), `modals.ts` (608-623), `index.html` (1589-1608), `main.ts` (1121-1148, 3175-3240); extend `src/__tests__/utilUi.test.ts`.
- **Interfaces:** `<button data-landfill-x data-landfill-y>Jump</button>`; a "Water Pipe" button for `civ_aqueduct` wired like Station.
- **Tests:**
  - "each landfill row has a Jump button with its tile".
  - "Jump closes the report and flies there".
  - "the X-Ray bar offers Water Pipe and marks it when armed".
  - Check the bar by eye at 900x700.
- **Risk:** low.

### U11. Building card quick actions (S, Sonnet)

- **Files:** modify `uxTooling.ts`, `main.ts` (5791-5842); extend `uxTooling.test.ts`.
- **Interfaces:** `BuildingCardInfo` gains `actions?: InspectAction[]; canRouteQuery?: boolean`; `UxDeps.onCardAction(action: InspectActionId|'route-query', x: number, y: number): void`. Reuse `inspectActionsFor` (`src/ui/inspectActions.ts`) and the handler `hud.ts:680-685` forwards to.
- **Tests:**
  - "a damaged building offers the same fix as the Inspector".
  - "a rival's building offers no upgrade or demolish".
  - "card actions go through the Inspector's handler".
- **Risk:** low. No Follow button, since follow-cam tracks moving things, not buildings.

### U12. Live lot design preview (M, Sonnet)

This is simpler than it looks. The renderer's tile signature already includes `effectiveDesignSeed` (`renderer3d.ts:245`), and saves list fields one by one (`engine.ts:13802`). So a never-saved tile field is enough.

- **Files:** modify `src/types.ts`, `src/sim/tileShape.ts`, `src/sim/designSeed.ts`, `engine.ts` (new method beside `setLotDesignSeed`), `lotDesignPicker.ts`, `src/style.css`; extend `src/__tests__/designReroll.test.ts`.
- **Interfaces:**
  - `Tile.previewSeed?: number` (never saved)
  - `WorldState.previewLotDesign(x: number, y: number, seed: number|null): void` (marks the footprint dirty; no gold, no undo)
  - `effectiveDesignSeed` returns `previewSeed` when it is defined (0 means the original design).
- **UI:** a non-modal side panel. Click or focus previews, "Use this design" pays, Close and Esc restore.
- **Tests:**
  - "preview costs nothing and adds no undo step".
  - "preview is not in the save".
  - "closing restores the old design".
  - "confirming charges once".
  - "demolishing the lot ends the preview".
- **Risk:** `types.ts` and `engine.ts` overlap #212, so after it.

### Order and ownership

- **Lane A (palette and keys):** U2, U3, U4, U5.
- **Lane B (routes and follow):** U7, U8, then U6.
- **Lane C (polish):** U1, U10, U9, U12, U11.
- **Shared files:**
  - `hud.ts`: U1, U2 and U6 touch different functions.
  - `main.ts`: U3, U5, U6, U7, U8, U9, U10 and U11 touch different blocks; merge one at a time.
  - `modals.ts`: U8 and U10 touch different regions.
- **#212** (read with `git diff origin/main...origin/goteamgo/project-thread-r1bide`): in these files it adds two tool buttons and new subpalette counts in `index.html`, two tools in `smartTools.ts`, one line in `hud.ts` (about 2103), the "Nightlife & lofts" catalog group, a small `designCatalog.ts` change, type additions in `types.ts` and two small lines in `main.ts`. Merge it before U3, U9 and U12.
- **#213** (`origin/goteamgo/project-thread-a6o9v8`; terrain, water, roads, vegetation): in these areas it edits only `renderer3d.ts` (68 lines added, 10 removed). U8 adds to that file and U12 relies on its tile signature, so merge #213 before them.

## Choices for the owner

1. **What should `?` do?** Recommend: `?` opens the shortcuts sheet and `/` keeps Route Query.
2. **What does clicking a route row do?** Recommend: fly to the other end and keep the first building selected, so the arcs stay, with a small separate Inspect button.
3. **How should a design preview look?** Recommend: live on the real lot, free until "Use this design". The alternative, thumbnails in the list, needs an offscreen renderer.
4. **Should Follow-cam Next visit rival cities?** Recommend: your own city by default, with an "All cities" switch.
