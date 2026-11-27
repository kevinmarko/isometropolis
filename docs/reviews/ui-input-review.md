# UI and input state review: tool deselect and related bugs

Scope: the tool selection and input state machine in `src/main.ts` (toolbar clicks, `selectTool`, keydown, pointer
handlers, minimap, Escape), `src/ui/hud.ts` (toolbar sync, Quick Find, Smart Fix), `src/ui/uxTooling.ts`,
`src/ui/tour.ts`, `src/render/followCam.ts` and `src/sim/smartTools.ts`. I read the code and traced every tool's
activate and deactivate path. I didn't run the game, so every finding comes from the code, and nothing here has been
checked in a browser. Line numbers are for the branch after the fixes.

Tests: `src/__tests__/toolDeselect.test.ts` (new, fast) and `src/__tests__/inputState.test.ts` (new, fast). `main.ts`
runs against the real DOM at import time, so the rules live in a new DOM-free module, `src/ui/toolSelection.ts`, and
the tests cover those rules. Where a fix is only wiring, the tests check that wiring in the `main.ts` source.

## 1. Reported bug: no tool can be deselected (Smart Road was where it was reported)

- Where: `src/main.ts:669` (toolbar click handler), `src/main.ts:1677` (Escape), `src/main.ts:1603` (keydown guard),
  `src/ui/hud.ts:279` (Quick Find / Smart Fix).
- What the player sees: after picking Smart Road (`civ_road`) or any other tool, clicking its button again does
  nothing, and Escape does nothing either. The only way out is to pick another tool.
- Root cause: this wasn't specific to Smart Road. There were three gaps in shared code.
  1. The `#build-toolbar` click handler always called `selectTool(tid)`, so clicking the active tool just selected it
     again. Nothing ever toggled a tool off.
  2. The Escape branch handled photo mode, the tour, the building card, follow-cam and the tile/squad selection, but it
     never touched `activeTool`. Building with a tool also pins the clicked tile (`selectedTile`), so the first Escape
     only cleared that pin, and every Escape after it did nothing.
  3. After you click a tool, focus stays on its button inside the rail flyout (`popover="auto"`). The keydown guard
     returns early for anything inside `[popover="auto"]`, so that first Escape never reached the game. It only closed
     the flyout.
- Fix (8f30ed9):
  - `toolAfterButtonClick` returns `inspect` when the clicked tool is already active.
  - `escapeAction` peels off one layer per press: photo mode, then the tour, then a drag in progress, then the building
    card, then follow-cam, then the tool, then the selection.
  - Escape from a `.rail-flyout` now gets past the guard. The flyout still closes natively.
  - Escape now cancels an in-progress build drag or box-select instead of being ignored.
  - Quick Find and Smart Fix select a tool by calling `.click()` on its toolbar button, which would now toggle off a
    tool that was already active. They skip the click when the button is already `aria-pressed`, so they still only
    select.
- Test: `toolDeselect.test.ts` loops over all 113 `data-tool` buttons in `index.html`. For each tool it checks four
  paths: clicking the same button, Escape, picking another tool, and picking Inspect. It also checks the Escape layer
  order, the Quick Find / Smart Fix rule, and the `main.ts` wiring.
- Right-click: right-click is pan, and a right-click tap issues squad orders (`src/main.ts:1411`). It doesn't deselect,
  so I didn't add it as a deselect path (see L3).

## Other bugs found and fixed

### 2. Held keys and drags stay stuck after the window loses focus
- Where: `src/main.ts:1817`.
- What the player sees: hold W (or an arrow key) and Cmd/Alt-Tab away. When you come back, the camera keeps panning
  until you press and release that key again. A drag whose pointerup never arrives also stays armed.
- Root cause: `keysPressed` was only cleared on keyup, and the browser never sends keyup when the key is released while
  the window is unfocused. Nothing reset the drag, box-select or pan state on blur.
- Fix (ee0aaef): on window `blur`, clear `keysPressed` and call `cancelPointerGestures(true)`
  (`src/main.ts:1524`), which also resets the pan. Test: `inputState.test.ts`.

### 3. Switching tools mid-drag commits the drag with the new tool
- Where: `src/main.ts:539` (`selectTool`).
- What the player sees: start dragging a road, tap X (Demolish), and release. The dragged path gets demolished. Any
  tool shortcut pressed mid-drag hands the drag to the new tool in the same way.
- Root cause: tool shortcuts still work while a drag is in progress (only R/Tab flip the bend). `selectTool` swapped
  `activeTool` under the drag, and `finishPointerInteraction` then applied `activeTool` to the preview tiles.
- Fix (c81d9f0): `selectTool` cancels the drag when the tool actually changes. Test: `inputState.test.ts`.

### 4. Block Ring stays on for other tools and turns off rail and highway end-snapping
- Where: `src/main.ts:603` (`updatePreview`).
- What the player sees: turn on "Block Ring" for roads, then switch to Rail, Highway or El-Rail. Those drags stop
  snapping to existing endpoints, and the Block Ring button stays lit.
- Root cause: `effectiveBlockRing = dragBlockGrid || forceBlockRing` was passed to every corridor plan as `blockRing`,
  and `roadPlanner.ts:161` skips end-snapping whenever `blockRing` is set, whatever the tool.
- Fix (c0281f4): Block Ring now only applies while Smart Road is active. The toggle keeps its setting for the next road
  drag. Test: `inputState.test.ts`.

### 5. The road banner gives the wrong drag modifier for Block Ring
- Where: `src/ui/hud.ts:459`.
- What the player sees: the Smart Road banner says "Shift+Drag: Block Ring". Shift+Drag actually draws a straight line,
  and Block Ring is Alt+Drag (as the Block Ring button's title says).
- Root cause: the text was out of date. The code uses `e.altKey` for `dragBlockGrid` and `e.shiftKey` for
  `dragStraightLock`.
- Fix (c0281f4): the banner now reads "Shift+Drag: Straight · Alt+Drag: Block Ring". It's a text-only change with no
  test.

### 6. Holding a toggle key keeps toggling it
- Where: `src/main.ts:1627`.
- What the player sees: holding Space flips pause on and off at the keyboard repeat rate, so the game ends up in
  whichever state the release lands on. Holding Escape peels off every layer (the drag, then the tool, then the
  selection) at once. Holding R during a drag keeps flipping the bend. The same goes for `\`, G, `/` and the overlay
  digits.
- Root cause: the keydown handler never checked `e.repeat`.
- Fix (547172f): repeats only act for camera pan, rotate and zoom (WASD, arrows, Q/E, +/-) and for `[`/`]` road-style
  cycling. Ctrl/Cmd undo and redo are handled before this check and still repeat. The rule is `keyRepeatAllowed` in
  `toolSelection.ts`. Test: `inputState.test.ts`.

### 7. Loading the browser save keeps the old world's selection
- Where: `src/main.ts:383` (`loadFromLocalStorage`).
- What the player sees: after World / Save, then Load, the inspector stays pinned to the old tile, and the ghost preview
  and corridor plan are stale. A squad selected before the load stays "selected", and a right-click can then order
  whichever unit of the loaded world happens to have the same id.
- Root cause: `replaceState`, the dialog load path, already reset these, but `loadFromLocalStorage` only swapped
  `state`.
- Fix (3771251): `loadFromLocalStorage` now resets the same fields. Test: `inputState.test.ts`.

### 8. Photo Mode builds blind with the tool armed before it
- Where: `src/main.ts:1260` (pointerdown).
- What the player sees: in Photo Mode the HUD, the banner and every ghost preview are hidden, but a left click still
  places, zones, demolishes or casts with whatever tool was armed. The click gives no feedback.
- Root cause: the pointer path didn't check `photoMode`.
- Fix (0e0befc): a left drag in Photo Mode pans the camera, as the Pan tool does. Test: `inputState.test.ts`.

### 9. A cancelled minimap drag keeps panning
- Where: `src/main.ts:1590`.
- What the player sees: after a cancelled touch or pen drag on the minimap, or a release while the window was blurred,
  just hovering the minimap moves the camera.
- Root cause: `minimapDragging` was only cleared on `pointerup`.
- Fix (416ae88): `pointercancel` and window `blur` now clear it too. Test: `inputState.test.ts`.

## Left as is

### L1. Overlay shortcuts 6 and 7 are shadowed by miracle shortcuts (fixed)
- Was: pressing 6 armed Erupt Volcano instead of the Civic overlay, and 7 armed Chain Lightning instead of Trade,
  because tool shortcuts are checked before overlays in `src/main.ts`.
- Fix: the number row 0-7 stays with the overlays (their tooltips already said so). The four wrath miracles moved
  together to Shift+6 (Volcano), Shift+7 (Chain Lightning), Shift+8 (Meteor) and Shift+9 (Tornado), on the same
  physical keys. `shortcutKeyName()` in `src/ui/toolSelection.ts` names a press: Shift+digit reads `code` (Digit6),
  because `key` then depends on the layout ('^' on US, '/' for Shift+7 on German, which used to hit Route Query, so
  tool shortcuts are now checked before it). Tooltips in `index.html` updated.
- Test: `src/__tests__/shortcutKeys.test.ts` fails if any tool shortcut equals an overlay shortcut, checks every overlay
  and wrath key resolves, and checks each keyed toolbar button's tooltip names its current key.

### L2. Hold-Space-to-pan is dead code
- Where: `src/main.ts:1260` checks `keysPressed.has('Space')`, but the Space branch at `src/main.ts:1748` returns
  before `keysPressed.add(e.code)` at `:1754`.
- What the player sees: holding Space and dragging doesn't pan. Space only toggles pause, which is the only behaviour
  the UI advertises ("Pause (Space)").
- Why it's left: wiring it up would change what Space does. I've reported it so the dead branch can either be removed
  or deliberately enabled.
- Resolved: enabled. A tap of Space still pauses, now on release; holding Space turns a left drag into a pan with any
  tool, and that release doesn't pause (`src/ui/spacePan.ts`).

### L3. Right-click doesn't cancel a tool
- Where: `src/main.ts:1255` onwards.
- Right-click (button 2) pans, and a right-click tap issues squad orders. A player used to "right-click to cancel" from
  other city builders will just pan. A press of the other button during a left drag is a chorded pointer event, not a
  pointerdown, so a right-click can't cancel a drag either.
- Why it's left: right-click is already used for pan and squad orders. A right-tap with no squad selected could
  deselect the tool, if you want that.

### L4. A tool's shortcut key doesn't toggle that tool off
- Pressing the shortcut of the tool that is already active (for example R for Smart Road) selects it again. Only the
  toolbar button and Escape toggle a tool off. R also flips the bend during a drag, so I kept shortcuts select-only. This
  is a design choice, not a bug.

### L5. Undo or redo during a drag (not a bug)
- Ctrl+Z while dragging restores the snapshot, and `performUndo` calls `updatePreview`, which re-plans the corridor
  against the restored world. The release then commits a fresh plan, not a stale one. The new commit clears the redo
  stack, as any action does.

### L6. Follow-cam and the tour release input correctly (not a bug)
- Follow-cam stops on WASD or arrow panning, a mouse pan (`manualPanning`), the minimap, flyTo, Escape, and its exit
  button. The tour card is a `div[role=dialog]`, not a `<dialog>`, so it doesn't block game keys. Escape releases a live
  follow first, then skips the tour (`tourEscapeAction`, now inside `escapeAction`). Neither one holds input after it
  ends.

### L7. Other things I checked and found fine
- Keyboard shortcuts while typing: Quick Find (`type=search`) and dialog inputs are excluded by `isTextEntry` and the
  dialog guards. Range sliders and selects fall through only to Escape, and then return before the shortcuts.
- Toolbar highlight: every path that changes the tool goes through `selectTool`, which calls `hud.syncToolSelection`
  and sets `aria-pressed` on all 113 buttons. Undo and redo resync it.
- Ghost previews: `selectTool` and the new drag cancel both call `updatePreview`. Inspect, Pan and Command clear the
  preview, and `pointerleave` clears it when no gesture is in progress.
- Modals: the bridge and tunnel prompts open after pointerup with a plan snapshot, and they are blocking `showModal`
  dialogs, so the tool can't change underneath them.
- Smart and plain variants (zones, rail, highway, el-rail, subway, canal, terraform, districts, overlays): there is
  one `ToolId` per variant and no second piece of tool state. Road style, density, brush size and muster role are
  sub-settings. Picking one of them selects the parent tool and never toggles it off.
