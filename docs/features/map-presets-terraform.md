# Map presets and sculpt brushes (3 new worlds, 4 terraform brushes)

Why: the new-world picker only had four map shapes, two of them weak, and terraforming was a fixed 1/3/5-tile brush with no way to carve a river or a cliff. This adds three presets (Alpine Fjords, River Delta, Twin Peninsulas), tunes Archipelago and Caldera, adds four sculpt brushes with width and strength sliders, and a new-world picker with live thumbnails. Brief: `.claude/worktrees/_briefs/B_worldgen_terraform.md`.

## What the player sees

### Seven presets
`MapPreset` in `src/types.ts` now has seven values. Names and blurbs live in `MAP_PRESET_INFO` (`src/sim/mapPresetInfo.ts`).

| Preset id | Label | Shape |
|---|---|---|
| `living_pantheon` | Pantheon Valley | unchanged |
| `archipelago_realms` | Sunlit Archipelago | tuned, see below |
| `twin_continents` | Twin Continents | unchanged |
| `volcanic_caldera` | Caldera of Fire | tuned, see below |
| `alpine_fjord` | Alpine Fjords | ridged mountains, a western sea, four meandering fjord inlets, flat valley floors past the fjord heads, one long north-south crest of elevation 4 peaks (saddles at 3) with hills on the flanks |
| `river_delta` | River Delta | one trunk river that fans into three arms, six mouths and two cross channels, ponds, flat fertile banks, hills in the north corner |
| `twin_peninsula` | Twin Peninsulas | two bending, tapering peninsulas around a bay (signed-distance curves merged with a smooth union, so the inner corners are fillets and the coasts wander), a curved isthmus near 46 percent of the map height that narrows in the middle, coves along the arms' faces, a rounded northern land, hill clusters instead of a straight spine |

The new layouts are in `src/sim/mapPresetLayouts.ts` (`getPresetLayout`, one `HeightShaper` plus three spawn points per preset). `createWorldMap` in `src/sim/mapGen.ts` calls `layout.shape(x, y, height)` instead of the old per-preset branches, then `finalizePresetMap` before `seedAncientRuins`.

### Guarantees
`finalizePresetMap` runs for the three new presets plus Archipelago and Caldera (`GUARANTEED_PRESETS`):
- Every spawn is on buildable land (not water, not lava).
- Open sea within `GUARANTEED_COAST_TILES` = 12 tiles of each capital. If a capital is farther, `ensureHarbour` cuts a tapering, swaying channel (wide at the sea, narrow at the basin, ragged edges) to an oval basin about ten tiles from the capital (deep core, shallow rim), then `gradeShore` turns the land round the new water into ragged beach sand at elevation 1 and lets the ground climb back one level at a time (caps 1, 2, 3) so there are no flat slabs or walls.
- A sea body of at least `SEA_MIN_TILES` = 150 tiles exists.
- No capital is cut off: if two capitals share neither a land route nor a sea route, `ensureReachable` lays a land bridge.
- Archipelago: `separateCapitalIslands` gives every capital its own island. Landmasses that hold two or more capitals are divided Voronoi-style by distance to the capital plus low-frequency noise, and a 4 to 10 tile wide strait (deep in the middle, graded shores) is cut along the boundary; then islets under 90 tiles are dropped (`pruneIslets`). Checked on nine seeds: all three capitals on different landmasses (4 and 8 connected), islands of 1,500 to 10,000 tiles. River Delta greens its banks (`fertilizeBanks`).
- Same seed, same map. All noise comes from the seed; no `Math.random`.

### Soft shores (fu3, flat slabs at fjord heads and delta ponds)
In the 3D view the first versions showed flat tan slabs at the Alpine fjord heads and pale flat pads for the River Delta ponds. Causes and fixes, all in `mapPresetLayouts.ts`:
- `gradeShore` (harbours, Archipelago straits and now the four fjord heads) used a uniform 1.5 to 2.8 tile ring of sand at elevation 1, then climbed 1-2-3 every two tiles, so the shore was a wide flat sand shelf under a wall. Now the beach is a one-tile strand all round that widens in noise patches (1.0 to 2.2 tiles; fjord heads use `thin`: 0.6 to 1.7, so many stretches are plain grass bank), leftover sand behind the strand turns to grass, and the ground climbs back in bands of about 2.4 tiles (caps 1, 2, 3 over a reach of 9). Fjord heads come from `PresetLayout.softSpots`, which `finalizePresetMap` grades before the harbour step.
- Fjord walls and delta channel banks get a seeded wobble (`shoreJag`, plus or minus 0.9 and 0.7 tiles) so the water edge is not a ruler-straight 45 degree tile staircase.
- Delta ponds were a hard noise threshold dropping to one shallow height (small flat-bottomed polygons the water shader paints pale). The pond floor now sinks smoothly with the noise (sand rim, shallow ring, deep core), and `fillPuddles` turns water bodies of 11 tiles or fewer into fertile ground. Every pond of 20 tiles or more has at least 6 deep tiles (tested on seeds 2026, 7, 99).
- The tuned Archipelago and Caldera fingerprints changed again because they share `gradeShore` (re-pinned in `mapPresets.test.ts`). Alpine and Delta are not hash-pinned.
- Renderer (`terrain3d.ts` `emitWall`): the sand bank wall that drew a tan line is now part of the beach surface, and the slit between the grass lip and the ground is closed. Still there: low land within about 2.5 tiles of water is tinted sand whatever its terrain, so one-tile strips of sand tiles read as a thin tan line or small teeth on staircase shores. The cliff-brush dark wedges are the same terrain mesh, left alone.
- One-tile beaches (`terrainField.ts` `isThinBeachEdge`, `beachRampCorners`): where sand one tile wide meets other bare land, the sand bluff is replaced by a smooth ramp that is flat at the water. The extra corners are part of the height cache key (`surfaceKey`, shared with the tint overlays) and of the chunk signature.

### Archipelago and Caldera tuning (the only intended change to old presets)
Measured on seed 2026 before the change:
- Archipelago: all three capitals sat on one 21,827-tile mass, 26 of 31 land specks were under 60 tiles, and the capital was 17 to 20 tiles from the sea. Now: `islandRad` 15 to 13 (times scale), sea height offset 0.14 to 0.17, islets under 90 tiles removed, harbours guaranteed. After the first version: 28.5 percent land, capital 0 on its own island, capitals 1 and 2 still shared one landmass (and on seeds 7, 99, 4242, 12345, 16585, 31337, 49839 and 75629 all three did). After the review fix: every capital has its own island on all of those seeds.
- Caldera: the old map was a solid cone with the lava summit at elevation 4 and no crater floor, so it was a mountain wall (3.9 percent mountain). Now a ring rim (centre at 9 map-scale units, a 1.25 wide inner wall and a 2.0 wide outer slope, +0.66 height) broken by three passes, a flat crater floor that runs to the foot of the wall, and a crater lake of about 190 to 210 lava tiles (it was about 320, then a flat disc raised on the floor) sunk to the floor level (elevation 1). The rim reaches elevation 4 all round except at the passes. Crater floor still reachable.

Hash baseline (FNV-1a over terrain, elevation, moisture, fertility, resourceNode, resourceAmount, variant, structure and the spawns), pinned in `mapPresets.test.ts`:

| Preset | Seed 2026 | Seed 7 | Status |
|---|---|---|---|
| `living_pantheon` | `2c774640` | `cfcc47f6` | identical to main |
| `twin_continents` | `9451a1ef` | `6242bb2c` | identical to main |
| `archipelago_realms` | `1c686bee` to `88d49243` | `d8fc06b5` to `ed1142d0` | changed on purpose (re-pinned after the review fix) |
| `volcanic_caldera` | `42dec4a2` to `d022ab64` | `129b7eb1` to `7b6e064e` | changed on purpose (re-pinned after the review fix) |

The "before" hashes come from a copy of main's `mapGen.ts` run through the same fingerprint (scratch only, not committed). Old saves are not affected: a save stores the finished tiles, not the generator inputs. A new game on Archipelago or Caldera is different from before.

### Sculpt brushes
Four new terraform tools in the Miracles flyout, drawer "Sculpt Brushes (4)" in `index.html`, with a width slider (`#sculpt-radius`, 1 to 8) and a strength slider (`#sculpt-strength`, 10 to 100 percent). Defaults: width 3, strength 0.6 (`DEFAULT_BRUSH_RADIUS`, `DEFAULT_BRUSH_STRENGTH`).

| Tool id | Faith | Effect |
|---|---|---|
| `sculpt_river` | 10 | Digs a water channel along the drag, about half the brush width wide. The centreline wobbles gently (seeded by the first centre, so the same stroke always digs the same river), the width tapers to about a third at both ends and the edges are slightly ragged. From strength 0.45 and brush width 2 it digs a deep core. Banks of height 2 or more are graded down by strength. Grass beside the channel turns fertile. Neighbouring high banks get a waterfall flag. Land specks of up to four tiles left inside the new water are drowned too. |
| `sculpt_cliff` | 12 | Raises the side of the drag with the larger y by 1 to 3 levels (`1 + round(strength * 2)`, max elevation 4), leaving a sheer face. A single click raises a mesa. |
| `sculpt_beach` | 6 | Turns land within 3 tiles of water into sand at elevation 1, turns deep water shallow, and fills shallows next to land when `weight * strength >= 0.3`. |
| `sculpt_smooth` | 6 | 3x3 average, blend `min(1, weight * strength * 1.4)`. Never moves the shoreline. At strength 0.85 or more (weight 0.3 or more) it also rounds step corners: one level up in a concave notch, one down on a convex nose, only where that lowers the tile's roughness against its eight neighbours. A straight one-level step is already as smooth as whole levels get and is left alone (and costs nothing). |

Rules, in `src/sim/terraformBrushes.ts`:
- Weight falls off linearly, `1 - distance / (radius + 0.5)`; for a drag the strongest centre wins.
- Protected tiles are never changed and are counted in `skipped`: lava, any structure other than `none` and `ruins`, elevated decks, tunnels, tunnel tubes, bridges (`isBrushProtected`). Unlike raise and lower land, these brushes never tear anything down, so another civ's buildings and roads stay.
- Everything stays inside `MAP_SIZE`. Centres outside the map are dropped.
- Terrain, moisture, ore and zone are kept consistent with the new elevation (`settle`). Ore on new hills is picked with a hash of the tile position, not `rng`.
- Result: `{ changed, skipped, dirty, dirtyChunks }`. `dirty` is the packed tile indices whose signature really changed, ascending, no repeats. `dirtyChunks` is the chunk of each dirty tile plus the neighbouring chunk when a tile sits on a 16-tile border (`BRUSH_CHUNK_TILES` equals `CHUNK`).
- Idempotence: the same cliff drag twice changes nothing the second time. A clicked mesa saturates at elevation 4. Smooth never increases roughness and reaches rest. Beach and river reach rest after a few passes.

Engine wiring (`src/sim/engine.ts`, marked blocks): `setSculptBrush(radius, strength)`, a sculpt branch in `computeDragTiles` (preview and apply share the same footprint), `collectEditScopeCoords` returns footprint plus 4-neighbours so undo restores everything a brush wrote, and a branch in `applyToolInner` that charges Faith, marks only the dirty tiles with `markTileDirty` (no `markAllRenderDirty`), then recomputes territories and population cap. If nothing changes the player is told why ("Buildings and roads are in the way here, and the brush leaves them alone." or "The land here is already shaped that way.").

### New-world picker
`src/ui/modals.ts` shows one card per preset (`renderPresetCards`), each with a 64 by 64 canvas drawn from `createWorldMap` (`previewPixels`, spawns as yellow dots), painted one per timer tick so the dialog opens at once. All cards and the game they start share one seed (`pickerSeed`), so the picture matches the world you get. "New map shapes" (`#btn-reroll-world-seed`) draws a new seed and repaints; starting a game also draws a new seed for next time. Buttons keep `data-preset`, which the e2e suite selects.

## Rates and limits
| Rule | Value |
|---|---|
| `MIN_BRUSH_RADIUS` / `MAX_BRUSH_RADIUS` | 1 / 8 |
| Strength range (`clampBrushStrength`) | 0.05 to 1 |
| `strokeCentres` limit | 96 centres per drag |
| `GUARANTEED_COAST_TILES` | 12 |
| `SEA_MIN_TILES` | 150 |
| Spawn region size (other seeds test) | at least 900 tiles |
| `PREVIEW_PX` (thumbnail size) | 64 |

## Determinism and saves
- Preset generation: seeded noise only; the per-tile `rng()` order for the four old presets is unchanged (proved by the identical hashes above).
- Brushes: no randomness; the same stroke on the same ground gives the same result (tested).
- Save: the world snapshot does not store the preset. The preset name is kept only in save-slot metadata (`SlotMeta.mapKey` and `mapLabel`, via `MAP_PRESET_LABELS` in `src/sim/saveSlots.ts`, which now spreads `NEW_MAP_PRESET_LABELS`). So the selected preset survives save and load as it did before, with no new save field and no schema bump. Old saves load unchanged. Brush edits are plain tile changes and ride along in the normal tile snapshot.

## Rendering
No new meshes. Brush edits mark only the changed tiles dirty; the renderer's existing path rebuilds those chunks (plus the neighbour chunk across a border). If more than 512 tiles are dirty the existing overflow path scans the chunks, as for any large edit. Visual correctness was not checked in a browser.

## Tests
- `src/__tests__/mapPresets.test.ts`: 57 tests, about 25 s (the review-fix block generates Archipelago on nine seeds). All seven presets playable, spawns on land, coast within range, determinism, no NaN, old hashes, tuned hashes, character of each new map, new `WorldState` per preset, thumbnails.
- `src/__tests__/terraformBrushes.test.ts`: 52 tests, about 10 s. Bounds, exact dirty set, dirty chunks, strength, width, protected tiles, repeat strokes, engine integration (Faith cost, no full redraw, undo, refusal).
- `src/__tests__/smartToolbar.test.ts`: pinned counts raised from 181 to 185 tool definitions and from 182/181 to 186/185 `data-tool` buttons (marked `[feat-worldgen-terraform]`). Whoever merges other agents' tool additions must reconcile these counts.
- `src/__tests__/e2e_expansion.test.ts` T2-F09-04 (caldera lava in winter) hard-coded lava elevation 4. The lava lake is now at elevation 2, so the test compares against the elevation before winter (marked `[feat-worldgen-terraform]`).
- Both files run over 8 s with `--maxWorkers=1` (mapPresets about 25 s, terraformBrushes about 10 s); they belong in `HEAVY_TESTS` in `vitest.config.ts` (pending, see the review-fix report).

## Playtest
Not done by this worker (lead runs `playtest` and `art-review`). Only ASCII views and statistics of the generated maps were inspected.

## Known limits
- `twin_continents` (unchanged on purpose) puts capitals 1 and 2 on a different continent from capital 0, with no land or shared-sea route. Its coast is 12 to 38 tiles away, so it is excluded from the "no capital cut off" and 12-tile coast checks.
- `living_pantheon` coast to the nearest large sea is about 27 to 33 tiles (a 5x5 bay is carved).
- Archipelago: the three islands are separated by straits cut along a noise-warped Voronoi line, so on big seeds the straits can look like winding sea channels through what used to be one continent rather than scattered small islands.
- Cliff brush wedges (dark faceted triangles where a cliff face turns): checked the brush output on diagonal and bent strokes, the raised side is one clean contiguous band with consistent neighbour levels, so it is the existing cliff mesh and not a brush bug; left alone.
- Seed 2026 was analysed in detail; seeds 7, 4242 and 99 were only spot checked for the new presets.
- Thumbnails cost seven `createWorldMap` calls per picker open (staggered by timers); cost not measured.
- The sliders sit inside the Miracles flyout, which closes when a tool is chosen. Slider values persist.
- Sculpt undo is scoped to the brush footprint plus a one-tile ring.
- `populateStarterWorlds` gives non-pantheon presets the plain frontier camp, with no starter harbour dock.
- Preview/draw of the brush footprint reuses the existing drag preview; no special cursor ring.
- `src/sim/smartTools.ts` was edited (new subpalette and keywords) although it is not on the hot-file list.
- Lava under snow: the snow blend in the emissive material (`getEmissiveMaterial` in `materials3d.ts`) skips emissive tags 3.1..3.72 (`isLavaEmis`), so the Caldera lava lake stays orange-red in a snowy Winter, day and night. It used to turn white. Everything else below tag 4.0 still takes snow.
