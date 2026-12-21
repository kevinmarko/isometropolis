# HUD fix-first panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the right dock's stack of cards with a health strip and three tabs (Problems, Layers, Inspect), put the overlay legend on the map, and fold the two-row top bar into one row, without making any existing control unreachable.

**Architecture:** Keep the existing DOM, ids and data flow; move elements, do not rename them. New behaviour lives in small new modules under `src/ui/` (pure functions that build view models and HTML strings, unit-tested) and one stylesheet, `src/ui/panel.css`. `HudView` and `main.ts` only call into them. Four slices, each ending in a build that passes `npm run check`.

**Tech Stack:** TypeScript, Vite, vitest (no jsdom: tests read `index.html`/`style.css`/`hud.ts` as strings or call pure functions), plain DOM/CSS, native `popover`.

**Spec:** `docs/superpowers/specs/2026-12-20-hud-fix-first-panel-design.md` (read its **Amendment** first; it overrides the text above it). Mockup: https://claude.ai/artifact/Cmj5SW33ZD1XECnGQzefCo. The 3D polish track is a separate plan, written after Slice 1 lands (Task 7).

## Global Constraints

- Dock width is the CSS variable `--dock-w: 340px`, used by `.workspace` (`style.css` ~348) and `.underground-bar` (`style.css` ~3201); no literal `252px` may remain.
- Tabs are named exactly `Problems`, `Layers`, `Inspect`; the Problems badge counts Fix now plus Soon only.
- Severity mapping: `critical` = Fix now, `high` = Soon, `opportunity` = Ways to grow; the `thriving` filler recommendation is never shown or counted.
- **Show** flies the camera and outlines the spot but never arms a tool; **Fix** arms the row's tool, then does what Show does. The outline (`smartFixMark`) is always tied to a tool, so Show ties it to the tool already active (`activeTool` in `main.ts`).
- Generic outline ring radius is 6 tiles. Cost text lists non-zero wood, stone, gold, then faith, e.g. `12 wood, 14 stone, 8 gold`; empty when Infinite Mana is on.
- Every `id`, `data-tool`, `data-*`, `aria-*` already in `index.html`, the `#build-toolbar` boundary string, the `switch` input markup, `picker-float`, `.visually-hidden:not(.skip-link)`, the `#city-canvas` z-index rule stay; `.event-banner-host` stays absent from `style.css`; `PRIMARY_SMART_TOOLS.length <= 43` and 235 tools (`smartToolbar.test.ts`).
- New code in the `HudView` constructor or `updateMetrics` must tolerate missing elements: six tests build `HudView` against a stub `document` (`getElementById` returns mocks, `querySelector` mostly null, no `createElement`). Use `el?.addEventListener?.(...)` as `hud.ts` ~542 already does.
- New player-visible text is plain language and says what is wrong and what to build. No emoji in new UI (inline SVG from `src/ui/icons.ts`; rows do not print `rec.icon`). Text contrast at least 4.5:1. End every CSS animation under `@media (prefers-reduced-motion: reduce)`.
- New per-tick lists diff their HTML before writing (as `lastGrowthListHtml` does today). No `Math.random()`, no per-frame DOM work.
- Agents never start dev servers (port 5190 is started by the lead; 5189 is the player's), never run the full suite, never commit. The lead runs `npm run check` and commits; commit messages say what the player sees change and end with the session's attribution lines. Work is commits on `goteamgo/practical-mendel-hl9vwd` and one draft PR.

## Review Focus

Failure modes the spec implies that a person would hit; each has a test in the owning task.

1. An open "Why" explanation snaps shut when the list refreshes on the next tick (Task 2 test, Task 6 wiring).
2. A city with nothing wrong shows the `thriving` filler or a stale badge instead of the empty state (Tasks 1, 2, 6).
3. A row with no map spot gets a Show button or `NaN` focus attributes; Show arms a tool; a "select the building" row also arms a tool (Task 2).
4. The ruin scan costs a full-map pass on every refresh, or lists ruins that rebuild themselves, belong to another civ, or go stale after the player switches civ (Task 1).
5. A headline or detail containing `<` or `&` (a renamed district) breaks the markup (Task 2).

## Files

| File | Responsibility |
|---|---|
| `src/ui/problemsModel.ts` (new) | Pure: recommendations + ruin lots to grouped `ProblemEntry`s; cost text; ruin scan and cache; outline keys; weakest service gap. |
| `src/ui/problemsView.ts` (new) | Pure: HTML strings for the list, the badge, the minimap pins, the Layers "fix" button. |
| `src/ui/problemsPanel.ts` (new) | Thin DOM writer with diffing and open-"Why" memory; tolerates null elements. |
| `src/ui/smartToolClick.ts` (new) | Pure: read a `button[data-smart-tool]` click into `{tool, roadStyle?, tile?}`. |
| `src/ui/dockTabs.ts` (new) | Tab keyboard logic, stored tab, `mountDockTabs`. |
| `src/ui/overlayGroups.ts` (new) | The four overlay groups, per-layer copy, when the Traffic tools show. |
| `src/ui/inspectActions.ts` (new) | Pure: the action-strip buttons for a selected tile. |
| `src/ui/icons.ts`, `src/ui/panel.css` (new) | Inline SVG icons; tokens and styles for every new piece. |
| `index.html`, `src/style.css`, `src/ui/uxTooling.ts` | Lead only: markup moves, dock width variable, stable slots for runtime-injected controls. |
| `src/ui/hud.ts`, `src/main.ts` | Wiring only. |
| `tools/hudShots.mjs` (new) | Captures dock tabs and overlays for review. |

---

## Slice 1: Problems tab and the new dock

### Task 1: Problems model

**Files:** Create `src/ui/problemsModel.ts`; Test `src/__tests__/problemsModel.test.ts`.

**Interfaces:**
- Consumes: `BuildRecommendation` (`src/sim/civAi.ts`), `ProblemKind`, `problemTileKeys(tiles, civId, kind, focus): Set<string>` (`src/sim/problemSpots.ts`), `ToolId`, `Coord`, `Tile`, `MAP_SIZE` (`src/types.ts`), `ToolDef`, `TOOL_DEFS`, `isCollapsedRuin(t: {structure: string; ruinKind?: 'collapsed'})` (`src/sim/constants.ts`).
- Produces:
  ```ts
  export type ProblemSeverity = 'urgent' | 'soon' | 'grow' | 'rebuild';
  export interface ProblemEntry {
    id: string; severity: ProblemSeverity; title: string; cause: string; fixLabel: string; costText: string;
    toolId?: ToolId; selectAtFocus?: boolean; focus?: Coord; problem?: ProblemKind;
    smartFixAt?: Coord;            // rebuild rows only; equals focus
  }
  export interface ProblemGroups { urgent: ProblemEntry[]; soon: ProblemEntry[]; grow: ProblemEntry[]; rebuild: ProblemEntry[]; badgeCount: number; isEmpty: boolean }
  export type RuinTile = Pick<Tile, 'x' | 'y' | 'structure' | 'ruinKind' | 'zone' | 'ownerCivId'>;
  export const OUTLINE_RING_RADIUS = 6;
  export function formatToolCost(def: Pick<ToolDef, 'faithCost'|'woodCost'|'stoneCost'|'goldCost'>, infiniteMana: boolean): string;
  export function findRuinLots(tiles: ReadonlyArray<ReadonlyArray<RuinTile>>, civId: number, from: Coord): Coord[][]; // lots sorted by distance of their nearest tile to `from`; each lot's tiles sorted nearest first
  export function createRuinLotCache(refreshEveryTicks?: number): { get(tiles: ReadonlyArray<ReadonlyArray<RuinTile>>, civId: number, from: Coord, tick: number): Coord[][] }; // default 10
  export function buildProblemGroups(i: { recommendations: readonly BuildRecommendation[]; ruinLots: readonly Coord[][]; infiniteMana: boolean; smartToolFor: (c: Coord) => ToolId }): ProblemGroups;
  export function ringTileKeys(focus: Coord, radius: number): Set<string>;   // "x,y" keys, Euclidean disc, clipped to 0..MAP_SIZE-1
  export function outlineKeys(i: { problem?: ProblemKind; focus: Coord; tiles: ReadonlyArray<ReadonlyArray<Tile>>; civId: number }): Set<string>; // problem ? problemTileKeys(...) : ringTileKeys(focus, OUTLINE_RING_RADIUS)
  export function weakestServiceGap(g: ProblemGroups, kind: 'police'|'fire'|'education'|'health'|'all'): ProblemEntry | undefined;
  ```
  Why ruins are filtered to `zone === 'none'`: the rebuild loop in `civAi.ts` (~1812) starts each tile with `if (t.zone === 'none') continue;` (line 1843), so rubble on unzoned land never clears or rebuilds on its own; rubble on zoned land does.

- [ ] **Step 1: Write the failing tests** in `problemsModel.test.ts`. Use a local `grid(n)` helper in the style of `smartFixTarget.test.ts` (plain tile objects `{x, y, terrain:'grass', elevation:1, structure:'none', zone:'none', onFire:0, trafficLoad:0, ownerCivId:1} as unknown as Tile`) and a `rec(id, priority, extra?)` helper building a `BuildRecommendation`:
  - `maps priority to severity and drops the filler`: recs `critical`, `high`, `opportunity` plus id `thriving` give `urgent.length === 1`, `soon.length === 1`, `grow.length === 1`, `badgeCount === 2`.
  - `is empty when only the filler is present`: `isEmpty === true`, `badgeCount === 0`.
  - `copies title, cause, label and focus; keeps selectAtFocus and problem`: entry `title === rec.headline`, `cause === rec.detail`, `fixLabel === rec.buttonLabel`, `focus` deep-equals, `problem === 'plague'`.
  - `formats cost`: `formatToolCost({faithCost:0,woodCost:12,stoneCost:14,goldCost:8}, false) === '12 wood, 14 stone, 8 gold'`; `{faithCost:2,woodCost:0,stoneCost:0,goldCost:0}` gives `'2 faith'`; any def with `infiniteMana = true` gives `''`.
  - `finds ruin lots`: collapsed ruins (`structure:'ruins', ruinKind:'collapsed'`) at (1,1),(2,1),(1,2) and (5,5), `zone:'none'`, owner 1: `findRuinLots(g, 1, {x:0,y:0})` returns two lots, the 3-tile lot first, each tile list nearest first. Each of these is excluded: a ruin with `zone:'residential'`, a ruin owned by civ 2, a ruin with no `ruinKind`.
  - `ruin cache reuses within a window`: `get(...,tick 0)` and `get(...,tick 9)` return the same array object; `tick 10` returns a new one; a different `civId` inside the window returns a fresh scan.
  - `ruin rows use the injected tool`: with `ruinLots: [[{x:3,y:3},{x:4,y:3}]]` and `smartToolFor = () => 'civ_fire'`, the rebuild entry has `severity 'rebuild'`, `focus` and `smartFixAt` both `{x:3,y:3}`, `toolId 'civ_fire'`, `title` containing `(3, 3)`, `fixLabel 'Clear ruins'`, and `isEmpty === false`.
  - `ruin rows do not count toward the badge`: `badgeCount === 0` with only a ruin lot.
  - `ring tiles`: `ringTileKeys({x:5,y:5},1)` contains `'5,5'`, `'4,5'`, `'6,5'`, `'5,4'`, `'5,6'` and not `'7,5'`; `ringTileKeys({x:0,y:0},2)` has no key with a negative coordinate.
  - `outline falls back to a ring`: `outlineKeys({focus:{x:5,y:5}, tiles:g, civId:1})` equals `ringTileKeys({x:5,y:5}, 6)`.
  - `weakest service gap`: entries with ids `service-fire` and `health` in `soon`; `weakestServiceGap(g,'fire')?.id === 'service-fire'`, `'health'` finds id `health`, `'all'` returns the first urgent-then-soon entry whose id is `health` or starts `service-`, `'police'` returns `undefined`.
  - `rebuild tool matches Smart Fix`: for a collapsed-ruin tile with `onFire: 0` (excavated true and false), `recommendSmartToolForTile(tile, 1).tool === 'smite_clear'` (both branches of `smartTools.ts` ~737 return it; a burning tile returns `civ_fire`, which is why `smartToolFor` is injected rather than assumed).
- [ ] **Step 2: Run** `npx vitest run src/__tests__/problemsModel.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the signatures above. `buildProblemGroups` iterates recommendations once, skips `id === 'thriving'`, sets `costText = formatToolCost(TOOL_DEFS[rec.toolId], infiniteMana)`. Rebuild entries: `title` `Burned lot near (x, y)`, `cause` `Rubble on land that is not zoned never clears on its own. Clear it, then build again.`, `fixLabel` `Clear ruins`, `costText` from `TOOL_DEFS[smartToolFor(nearest)]`. `findRuinLots` filters with `isCollapsedRuin(t) && t.zone === 'none' && t.ownerCivId === civId` and uses an iterative 4-neighbour flood fill (no recursion; the map is 256x256).
- [ ] **Step 4: Run** the same command. Expected: PASS. Then `npx tsc --noEmit`. Expected: no errors.
- [ ] **Step 5: Commit** (lead): `Problems list model: group every recommendation by urgency`.

### Task 2: Problems HTML builders

**Files:** Create `src/ui/problemsView.ts`, `src/ui/icons.ts`; Test `src/__tests__/problemsView.test.ts`.

**Interfaces:**
- Consumes: `ProblemGroups`, `ProblemEntry` (Task 1).
- Produces:
  ```ts
  export const ICONS: Record<'pin' | 'wrench' | 'chevron' | 'check', string>;   // icons.ts: 16px stroke SVG strings, aria-hidden="true"
  export function esc(s: string): string;
  export function renderProblemsHtml(g: ProblemGroups, openWhyIds: ReadonlySet<string>): string;
  export function renderPinsHtml(entries: readonly ProblemEntry[], mapSize: number): string;
  export function renderProblemsBadge(g: ProblemGroups): { text: string; tone: 'bad' | 'ok' };
  ```
  HTML contract (the handlers in `main.ts` ~3394 and `hud.ts` ~542 keep working): the list root stays `ul#growth-build-list`; each row is `<li class="growth-rec-item problem-row" data-severity="...">`; group headings are `<li class="problem-group-head" role="presentation">`. **Fix** is `button.advisor-act-btn` with `data-suggest-tool` (unless `selectAtFocus`), `data-advisor-focus-x/-y`, `data-advisor-problem`, `data-advisor-select`, built exactly as `hud.ts` ~1827-1845 builds them today (including its `title` text). **Show** is `button.problem-show-btn` with `data-advisor-mode="show"`, `data-advisor-focus-x/-y` and `data-advisor-problem` only, never `data-suggest-tool`, present only when `focus` exists. Rebuild rows' Fix is `button[data-smart-tool="{toolId}"][data-tile-x][data-tile-y]` (read by Task 5). "Why" is `<details class="problem-why" data-why-id="{id}"[ open]><summary>Why</summary>{cause}</details>`. Pins are `button.problem-pin[data-severity]` carrying the Show attributes.

- [ ] **Step 1: Write the failing tests** in `problemsView.test.ts`:
  - `headings only for non-empty groups`: only `grow` filled gives `Ways to grow` and none of `Fix now`, `Soon`, `Rebuild`.
  - `fix button carries the advisor attributes`: an entry `{toolId:'civ_hospital', focus:{x:122,y:108}, problem:'plague'}` renders a button containing `data-suggest-tool="civ_hospital"`, `data-advisor-focus-x="122"`, `data-advisor-focus-y="108"`, `data-advisor-problem="plague"`.
  - `show button only with a focus and never arms a tool`: the same entry contains one `problem-show-btn` with `data-advisor-mode="show"` whose tag has no `data-suggest-tool`; an entry with no `focus` has no `problem-show-btn`, no `data-advisor-focus`, and no `NaN` anywhere.
  - `select-at-focus rows arm no tool`: entry with `selectAtFocus: true` contains `data-advisor-select="1"` and not `data-suggest-tool`.
  - `rebuild row uses the smart-fix attributes`: contains `data-smart-tool="smite_clear"`, `data-tile-x="3"`, `data-tile-y="3"` and also a Show button.
  - `open why ids stay open`: `renderProblemsHtml(g, new Set(['food']))` contains `data-why-id="food" open`; with an empty set it does not.
  - `escapes text`: a headline `<img src=x onerror=1> & co` renders `&lt;img` and `&amp;`, never `<img`.
  - `no row prints an emoji icon`: no character in `\p{Extended_Pictographic}` appears in the output.
  - `empty state`: `renderProblemsHtml` of an empty `ProblemGroups` returns `''` (the panel shows its own empty message); `renderProblemsBadge` returns `{text:'0', tone:'ok'}`, and with `badgeCount 3` returns `{text:'3', tone:'bad'}`.
  - `pins`: an entry at `{x:64,y:128}` with `mapSize 256` renders `left:25%` and `top:50%`, `data-advisor-mode="show"`, `data-advisor-focus-x="64"` and an `aria-label` starting `Show:`; entries without a focus produce no pin.
- [ ] **Step 2: Run** `npx vitest run src/__tests__/problemsView.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the functions; `esc` is a copy of `hud.ts` `esc` (~188), exported here, and `hud.ts` keeps its own.
- [ ] **Step 4: Run** the test and `npx tsc --noEmit`. Expected: PASS, no errors.
- [ ] **Step 5: Commit** (lead): `Problems list: Show and Fix rows, grouped by urgency`.

### Task 3: Dock tab logic

**Files:** Create `src/ui/dockTabs.ts`; Test `src/__tests__/dockTabs.test.ts`.

**Interfaces:**
- Produces:
  ```ts
  export type DockTab = 'problems' | 'layers' | 'inspect';
  export const DOCK_TABS: readonly DockTab[];
  export const DOCK_TAB_STORAGE_KEY = 'isometropolis.dock.tab';
  export function isDockTab(v: unknown): v is DockTab;
  export function tabAfterKey(current: DockTab, key: string): DockTab;
  export function readStoredTab(storage: Pick<Storage, 'getItem'> | null): DockTab;
  export function mountDockTabs(root: ParentNode | null, storage: Pick<Storage, 'getItem' | 'setItem'> | null): { select(tab: DockTab): void; current(): DockTab } | null;
  ```
  Markup it expects (written in Task 4): `[role=tablist] > button[role=tab]#dock-tab-{tab}[aria-controls=dock-pane-{tab}]` and `#dock-pane-{tab}[role=tabpanel]`.

- [ ] **Step 1: Write the failing tests:** `tabAfterKey('problems','ArrowRight') === 'layers'`; `('inspect','ArrowRight') === 'problems'` (wraps); `('problems','ArrowLeft') === 'inspect'`; `'Home'` gives `problems`, `'End'` gives `inspect`; `'a'` returns the current tab. `readStoredTab(null) === 'problems'`; storage returning `'layers'` gives `'layers'`; returning `'bogus'` gives `'problems'`; a storage whose `getItem` throws gives `'problems'`. `isDockTab('layers') === true`, `isDockTab(3) === false`.
- [ ] **Step 2: Run** `npx vitest run src/__tests__/dockTabs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `mountDockTabs` returns `null` when `root` is null or has no tablist (so the stub-document tests are unaffected); selecting a tab sets `aria-selected` and `tabindex`, toggles `hidden` on panes, stores the tab in a try/catch, and handles `click` and `keydown` (arrow keys move focus with the tab, per the WAI-ARIA tabs pattern).
- [ ] **Step 4: Run** the test and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** (lead): `Right panel tabs: keyboard and remembered choice`.

### Task 4: Dock markup, styles and runtime slots (lead only)

**Files:** Modify `index.html` (right dock, lines ~1264-1397), `src/style.css`, `src/ui/uxTooling.ts` (~190-232), `src/main.ts` (stylesheet import, tab mount); Create `src/ui/panel.css`; Test `src/__tests__/dockLayout.test.ts`, `src/__tests__/uxTooling.test.ts` (add).

- [ ] **Step 1: Record the ids that must survive.** Run `awk 'NR>=1264 && NR<=1397' index.html | grep -o 'id="[^"]*"' | sort -u` and paste the result as `const DOCK_IDS = [...]` at the top of `dockLayout.test.ts`.
- [ ] **Step 2: Write the failing tests.** `dockLayout.test.ts` (reads `index.html` and `style.css` as strings): every `DOCK_IDS` entry appears exactly once; `#dock-pane-problems` contains `growth-build-list`, `city-growth-advisor`, `problems-empty`, `census-details`, `standings-details`, `regional-details`, `doctrine-toolbar`; `#dock-pane-layers` contains `overlay-toolbar`, `service-kind-picker`, `utility-layer-picker`, `problem-badges-switch`, `layers-extras`, `traffic-lens-slot`; `#dock-pane-inspect` contains `tile-inspector`; the health strip (before the tablist) contains `minimap-canvas`, `minimap-pins`, `btn-focus-capital`, `prog-city-appeal`, `rci-demand-bar`, `era-progress-bar`; `style.css` has no `252px` and contains `var(--dock-w)` at least twice; `panel.css` defines `--dock-w: 340px`. Position checks compare `indexOf` results between a pane's opening tag and the next pane's. In `uxTooling.test.ts`, with the stub style already used there and a `getElementById` that returns a host for `layers-extras` and one for `traffic-lens-slot`: the "Transit lines" and "Replay tour" controls land in the first host, the Traffic card (`#ux-traffic-diag`) in the second; with no hosts they land where they do today.
- [ ] **Step 3: Run** `npx vitest run src/__tests__/dockLayout.test.ts src/__tests__/uxTooling.test.ts`. Expected: FAIL.
- [ ] **Step 4: Restructure the dock.** Health strip: minimap canvas with a `#minimap-pins` overlay div, `#btn-focus-capital` as an icon button, and the appeal label/badge/progress (`#growth-appeal-label`, `#growth-rate-badge`, `#prog-city-appeal`, moved out of `#city-growth-advisor`), `#rci-demand-bar`, the era row. Then `div.dock-tabs[role=tablist]` with `#dock-tab-problems` (containing `#problems-badge`), `#dock-tab-layers`, `#dock-tab-inspect`, then three panes. Problems pane: `#city-growth-advisor` now holding only `ul#growth-build-list` and `#problems-empty` (hidden; copy: "Nothing urgent. Your city has no open problems."), then `details#city-details.hud-disclosure` ("City details") holding `#growth-balance-strip`, the doctrine toolbar, the Auto switch, the vitals row, the rush/season/night pills and the three existing accordions. Layers pane: `#overlay-toolbar`, the two pickers, the legend (unchanged until Task 8), empty `#layers-extras` and `#traffic-lens-slot` containers, and the Problem Badges switch last. Inspect pane: `#tile-inspector`. Move whole elements; rename nothing.
- [ ] **Step 5: Styles.** In `panel.css` define the tokens used by new pieces (`--dock-w`, spacing, radius, type scale, urgent/soon/ok/info colours, gold `#c89b3c`/`#f0cf7a`) and the styles for strip, tabs, rows, pills and pins. Import it the way `src/ui/reviewFixes.css` is imported (`grep -rn reviewFixes.css src index.html`). In `style.css` change `.workspace` columns and `.underground-bar { right }` to `var(--dock-w)`. Shrink the minimap by CSS only (`width`/`height`; leave the canvas `width="196"` attribute): click-to-jump uses `getBoundingClientRect` (`main.ts` ~4586), so it scales.
- [ ] **Step 6: UxTooling slots.** In `uxTooling.ts` look up `#layers-extras` (for `extras`) and `#traffic-lens-slot` (for the `#ux-traffic-diag` card) by id first, `appendChild` into them, and fall back to the current `.closest('.panel-card')` / `insertAdjacentElement('afterend')` anchors when missing.
- [ ] **Step 7: Mount tabs.** In `main.ts` near the dock-section memory (~3376): `const dockTabs = mountDockTabs(document.querySelector('.right-dock'), safeLocalStorage())` (module level; may be `null`; Task 11 uses it).
- [ ] **Step 8: Run** `npx vitest run src/__tests__/dockLayout.test.ts src/__tests__/uxTooling.test.ts`, then `grep -l "index.html" src/__tests__/*.ts | xargs npx vitest run` and `npx tsc --noEmit`. Expected: PASS. Edit a pinned-markup test only where the markup legitimately moved, and say so in the commit.
- [ ] **Step 9: Commit** (lead): `Right panel: health strip and Problems, Layers, Inspect tabs`.

### Task 5: Click plumbing

Today the advisor handler (`main.ts` ~3394) listens on `#city-growth-advisor` only and the Smart Fix handler (`hud.ts` ~542-561) on `#tile-inspector` only, so minimap pins, Rebuild rows and the Inspect action strip would do nothing. This task makes both reachable.

**Files:** Create `src/ui/smartToolClick.ts`; Modify `src/ui/hud.ts` (~542-561), `src/main.ts` (~3394-3419); Test `src/__tests__/smartToolClick.test.ts`.

**Interfaces:**
- Consumes: `outlineKeys`, `ProblemKind` (Task 1).
- Produces:
  ```ts
  export interface SmartToolClick { tool: ToolId; roadStyle?: RoadStyle; tile?: Coord }
  export function parseSmartToolClick(target: EventTarget | null): SmartToolClick | null;
  ```

- [ ] **Step 1: Write the failing tests** in `smartToolClick.test.ts` with fake targets `{ closest: () => btn }` and `btn = { dataset: {...} }`: no button gives `null`; `{smartTool:'smite_clear', tileX:'3', tileY:'4'}` gives `{tool:'smite_clear', tile:{x:3,y:4}}`; no tile attributes gives a result without `tile` (this is Demolish: it only arms the tool); `smartRoadStyle:'avenue'` is passed through as `roadStyle`; `tileX:'abc'` gives no `tile`; a target with no `closest` function but `dataset.smartTool` set (the stub-document fallback `hud.ts` ~553 handles today) still parses.
- [ ] **Step 2: Run** `npx vitest run src/__tests__/smartToolClick.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `parseSmartToolClick`** with the same logic as `hud.ts` lines 550-560. In `hud.ts` add `private onSmartToolClick = (e: Event): void => {...}` that calls it, then `this.activateSmartToolChoice(tool, roadStyle)` and, when `tile` is present, `this.onSmartFix?.(tile.x, tile.y)`. Register it with `?.addEventListener?.('click', ...)` on `this.inspectorEl` and `this.growthBuildList`; the `data-lot-design` branch stays on the inspector's own listener.
- [ ] **Step 4: Rewrite the `main.ts` advisor handler** as a named `onAdvisorClick(e: Event)` registered on `#city-growth-advisor` and, null-guarded, on `#minimap-pins`. Behaviour, by button:

  | Button | Arms tool | Fly | Outline (`smartFixMark`) |
  |---|---|---|---|
  | Fix with `data-suggest-tool` and a focus | `selectTool(tool)` | to focus | `outlineKeys({problem, focus, tiles: state.tiles, civId})`, tied to `tool` |
  | Fix with a tool, no focus | `selectTool(tool)` | no | none |
  | Fix with `data-advisor-select` | no | to focus, then select the tile and `refreshInspector()` | none |
  | Show (`data-advisor-mode="show"`) | no | to focus | same outline, tied to the current `activeTool` |

  Keep `flyTo(fx, fy, Math.max(cam.zoom, 1.1), 700)`, `SMART_FIX_MARK_MS`, and the order (`selectTool` before the mark is set, because `selectTool` clears a mark of another tool).
- [ ] **Step 5: Run** `npx vitest run src/__tests__/smartToolClick.test.ts`, then `grep -l "new HudView" src/__tests__/*.ts | xargs npx vitest run` and `npx tsc --noEmit`. Expected: PASS. The `main.ts` table is a module-level script with no unit seam; it is checked in the Task 7 gate by clicking Show, Fix and a pin in the real game.
- [ ] **Step 6: Commit** (lead): `Show and Fix work from every row, pin and building action`.

### Task 6: Wire the Problems list into the game

**Files:** Create `src/ui/problemsPanel.ts`; Modify `src/ui/hud.ts` (field near ~353, block at ~1822-1852); Test `src/__tests__/problemsPanel.test.ts`.

**Interfaces:**
- Consumes: Tasks 1, 2 and 4.
- Produces: `class ProblemsPanel { constructor(els: { list: HTMLElement | null; badge: HTMLElement | null; empty: HTMLElement | null; pins: HTMLElement | null }); render(g: ProblemGroups, mapSize: number): void }`. It writes only when the HTML string changed, records open "Why" ids from `toggle` events (listener on the list, capture phase, because `toggle` does not bubble), passes `[...urgent, ...soon, ...rebuild]` to `renderPinsHtml`, and does nothing for null elements or elements without `addEventListener`.

- [ ] **Step 1: Write the failing test** `problemsPanel.test.ts` with plain-object fake elements that count writes to `innerHTML`: rendering the same groups twice writes once; changing a group writes again; the badge `textContent` equals `renderProblemsBadge(...).text`; `empty.hidden === false` when `isEmpty`, `true` otherwise; constructing with all-null elements and calling `render` does not throw; after the fake list's captured `toggle` listener is called with a target `details[data-why-id="food"][open]`, the next render output contains `data-why-id="food" open`, and after one with `open` false it does not.
- [ ] **Step 2: Run** `npx vitest run src/__tests__/problemsPanel.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `ProblemsPanel`**, then in `hud.ts` add `private problemsPanel = new ProblemsPanel({ list: this.growthBuildList, badge: document.getElementById('problems-badge'), empty: document.getElementById('problems-empty'), pins: document.getElementById('minimap-pins') })` and `private ruinCache = createRuinLotCache()`, and replace the `nextGrowthListHtml` block with `const groups = buildProblemGroups({ recommendations: attract.recommendations, ruinLots: this.ruinCache.get(state.tiles, chosen.id, chosen.capital ?? { x: 0, y: 0 }, state.totalTicks), infiniteMana: state.infiniteMana, smartToolFor: (c) => recommendSmartToolForTile(state.tiles[c.y][c.x], this.currentSearchEra).tool }); this.problemsPanel.render(groups, MAP_SIZE);`. Drop the `.slice(0, 3)`; delete `lastGrowthListHtml` if nothing else reads it (`noUnusedLocals` is an error).
- [ ] **Step 4: Run** `npx vitest run src/__tests__/problemsPanel.test.ts`, then `grep -l "new HudView" src/__tests__/*.ts | xargs npx vitest run` (the six stub tests) and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** (lead): `Problems tab lists every problem with Show and Fix buttons`.

### Task 7: Screenshot harness and Slice 1 gate (lead only)

**Files:** Create `tools/hudShots.mjs`.

- [ ] **Step 1: Write `tools/hudShots.mjs`** (pattern: `tools/capture.mjs`, `tools/captureLib.mjs`): usage `node tools/hudShots.mjs --url http://localhost:5190 --out captures/hud/<label> [--tab problems|layers|inspect] [--overlay services]`; 1440x900, `deviceScaleFactor 1`, loads `window.__isoDebug.loadShowcase()`, clicks the named tab and overlay button, waits for a settled frame, writes `dock_<tab>.png` and a full-window `full_<tab>.png`.
- [ ] **Step 2: Gate.** Start `npx vite --port 5190 --strictPort` in the background, run the script for all three tabs, view the PNGs and compare with the mockup (tab bar, health strip, row layout, no clipped text). In the browser, click one Show, one Fix, one minimap pin and one Rebuild Fix and confirm: Show flies and outlines without changing the armed tool; Fix arms the tool; the pin flies; Rebuild Fix arms Clear. Then run `npm run check`. Expected: build and suite pass. Stop the server by pid.
- [ ] **Step 3: Commit** (lead): `Screenshot script for the right panel`. Push the branch and open the draft PR. A read-only reviewer checks the slice against the spec's anti-goals (nothing unreachable, no second data source).

---

## Slice 2: Layers tab and on-map legend

### Task 8: Overlay groups, copy and legend on the map

**Files:** Create `src/ui/overlayGroups.ts`; Modify `index.html` (overlay block, `main.viewport-wrap` ~1066), `src/ui/hud.ts` (`syncOverlaySelection`), `src/ui/panel.css`; Test `src/__tests__/overlayGroups.test.ts`.

**Interfaces:**
- Produces:
  ```ts
  export interface OverlayGroup { id: 'safety' | 'economy' | 'land' | 'culture'; title: string; modes: readonly Exclude<OverlayMode, 'none'>[] }
  export const OVERLAY_GROUPS: readonly OverlayGroup[];
  export const OVERLAY_COPY: Record<Exclude<OverlayMode, 'none'>, { label: string; says: string }>;
  export function showsTrafficTools(mode: OverlayMode): boolean;   // mode === 'traffic'
  ```
  Groups: Safety and services = services, threats, utilities, network_gaps; Economy = traffic, land_value, zoning, trade; Land = fertility, resources, noise; People and culture = realms, faith, civic, tourism.

- [ ] **Step 1: Write the failing tests:** every mode in `OVERLAY_GROUPS` appears exactly once; the union of group modes plus `'none'` equals the set of `data-overlay="..."` values in `index.html`; every mode has non-empty `label` and `says` (the `Record` type also makes `tsc` fail when an `OverlayMode` is added without copy); `showsTrafficTools('traffic') === true`, `('services') === false`; after regrouping, `index.html` still contains each `data-overlay` button exactly once, all inside `#overlay-toolbar` (the delegated handler at `main.ts` ~3330 depends on it).
- [ ] **Step 2: Run** `npx vitest run src/__tests__/overlayGroups.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the module. Regroup the buttons inside `#overlay-toolbar` as four `div.overlay-group[role=group][aria-label]` blocks with a "Normal view" button first (same attributes). Move `#overlay-legend` into `main.viewport-wrap` as a card (bottom-left, above the ticker) with new `#overlay-legend-title` and `#overlay-legend-note`. Add `#layer-says` to the Layers pane. Extend `syncOverlaySelection(mode)` (null-guarded) to set the legend title/note and `#layer-says` from `OVERLAY_COPY`, and set `#traffic-lens-slot.hidden = !showsTrafficTools(mode)`; keep `legend-low`, `legend-high`, `legend-grad` as they are.
- [ ] **Step 4: Run** the test, `grep -l "overlay-toolbar" src/__tests__/*.ts | xargs npx vitest run`, and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** (lead): `Map layers grouped by question, with the legend on the map`.

### Task 9: "Fix the weakest area" on the Services layer

**Files:** Modify `src/ui/problemsView.ts`, `index.html` (Layers pane), `src/ui/hud.ts`; Test additions in `src/__tests__/problemsView.test.ts`.

**Interfaces:**
- Consumes: `weakestServiceGap` (Task 1).
- Produces: `export function renderLayerFixHtml(entry: ProblemEntry | undefined): string;`

- [ ] **Step 1: Write the failing test:** `renderLayerFixHtml(undefined) === ''`; for an entry it returns a `button#layers-fix-btn` carrying the same Fix attributes as Task 2 and the text `Fix the weakest area`.
- [ ] **Step 2: Run** `npx vitest run src/__tests__/problemsView.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** it; add an empty `#layers-fix-slot` to the Layers pane; in `hud.ts`, after `buildProblemGroups`, when the active overlay is `services`, write `renderLayerFixHtml(weakestServiceGap(groups, <active service kind>))` into the slot (diffed; empty otherwise). The Fix attributes route through the Task 5 handler, so `main.ts` needs no change.
- [ ] **Step 4: Run** the test and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** (lead): `Services layer: one button to fix the worst gap`.

### Task 10 (stretch): Dim everything else

- [ ] **Go/no-go first.** Read how overlays tint the ground in `src/render3d/overlays3d.ts`. Proceed only if a uniform darkening of non-overlay ground and buildings can be done with an existing uniform or material colour and no new post pass (`faceShadeAndPostfx.test.ts` pins 5/4 passes). If not, write "dropped: needs a new pass" in the Status log (Task 13) and skip.
- [ ] If proceeding: add `dimWorld: boolean` to `DataOverlayFlags` with a test in `uxTooling.test.ts` that it round-trips through `setOverlays`, a `#layers-dim-switch` checkbox (`switch` markup) in the Layers pane, and a before/after capture with `/art-review`. Commit: `Layers: optionally dim the rest of the map`.

---

## Slice 3: Inspect tab

### Task 11: Auto-open Inspect and the action strip

**Files:** Create `src/ui/inspectActions.ts`; Modify `index.html` (Inspect pane), `src/ui/hud.ts`, `src/main.ts`; Test `src/__tests__/inspectActions.test.ts`.

**Interfaces:**
- Consumes: `onSmartToolClick` handler (Task 5), `dockTabs` (Task 4).
- Produces:
  ```ts
  export type InspectActionKind = 'fix' | 'upgrade' | 'demolish';
  export interface InspectAction { kind: InspectActionKind; label: string; attrs: Record<string, string> }
  export function inspectActionsFor(i: { tile: { x: number; y: number }; smartTool: ToolId; smartLabel: string; upgradeAction?: string }): InspectAction[];
  export function renderInspectActionsHtml(a: readonly InspectAction[]): string;
  ```
  `fix` attrs: `data-smart-tool`, `data-tile-x`, `data-tile-y`. `upgrade` is present only when `upgradeAction` (an inspector `data-inspector-action` value such as `upgrade-service`) is given, with attr `data-forward-action`. `demolish` attrs: `data-smart-tool="smite_clear"` and no tile attributes (it only arms the Clear tool; it never demolishes instantly). There is no `rebuild` action.

- [ ] **Step 1: Write the failing tests:** always offers Fix and Demolish; Upgrade only with an `upgradeAction` and carries `data-forward-action`; demolish has no `data-tile-x`; `inspectActionsFor(...).some(a => (a.kind as string) === 'rebuild') === false`; the HTML escapes labels and is a `role="group"` with `aria-label="Actions for this tile"`.
- [ ] **Step 2: Run** `npx vitest run src/__tests__/inspectActions.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the module. Add `#inspect-actions` above `#tile-inspector`; render into it from `updateInspector` next to the Smart Fix pill (`hud.ts` ~2996), passing `smartRec.tool`, `smartRec.label` (strip its leading emoji) and the first `data-inspector-action="upgrade-*"` in the inspector HTML. Register `this.onSmartToolClick` (Task 5) on `#inspect-actions`; add a second listener there that forwards `button[data-forward-action]` to `document.querySelector('#tile-inspector [data-inspector-action="…"]')?.click()`. In `main.ts`, where a click selects a tile (`openBuildingInspect` / `refreshInspector`), call `dockTabs?.select('inspect')`, not on hover.
- [ ] **Step 4: Run** the test, `grep -l "new HudView" src/__tests__/*.ts | xargs npx vitest run`, and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Gate and commit** (lead): capture the Inspect tab with `tools/hudShots.mjs`, click Fix, Upgrade and Demolish on a real building, run `npm run check`; commit `Inspect tab opens on click with Fix, Upgrade and Demolish on top`.

---

## Slice 4: One-row top bar

### Task 12: Menus and one row (lead only)

**Files:** Modify `index.html` (top bar lines ~36-190), `src/style.css`, `src/ui/panel.css`; Test `src/__tests__/topBarLayout.test.ts`.

- [ ] **Step 1: Record the ids that must survive.** Run `awk 'NR>=36 && NR<=190' index.html | grep -o 'id="[^"]*"' | sort -u` and paste as `TOPBAR_IDS` in the test.
- [ ] **Step 2: Write the failing test** (string-reading): every `TOPBAR_IDS` entry appears exactly once; each `popovertarget="X"` has a matching `id="X"` element with the `popover` attribute, and there are exactly three menus (`menu-city`, `menu-world`, `menu-view`); `civ-selector` and `hud-patron-chip` are inside `menu-city`; the `switch` inputs for Infinite Mana, Day Cycle and Audio are inside `menu-view`; `hud-era-badge` is outside every menu; `hud-rush-phase`, `hud-season-mod`, `hud-night-mod` are inside `#city-details`; `.top-bar` has no `flex-wrap: wrap` in `style.css` or `panel.css`.
- [ ] **Step 3: Run** `npx vitest run src/__tests__/topBarLayout.test.ts`. Expected: FAIL.
- [ ] **Step 4: Restructure.** One 48 px row: city name button and date, speed segmented control (same ids), resource chips with rates (same ids), undo/redo, then City, World, View buttons using `popovertarget`; buttons keep their ids and `commandfor`/`command` dialog bindings and move into the popovers. Placement per the spec Amendment decision 6.
- [ ] **Step 5: Run** the new test, then `grep -l "index.html" src/__tests__/*.ts | xargs npx vitest run` and `npx tsc --noEmit`. Update a pinned-markup test only where markup legitimately moved, and say so in the commit. Expected: PASS.
- [ ] **Step 6: Gate and commit:** capture with `tools/hudShots.mjs`, open each menu once and confirm every previous button is reachable; run `npm run check`; commit `Top bar in one row with City, World and View menus`. A read-only reviewer checks that no control became unreachable.

---

## Wrap-up

### Task 13: Documentation and PR (lead only)

- [ ] **Step 1:** Use the `write-handover` skill: a feature note `docs/features/hud-fix-first-panel.md` (what the tabs do, where each row's data comes from, the Show/Fix rule, the decisions in the spec Amendment, how to capture), and one Status-log line in `docs/HANDOFF.md` naming each slice and anything dropped (for example Task 10).
- [ ] **Step 2:** `npm run check`. Expected: pass. Leave the PR a draft and say what was verified (tests, screenshots, clicking each button) and what was not (real-GPU look, frame time).

---

## Execution order and agents

- Tasks 1, 2, 3 are independent pure modules with separate files: run them as three parallel agents (each owns its source file and its test only). The lead does Task 4 meanwhile. Tasks 5 and 6 need Tasks 1 to 4 and share `hud.ts`, so run them one after the other; Task 7 closes the slice.
- Slice 2: an agent writes Task 8's module and test while the lead edits `index.html`; Task 9 needs Tasks 1, 2 and 6. Slice 3: an agent writes `inspectActions.ts` and its test; the lead wires it.
- `index.html`, `style.css`, `uxTooling.ts`, and every test that reads markup belong to the lead. At most 5 agents at once. When an agent fails the same step twice, the lead asks a fresh read-only Opus agent (Fable only for the hardest question) before a third attempt.
- After each slice a fresh read-only reviewer checks the spec's anti-goals against the diff.
- The 3D polish plan (anti-aliasing check, road wear, ground cover, floodlit landmarks, water tone) is written after Task 7 and runs on `src/render3d/` files, which this plan never touches.
