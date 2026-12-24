> Area spec for the plan in `../2026-12-23-sim-depth-and-player-tools.md`. It was written from a read-only check of
> `main` at 684caa3 on 2026-12-23. Line numbers move; search for the named function if one looks wrong.
> The throwaway probe scripts it mentions were not kept.

# Audit 4: coaster designer, blueprints and Master Plan, aerial transit

Base: origin/main 684caa3. No tracked file was changed. "Verified" means a probe, test or headless Chrome run reproduced it. "Read" means code reading only.

## Verdicts

| Area | Request item | Verdict |
|---|---|---|
| Coaster | Front-seat ride cam, live mph and G | Missing |
| Coaster | Free pitch drag | Missing (left/right only) |
| Coaster | Saved coaster library | Missing (one remembered design per city) |
| Coaster | Cost badges before placing | Missing (cost appears only after arming) |
| Blueprints | Preview thumbnails, search | Missing |
| Blueprints | Export a single blueprint | Partly (code exists, no button) |
| Blueprints | Rotating, flipping 3D ghost | Built for Stamp, not used by Stage |
| Master Plan | Staged-items drawer | Missing |
| Master Plan | Save plan as blueprint | Missing |
| Aerial | Manager controls (cabins, fares, upgrades, delete) | **Built** |
| Aerial | Distinct mode physics | Mostly built |
| Aerial | Destination-anchored tourism | Built |
| Aerial | Storm wind-holds | Built, with gaps in the storm check |

Claims in the request that are wrong:
- The designer does not have "exact 3D Bishop frames" ready for a camera. The sample field is `tangent`, not `fwd`. The frames flip, snap and turn the train upside down, and the speed profile is not physical. The track must be fixed before a ride cam.
- The designer preview is a 2D canvas with its own projection, not a 3D scene.
- The aerial item is largely done already. What is left is fixing and finishing.

---

## 1. Coaster designer

### What exists
- `src/ui/coasterDesignerModal.ts` (688 lines): dialog with 4 track types, 6 layouts, colours, height, lighting, scenery, live preview that drags to orbit, ratings panel, Place and Update.
- Player opens it from the theme park flyout button (`main.ts` L2717), the Mini-Park Studio button (L2722), or the inspector on an existing coaster (L4069, `hud.ts` L3534). Place arms a 4×4 stamp (L283-341, R rotates), click builds (L4576-4601).
- Track maths: `render3d/buildings/ridePaths.ts`, `computeBishopFrames` L492-594 and `compileCustomCoasterSpec` L1172-1346. The same spec drives the preview, the static rails (`parksAndAttractions.ts` L1185) and the moving train (`dynamic/themeParkRides.ts` L1064-1100), so frame faults show on the city map too.
- Ride ratings are display only. The economy reads just the track type (`themeParkSynergy.ts` L252-255), so fixing speeds changes no balance.

### Problems
1. **The frame-closing correction has a sign error** (`ridePaths.ts` L562-579). On the woodie the up direction at the end differs from the start by 80°; the "correction" makes it 160°; flipping the sign gives 3°. Verified.
2. **Flips and snaps.** Up direction jumps up to 166° between neighbouring points (woodie, taller settings), 93° on the cyclone; direction of travel jumps up to 109° on the top-hat. The loop branch (L510-527) switches reference vector abruptly near vertical. The woodie has 12-21 upside-down points outside any loop, including the brake run. Verified.
3. **Speed is wrong** (L1202-1225). Speed comes from drop below the highest point even before the lift: cyclone leaves the station at 18 mph, takes the turn before the lift at 76-78 mph, then crawls the lift at 16 mph. The top-hat is faster approaching its launch (94 mph) than in it (74). Telemetry adds +14 mph for launch coasters (L1357), showing 108 when no point exceeds 94. Verified.
4. **The designer skips the age requirement.** The toolbar refuses a coaster in Age I ("Reach Age II"); the designer builds it (`engine.ts` `validateCustomCoasterPlacement` L3672-3724 has no era check). Verified. Building on a rival's *empty* land also works, but the normal toolbar allows that too, so it is not specific to the designer.
5. Picking a track type always overwrites the typed name (`coasterDesignerModal.ts` L154-161). Read.
6. Preview canvas is a fixed 440×300 bitmap, so it is soft on high-density screens (measured: 417×284 CSS at 2× density). Verified.
7. No `touch-action` on the canvas (computed `auto`), so a finger drag can scroll the dialog. No keyboard orbit. Auto-orbit ignores reduced motion. Pitch is fixed (L453). Computed style verified; touch behaviour itself not tried.
8. No G-force value exists. Computed straight from the track, peaks are 17-47 G, so a readout needs a smoothed camera path and clamping. Verified.

Performance: preview redraw costs 1.3-1.8 ms per frame and a spec compile under 1 ms in headless Chrome on a loaded machine. No performance work needed.

### Ranked improvements
1. Fix frames (seen on every custom coaster on the map). Medium effort, visual risk only.
2. Fix speed profile. Medium, low risk.
3. Age rule and cost badge. Small, low risk.
4. Controls: pitch, touch, keyboard, sharpness, keep name. Small.
5. Saved coaster library. Medium, low risk (browser storage only).
6. Front-seat ride cam. Medium, depends on 1 and 2.

### Tasks (in this order; they share files)

**CST1. Coaster track no longer flips or twists**
- Modify `src/render3d/buildings/ridePaths.ts`. Create `src/__tests__/coasterTrackFrames.test.ts`.
- Interfaces: `computeBishopFrames(pts, banks, closedPath, isLoopPt, loopAxles)` unchanged.
- Tests, every preset including mini-park, height 0.75 / 1 / 1.35: `the track frame meets itself at the station` (<10°); `no point twists more than 35° from its neighbour`; `riders are never upside down outside a loop` (non-loop up.y > -0.35); `the track never kinks more than 50° between points`.
- Size M. Risk: rails and trains look different (intended). No save change. No PR overlap.
- Model: **Opus**. 3D frame transport through loops, vertical spikes and a closed circuit, with three consumers; a sign error already slipped through. Thresholds may need tuning once the control points are examined.

**CST2. Train speed follows the hills, and the ratings panel matches it**
- Modify `ridePaths.ts` (speed section of `compileCustomCoasterSpec`, `computeCoasterTelemetry`). Create `src/__tests__/coasterSpeed.test.ts`.
- Interfaces: add `export const COASTER_MPH_PER_UNIT = 21.5;` and `export function coasterMph(speed: number): number;`. `CoasterSample` unchanged.
- Tests: `the train crawls from the station to the top of the lift`; `a launch coaster is fastest at the end of its launch or after it`; `top speed shown equals the fastest point on the track`; `speed never jumps more than 0.6 between points outside a launch`.
- Size M. Risk: train timing changes. Keep `themeParkAnimations` and `parksZooThemePark` green. Model: Sonnet.

**CST3. The designer follows the normal build rules and shows the price**
- Modify `src/sim/engine.ts`, `src/ui/coasterDesignerModal.ts`, `index.html`, `src/style.css`. Create `src/__tests__/coasterPlacementRules.test.ts`.
- Interfaces: `validateCustomCoasterPlacement` signature unchanged; add `public customCoasterQuote(): { woodCost: number; stoneCost: number; goldCost: number; lockedReason: string | null; affordable: boolean }`.
- Tests: `an Age I city cannot place a designed coaster`; `Inf. Mana lifts the age rule`; `the quoted price equals the toolbar price`.
- Size S. Risk: #212 edits other parts of `engine.ts`; trivial merge. Model: Sonnet.

**CST4. Preview you can tilt, touch and steer by keyboard**
- Create `src/ui/coasterPreviewCamera.ts`, `src/__tests__/coasterPreviewCamera.test.ts`. Modify the modal, `style.css`, `index.html`.
- Interfaces: `interface OrbitView { yaw: number; pitch: number }`; `orbitByDrag(view, dxPx, dyPx): OrbitView`; `orbitByKey(view, key: string): OrbitView | null`; `nameAfterArchetypeSwitch(current: string, from, to): string`; `previewBackingSize(cssW, cssH, dpr): { width: number; height: number; scale: number }`.
- Tests: `dragging tilts the view and stops at the limits`; `arrow keys turn and tilt`; `a typed name survives a type change`; `the canvas matches the screen density`. The project has no DOM test library, so wiring is checked by playtest.
- Size S. Risk: none notable. Model: Sonnet.

**CST5. Saved Coasters shelf**
- Create `src/ui/coasterLibrary.ts`, `src/__tests__/coasterLibrary.test.ts`. Modify the modal, `main.ts`, `index.html`, `style.css`.
- Interfaces: `COASTER_LIBRARY_KEY = 'isometropolis.coasters'`, stored as `{ format: 'isometropolis-coasters', version: 1, coasters: SavedCoaster[] }`, max 30; `SavedCoaster { id: string; name: string; savedAt: number; design: CustomCoasterDesign }`; `class CoasterLibrary { constructor(storage: StorageLike | null, key?: string); load(): number; get readOnlyReason(): string; list(): readonly SavedCoaster[]; add(design): { ok: boolean; message: string }; rename(id, name): boolean; remove(id): boolean }`. Not part of the world save.
- Tests: `a saved coaster comes back unchanged`; `blocked or full storage gives a plain message`; `hand-edited values are brought into range`; `a newer library is not overwritten`; `unreadable entries survive a save`; `the 31st save is refused`.
- Size M. Risk: low. Model: Sonnet.

**CST6. Front-seat ride cam with speed and G** (after CST1, CST2, CST4)
- Create `src/ui/coasterRideCam.ts`, `src/__tests__/coasterRideCam.test.ts`. Modify the modal, `index.html`, `style.css`.
- Interfaces: `buildRideRail(spec: CoasterTrackSpec): RideRail`; `sampleRideRail(rail, s: number): { pos; fwd; up; right; mph: number; gForce: number }`; `advanceRide(rail, s: number, dt: number): number`; `projectFirstPerson(p, frame, width, height, fovY): { x: number; y: number; depth: number } | null`.
- Tests: `a lap of every preset takes 10 to 90 seconds`; `the view never rolls more than 6° in one frame`; `G stays between -1.5 and 6, above 1 in a valley and below 1 on a crest`; `track behind the rider is not drawn`; `speed shown matches the track speed`. With reduced motion, the ride starts paused (playtest).
- Size M. Risk: preview frame cost with a sharper canvas; measure. Model: Sonnet.

---

## 2. Blueprints and Master Plan

### What exists
- `#btn-blueprints` (`main.ts` L5663) opens `ui/blueprintPanel.ts`: capture an area, then per card Stamp, Stage in Master Plan, two mirrored pairs, Rename, Delete; Export all and Import as text. Library in browser storage `isometropolis.blueprints` (max 60).
- Stamp has a full 3D ghost: Q/E rotate, X/Y flip, M mirror, Esc (`main.ts` L588-736).
- Master Plan (`#btn-draft-plan` or ⇧P): sketch with build tools, blocked tiles tinted on the map, bottom bar with Commit / Undo / Clear / Pause, right-click removes a piece. `sim/draftPlan.ts`; plan is in the world save. Commit refuses if the whole plan is not affordable, keeps pieces that fail to build staged, and is one Ctrl+Z.
- Stage ignores the ghost and drops the block at the camera's centre (`main.ts` L416-434). The request is right about this.

### Problems
1. **Staging changes what you captured.** `stageBlueprintIntoDraft` (L406-491) drops road width and one-way direction. A captured avenue at level 3 commits as level 2; a westbound one-way street commits eastbound; the plan quotes less (stone 88 vs 128, gold 64 vs 112). 16 of 23 tiles differed from a Stamp. Verified.
2. **The Master Plan bar is broken into a tall stack.** It reuses `.photo-mode-bar`, which became `flex-direction: column` in 5f9b70f (`style.css` L3332-3348, L5411; `index.html` L1275). Measured 544×174 px at 1440×900 with four full-width buttons over the map. Verified in headless Chrome.
3. **The blueprint library can delete data.** A file from a newer version loads as empty, and the next save overwrites it (lost 2 blueprints). One unreadable entry is deleted by renaming another. `main.ts` L411 ignores the count of dropped entries. Verified.
4. **A bad road style in a saved plan crashes pricing** (`sanitizeDraftPlan` L184-243 accepts any string; `evaluateDraftPlan` then throws). Needs a hand-edited or newer save. Verified.
5. A staged block is hundreds of items: a built-up 32×32 area gave 536, so bar "Undo" removes one tile per click. "Clear" has no confirm and cannot be undone. Verified count; buttons read at `main.ts` L3318-3332.
6. Panel re-renders all of its HTML on each change, so keyboard focus is lost after rename or delete. Read.

Performance: with 536 items, re-pricing each sim tick costs about 2 ms (fine). Staging is a one-off hitch of about 260 ms. Stamp validation of that block is 14 ms.

### Ranked improvements
1. Plan bar layout, Clear confirm, load safety. Small.
2. Library never destroys data. Small.
3. Staged blueprint kept as one exact piece (fixes 1 and 5). Medium, touches the save.
4. Stage through the ghost. Small once 3 is done.
5. Thumbnails, search, export one. Medium, high visible value.
6. Drawer with reasons; Save plan as blueprint. Medium.

### Tasks

**BP1. Master Plan bar back to one row; safer Clear and loading**
- Modify `src/style.css`, `src/main.ts`, `src/sim/draftPlan.ts`. Create `src/__tests__/draftPlanLoadSafety.test.ts`.
- Interfaces: `sanitizeDraftPlan` unchanged signature; drops items with an unknown road style or bridge kind, and defaults unknown park or casino styles. Clear needs a second press.
- Tests: `a saved plan with an unknown road style loads and can be priced`; `unknown park and casino styles fall back`. Layout by playtest at desktop and phone widths.
- Size S. Model: Sonnet.

**BP2. The blueprint library keeps what it cannot read**
- Modify `src/ui/blueprintPanel.ts`, `src/main.ts`. Create `src/__tests__/blueprintLibrarySafety.test.ts`.
- Interfaces: `parseLibraryJson` also returns `unreadable: unknown[]` and `newerVersion: boolean`; add `get readOnlyReason(): string` and `get unreadableCount(): number`; `save()` returns false when read-only. Same key and version. Unreadable and over-limit entries are written back.
- Tests: `a newer library is left untouched`; `an unreadable blueprint survives renaming and deleting others`; `the dropped count is reported`.
- Size S. Model: Sonnet.

**BP3. A staged blueprint is one exact piece** (after BP1)
- Modify `src/types.ts`, `src/sim/draftPlan.ts`, `src/sim/blueprints.ts` (only if `applyStamp` needs an inner form), `src/main.ts`. Create `src/__tests__/draftStageFidelity.test.ts`.
- Interfaces: `DraftPlanItem.stamp?: { blueprint: Blueprint; origin: Coord }` (saved; `tool` set to `'inspect'` so older builds drop it). `stageBlueprintIntoDraft(plan, bp, origin): number` keeps its signature and adds one item. Evaluate uses `validateStamp` / `stampCost`; commit uses `applyStamp` inside the plan's single edit. Load validates with `parseBlueprint`. Optional field, default on load, no schema bump (follow `add-save-field`).
- Tests: `committing a staged blueprint gives the same tiles as stamping it` (width, direction, rotation); `plan price equals stamp price`; `right-click removes the whole block`; `one undo removes the whole commit`; `staged blueprint survives save and load`; `a save without stamp still loads`.
- Size M. Risks: save format; `validateStamp` runs every tick per block, so cache it by covered tiles (8 blocks would be about 110 ms per tick uncached); cap staged blocks at 16 to bound save size. #212 adds 2 entries to `TOOL_FOR_STRUCTURE`, trivial. Model: Sonnet, with careful review of the money and undo path.

**BP4. Stage with the rotating, flipping ghost** (after BP3)
- Modify `src/main.ts`, `src/ui/blueprintPanel.ts`.
- Interfaces: `onStageToDraft?: (bp: Blueprint, symmetry: BlueprintAxis | null) => void`; `BlueprintStampSession.mode: 'build' | 'stage'`; `armBlueprintStamp(bp, symmetry, mode?)`. A click in stage mode stages the already rotated or mirrored shape, so no new save field.
- Tests: add to `draftStageFidelity`: `a rotated mirrored pair stages as shown`. Wiring by playtest (keys, Esc, click).
- Size S. Model: Sonnet.

**BP5. Thumbnails, search and Export on each card** (after BP2, BP4)
- Create `src/ui/blueprintThumbnail.ts`, `src/__tests__/blueprintThumbnail.test.ts`. Modify `blueprintPanel.ts`, `style.css`.
- Interfaces: `blueprintThumbnailSvg(bp: Blueprint): string` (merged runs, cached by id, shown as an image); `filterBlueprints(list, query: string): Blueprint[]` (name and contents); per-card button uses existing `exportJson([id])`.
- Tests: `roads, zones and buildings draw differently`; `an unknown building type still draws` (for #212's two new types); `a 64×64 blueprint stays under 1,500 shapes`; `search finds by name and contents`; `one exported blueprint imports as itself`.
- Size M. Risk: redraw cost; cache. Also restore focus after re-render. Model: Sonnet.

**BP6. Staged-items drawer** (after BP3)
- Modify `src/sim/draftPlan.ts`, `src/ui/hud.ts`, `src/main.ts`, `index.html`, `style.css`. Create `src/__tests__/draftPlanItems.test.ts`.
- Interfaces: `DraftPlanEvaluation.items: { id: string; label: string; okTiles: number; blockedTiles: number; reason?: string; cost: StampCost }[]`; `removeDraftItem(plan, id: string): DraftPlanItem | null`. Collapsible; click flies to the piece, ✕ removes it.
- Tests: `each item reports whether it can be built and why not`; `removing one item keeps the rest`.
- Size M. #212 changes one line elsewhere in `hud.ts`. Model: Sonnet.

**BP7. Save Master Plan as Blueprint** (after BP3)
- Modify `src/sim/draftPlan.ts`, `src/main.ts`, `index.html`. Create `src/__tests__/draftToBlueprint.test.ts`.
- Interfaces: `draftPlanToBlueprint(world, plan, name: string): { ok: boolean; blueprint?: Blueprint; skipped: { label: string; reason: string }[]; message: string }`.
- Tests: `a sketched block saves and stamps the same`; `staged blueprints are merged in`; `a plan wider than 64 tiles is refused plainly`; `things blueprints cannot hold are listed`.
- Size S-M. Model: Sonnet.

---

## 3. Aerial transit

### What exists
- Build tools for gondola, cable car, funicular (Age II+, `index.html` L715-721); drag between two ends (`sim/aerialTransit.ts` L213).
- City Hall → Transit tab card (`ui/modals.ts` L2280-2365, handlers L856-945): cabins ±, capacity upgrade, fare, colour, rename, delete, focus, net gold, wind-hold badge, destinations.
- Distinct motion per type (`dynamic/aerialCabins3d.ts` L126-276) and distinct capacity, speed and fare numbers (L498-535). Destination tourism L598-663, paid in `tourism.ts` around L2610. Wind-holds L560-596.
- `aerialTransit` and `supplyArchaeologyAerialDepth` tests pass and already cover these (35/35 with the blueprint and plan suites).

### Problems
1. **Delete is one click, permanent in effect and leaves both stations** (`engine.ts` L5080). Not in undo history: Ctrl+Z undoes the earlier *build* instead, removing the stations and refunding while the line stays gone. No confirm. Verified.
2. **Cabins are charged again** after removing and re-adding (12 gold each; L5009). Verified.
3. **Storm check samples only the two ends and the middle.** On a 36-tile line, a storm sitting on the cable holds it at some positions and not at others (positions 47, 49, 67, 69 kept running). Verified.
4. `updateAerialLine`, `deleteAerialLine`, and ground `updateTransitLine` (L4922) / `deleteTransitLine` (L4994) do not call `finishWorldTick()`, against the HANDOFF rule. Read.
5. On the map, cabin speed ignores line length: a 36-tile line's cars move about 6× faster than a 6-tile line's. Read.
6. The station inspector (`hud.ts` L3132-3167) is text only, with no way to the line's controls. The Transit tab says "No active transit lines" above the aerial card. No message when a line stops for wind. Read.
7. Minor: all types upgrade at the gondola price (L5063). `evaluateAerialTransitNetwork` returns maps the caller throws away (`citySystems.ts` L5262) and stamps coverage that the whole-map pass overwrites. Read.

### Ranked improvements
1. Safe delete and fair cabin charges. 2. Wind check along the whole cable, with a message. 3. "Manage line" from the station. 4. Cabin speed by length. 5. Dead-code cleanup (skip unless the file is already open).

### Tasks

**AER1. Removing a line is safe and undoable; no double charging**
- Modify `src/types.ts`, `src/sim/engine.ts`, `src/ui/modals.ts`. Create `src/__tests__/aerialLineEditing.test.ts`.
- Interfaces: `AerialTransitLine.paidCabins?: number` (saved; missing means current `cabins`); `deleteAerialLine(lineId: string, opts?: { removeStations?: boolean }): boolean`, run as one undo step; add `finishWorldTick()` to the four methods in problem 4. Delete asks first, with "keep stations" or "remove stations too".
- Tests: `undo brings a removed line back`; `removing stations spares ones another line uses`; `taking cabins off and putting them back is free`; `buying above the old peak charges only the extra`; `an old save loads and charges as before`; `paidCabins survives save and load`.
- Size M. Risk: save field (default on load, no bump); #212 edits other parts of `engine.ts` / `types.ts`. Model: Sonnet.

**AER2. A storm anywhere on the cable stops the cars, and the log says so**
- Modify `src/sim/aerialTransit.ts`, extend `src/__tests__/aerialTransit.test.ts`.
- Interfaces: `isAerialLineWindHeld(ctx, line): boolean` unchanged; sample every tile of the span. Chronicle entry when `line.windHold` changes.
- Tests: `a storm at any point on a long cable holds the line`; `the log records one stop and one reopening`.
- Size S. Risk: slightly less income in storms. Model: Sonnet.

**AER3. Cabins move at one map speed**
- Modify `src/render3d/dynamic/aerialCabins3d.ts`. Create `src/__tests__/aerialCabinMotion.test.ts`.
- Interfaces: `export function aerialCabinProgress(kind: AerialTransitKind, phase: number, cabinIndex: number, cabinCount: number, lengthTiles: number): { t: number; heading: 1 | -1 }`.
- Tests: `long and short lines move at the same speed (within 10%)`; `funicular cars stay mirrored`.
- Size S. Risk: none; instancing unchanged; #213 does not touch this file. Model: Sonnet.

**AER4. "Manage line" on a station**
- Modify `src/ui/hud.ts`, `src/main.ts`, `src/ui/modals.ts`, `src/sim/aerialTransit.ts`.
- Interfaces: `aerialLinesAtStation(lines: readonly AerialTransitLine[], coord: Coord): AerialTransitLine[]`; inspector action `manage-aerial-line` opens City Hall → Transit at that card. Fix the empty-state sentence.
- Tests: `a station lists the lines that end there`; button by playtest.
- Size S. #212 changes one unrelated line in `hud.ts`. Model: Sonnet.

---

## Order and PR overlap
- Three independent streams, one agent each: coaster (CST3, CST4, CST1, CST2, CST5, CST6), blueprint and plan (BP1 to BP7 in the order above), aerial (AER1 to AER4).
- `main.ts` is the shared file across streams; merge small PRs often.
- #212 (`origin/goteamgo/project-thread-r1bide`): small additions in `engine.ts`, `types.ts`, `hud.ts`, `blueprints.ts`, `main.ts`, `tourism.ts`, none in the lines these tasks change. Merge it first. The one thing to watch is its two new buildings (`gay_bar`, `naturist_camp`) in thumbnails.
- #213: render changes (renderer, terrain, roads, vegetation, water). No task here edits those files.

## Choices for the owner
1. **Where does the ride cam live?** In the designer preview (simple, recommended) or riding through the real city (the city camera is orthographic, so this needs a new perspective view across the renderer: a much larger project).
2. **Should the G readout be realistic or a thrill meter?** The track is stylised, so recommend a smoothed, clamped value presented as part of the ride's feel.
3. **Removing an aerial line: what happens to the stations, and is money returned?** Recommend asking each time, stations kept by default, no refund (same as other removals).
4. **A staged blueprint as one piece, or editable tile by tile?** Recommend one piece: it builds exactly what was captured. The cost is that right-click removes the whole block.

The age rule in CST3 is treated as a bug fix. Say if the designer was meant to be a free early unlock.

## How this was checked
- Probes in a throwaway probe folder (frames, speed, G, placement, staging vs stamp, bad saves, aerial, headless Chrome layout and timing). Layout checks used the real `index.html` and `style.css` with scripts removed, not the running game.
- Not done: no dev server or in-game playtest, no real touch device, no phone-width review of the blueprint panel, full test suite not run.
