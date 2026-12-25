# Blueprints (copy a block of your city, stamp copies of it)

Why: the player wanted to copy a well-planned block (street, zones, key buildings) and drop copies of it elsewhere,
turned or mirrored, without placing every piece by hand. A stamp costs what building those pieces costs, is charged once,
and is undone in one step.

Code: `src/sim/blueprints.ts` (capture, transforms, saved format, validation, stamping), `src/ui/blueprintPanel.ts`
(library in `localStorage` and the dialog), `src/render3d/blueprintGhost3d.ts` (the green / red ghost), stamp mode in
`src/main.ts` (blocks marked `[feat-blueprints]`), one engine hook `WorldState.runAsOneEdit` in `src/sim/engine.ts`.

## What the player sees
- A **Blueprints** button in the top bar opens a dialog. "Capture" lets the player drag a rectangle on the map (up to
  `MAX_CAPTURE_SIDE` = 32 tiles a side). The dialog then says what was copied and what was left out, and the block is
  saved with a name.
- Each saved blueprint has **Stamp**, **Mirrored pair (left-right)**, **Mirrored pair (top-bottom)**, **Rename** and
  **Delete**. Export and Import (paste box or file) move the whole library as JSON.
- Stamp mode: the ghost follows the cursor with the middle of the block on the hovered tile. Q and E turn it left and
  right, X flips it left to right, Y top to bottom, M cycles "on its own / with its mirror on the right / with its mirror
  below". Left click builds (the stamp stays armed so the player can place more copies), Esc or right click cancels.
  Picking any other tool or opening another stamp (theme park, custom coaster) also leaves stamp mode.
- The ghost is green where a tile will be built, pale blue where the tile already matches (nothing is built or charged),
  red where it cannot be built. The banner under the tool name gives a one-line summary ("12 tiles to build, 3 blocked")
  or the reason ("Not enough gold ...").
- A click with some red tiles builds the rest and reports how many were skipped and why. A click that cannot afford the
  whole stamp builds nothing and says what is short.
- One Undo (the ordinary one) reverses the whole stamp and refunds it.
- Outside stamp mode and capture mode nothing about the existing tools changes.
- The Master Plan bar's **Clear** button asks once more ("Clear all?") before it throws the plan away, because that
  cannot be undone. A double-click does not count as the answer, and the question lapses after 4 seconds
  (`DRAFT_CLEAR_CONFIRM_MS`, `draftPlan.ts`) or if the plan changes.

## The saved list is never thrown away
The list lives in the browser, so a bad load followed by any save used to replace it with nothing. It now follows three
rules (`BlueprintLibrary`, `blueprintPanel.ts`):

| What was found | What happens |
|---|---|
| Some entries are damaged, from a newer game, or past the 60 limit | They are not shown, the dialog says how many, and they are written back unchanged with every save |
| The whole text is not a blueprint list | It is copied to `isometropolis.blueprints.unreadable` (`-2` to `-5` for later ones, never over an older copy) and a new list starts. If no copy can be made, the list is read-only |
| The list was made by a newer game, or the browser refuses to read it | The library is read-only: nothing is written over it, and the dialog says to use Export to keep new work |

The size limit applies to imports only. It used to apply to the stored list too, so a library of large blueprints loaded
as empty and was then wiped. The import limit was also raised from 2,000,000 characters to 50,000,000, because a library
of large blueprints exported more than it could import.

## What is copied
Roads (style, widening level, direction for one-way / highway, bridge design for bridge decks), rail, buried pipes,
zones (category and density) and buildings (with facing, park style, casino theme). Houses, shops and workshops that a
zone grew by itself are copied as the zone only, because the zone grows them again.

Left out and counted in the capture summary: landmarks and wonders, theme park attractions, expressway ramps and
interchanges, underground stations, canals and drawbridges, wall gates, docks and resource camps, historic buildings,
tunnels, elevated roads and rail, tiles owned by another city, buildings that stick out of the rectangle.

## Rates and limits
| Rule | Value |
|---|---|
| Largest captured side | `MAX_CAPTURE_SIDE` = 32 tiles |
| Largest stored side (a mirrored pair of a full capture) | `MAX_BLUEPRINT_SIDE` = 64 tiles |
| Longest name | `MAX_NAME_LENGTH` = 48 characters |
| Saved format version | `BLUEPRINT_VERSION` = 1 (newer files are refused with a plain message) |
| Library size | `MAX_LIBRARY_SIZE` = 60 blueprints (`blueprintPanel.ts`) |
| Largest import | `MAX_IMPORT_CHARS` = 50,000,000 characters (the stored list has no limit) |
| Storage key | `isometropolis.blueprints`, plus `isometropolis.blueprints.unreadable` (and `-2` to `-5`) for lists set aside (browser `localStorage`) |
| Cost | Exactly what the ordinary tools charge for each piece (wood, stone, gold, faith); the preview adds the same previews up |

Rules checked per tile before building (`validateStamp`): on the map, not water or lava, owned by the player's city (other
cities' land is blocked, stricter than the ordinary tools), not a protected historic tile, nothing already built there
(a clear plain message: "Something is already built here. Clear it first."), the structure's age is reached, a market
may not sit beside water (the market tool would turn it into a dock). A road over an existing road of the **same** style
widens it by one level per pass (as painting twice does); a road over an existing road of a **different** style is
blocked so a stamp never repaints a road's type.

## Transforms
- Quarter turn clockwise: tile (x, y) goes to (H-1-y, x); a w x h footprint's corner goes to (H-dy-h, dx); facing goes to
  (rot+3) % 4; an 8-way road direction goes to (dir+2) % 8.
- Mirror left-right: dx goes to W-dx-w, facing to (4-rot) % 4, direction to (8-dir) % 8. Mirror top-bottom: dy goes to
  H-dy-h, facing to (2-rot+4) % 4, direction to (4-dir+8) % 8.
- Cells are always kept in row-major order, so four turns or two flips give back an identical blueprint (tested).

## How a stamp is applied
`applyStamp` validates first and refuses (nothing changes) when the stamp is unaffordable, nothing can be built, or
`requireAll` is set and a tile is blocked. Otherwise it runs inside `WorldState.runAsOneEdit`, which captures the
map once, lets the ordinary `applyToolToTiles` calls run (roads grouped by style, widening passes, rail, one call per
building, pipes, zone groups), drops their separate undo entries and pushes one combined history entry. If a piece fails
mid-way and nothing useful was built (or `requireAll` is on) everything is put back. The player's road style, bridge kind,
zone density, park style, casino theme, auto-zone options and decree rotation are saved and restored around each call.

## Saves
The library is **not** in the world save: it lives in the browser under `isometropolis.blueprints`, so there is no save
schema change and no `schemaRevision` bump. Every storage read and write is wrapped, so private mode or a full disk shows
a message instead of an error. A blueprint carries `createdAt` for display only; the sim never reads it. Nothing in
`src/sim` uses `Math.random` or the calendar.

## Rendering
`blueprintGhost3d.ts` follows the `add-3d-overlay` recipe: pure geometry from `buildBlueprintGhostGeometry` (vertex
colours per state, one batched mesh for the fill and one for the outline, no per-tile objects), heights from the same
sampler as the Smart Fix mark so the ghost drapes over hills, a depth-tested pass plus a faint see-through pass so it
shows behind tall buildings (`HIDDEN_FACTOR`). It is created in `main.ts` next to `SmartFixMark3D` and hidden in photo
mode and for postcard export. `renderer3d.ts` was not changed.

## Tests
- `src/__tests__/blueprints.test.ts` (28 tests): four turns and two mirrors return the original, clockwise geometry,
  building footprint and facing, road direction, mirrored pair, JSON round trip and rejection of garbage / newer version /
  bad sizes / overlapping cells, library reload from fake storage (including throwing and corrupt storage), export and
  import, capture (counts, skipped notes, world unchanged), stamping (rotated placement, charged once and equal to the
  preview, one undo step, redo, refused when unaffordable with stocks and tiles unchanged, blocked tiles and reasons,
  occupied tiles, existing road type kept, player settings restored), a 24 x 24 block, and every `TOOL_FOR_STRUCTURE` entry
  checked against the engine's private `resolveDecreeStructure`.
- `src/__tests__/blueprintGhost3d.test.ts` (6 tests): empty input, tile and index counts, colour per state, heights from the
  sampler, outline of the whole rectangle, duplicate tiles.
- `src/__tests__/blueprintLibrarySafety.test.ts` (16 tests): the three rules above, and export then import of a large library.
- `src/__tests__/draftPlanLoadSafety.test.ts` (8 tests): a saved Master Plan naming a road style or bridge design this
  game does not have still loads and can be priced, and Clear asks twice.
- Neither of the first two files is in `HEAVY_TESTS` (about 3 s together). Regression files run alongside: `calendarClockGuard`, `editUndo`,
  `roadTypeStays`.
- Timing seen in the test arena: stamping 176 road tiles, 81 zone tiles and 9 buildings took about 310 ms
  (one `applyToolToTiles` per building, each runs the city systems refresh). Not measured on a real, full city.

## Playtest
Not played in a browser. The dialog, the drag-to-capture, the ghost, the banner text and the key handling are written
and type-checked but unseen; the lead should run `playtest` on them.

## Known limits
- Curved and diagonal road geometry is stored per tile, so a stamped curve becomes grid roads; overpasses, level crossings,
  bus and subway stops, tunnels and elevated lines are not copied.
- District membership and each building's own settings (names, jobs, policies) are not captured.
- A stamp onto tiles that already hold a different road style, or any building, blocks those tiles instead of replacing
  them; the player must demolish first.
- Stamping many large buildings is slower than placing roads, since each building is a separate tool call.
- Other cities' land is refused even where the ordinary tools would allow building.
- Mouse and keyboard only; no touch gesture for turning or flipping.
