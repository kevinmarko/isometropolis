# Infrastructure lighting (tied-arch bridge, LED light shows, sign gantries, harbour buoys)

Why: bridges, expressways and harbours had no night identity of their own. Branch `feat/infra-lighting`; brief `C_infra_lighting.md`. Status: code and unit tests done, **nothing has been looked at in a browser** (see Known limits).

## What the player sees
- **New bridge: Tied-Arch Bowstring Bridge** (`BridgeKind` `tied_arch`, toolbar button "Tied Arch"). Teal arch rib on each side, rising from concrete bearings at both ends of the crossing, tied by the deck. Silver criss-cross hangers, wind bracing where the rib clears traffic. Carries road and rail. Piers only under the two end bearings (`bridgeTowerLayout('tied_arch', ...)` returns no towers and the end tiles as piers), so ships pass under the whole middle.
- **LED light lines.** Arch ribs of the tied arch and the deck edges of the tied arch, `cable_stayed` and `suspension` bridges carry a row of LED cells. At night they run a show that moves on its own: a colour chase, a slow pulse, a warm marquee, or a reverse chase. Each bridge uses one show along its whole length. By day the cells are dark grey housings.
- **Dark when unpowered.** A bridge tile with `powered === false` builds the same strips as plain dark housing, with no glow at all.
- **Sign gantries.** A steel gantry with green sign panels and a row of lamp heads stands over every 7th tile of a straight highway: surface expressways (`roadStyle` `highway` or `highway_elevated`) and the paired elevated viaduct. Never on bridges, ramps, interchanges, toll booths, roundabouts, overpasses, tunnels, bends, rail crossings, or next to a side road. Lit at night, dark if the tile is unpowered.
- **Channel buoys.** Every finished port (`dock`, `cargo_seaport`, `ferry_terminal`, `cruise_terminal`) gets a marked approach channel: the longest straight run of open water (up to 8 tiles) leaving the port. Red and green buoys in pairs, with a white-banded fairway buoy at the outer end. Heading in from the sea, red is on the right (IALA region B, "red right returning"). The lamp is a `BUOY_LAMP_SIZE` (0.075) cube on a mast-coloured collar so it reads at zoom 1.0 to 1.5. Red flashes `Fl 4s`, green `Fl 3s`, the fairway buoy `LFl 8s`; each buoy starts at its own point in the cycle.

## Rates and limits
| Rule | Value | Where |
|---|---|---|
| Tied arch minimum era | 3 (Age III: Metropolis) | `BRIDGE_KIND_DEFS.tied_arch` |
| Tied arch max span | 20 tiles, deep water allowed, ships pass (`shipClearance: 'all'`) | same |
| Tied arch cost | 2 wood, 11 stone, 11 gold per tile; speed x1.15, capacity x1.4 | same |
| Tied arch rib rise | `clamp(0.15 * span, 0.5, 1.9)` | `emitTiedArchTile` |
| LED cells per tile edge | 8 (`LED_CELLS_PER_TILE`) | `roads/bridges.ts` |
| LED shows | 4 modes (`LED_MODES`), picked per bridge from the first span tile (`bridgeSpanKey`) | `infraLights.ts` |
| Gantry spacing | every `GANTRY_SPACING = 7` tiles along the run, staggered per lane `(lane * 3) % 7` | `roads/infraLighting.ts` |
| Gantry clearance | `GANTRY_CLEARANCE = 0.4` above the road | same |
| Buoy lane | reach `BUOY_LANE_REACH = 8`, needs at least `BUOY_LANE_MIN = 5` open tiles | same |
| Buoy marks | one red and one green per lane, staggered `BUOY_STAGGER_MIN..MAX` (1.2 to 2.0) lane tiles apart so they are never abreast, the first at `BUOY_FIRST_MARK` (2.4) tiles out, each `BUOY_HALF_WIDTH` (1.0) plus up to `BUOY_HALF_WIDTH_JITTER` (0.4) from the centre line. No two buoys closer than `BUOY_MIN_SEPARATION` (2.2), and the lower-ranked of two nearby ports yields (`BUOY_RIVAL_RADIUS`, which must stay at or below `BUOY_LANE_REACH + 4` because the renderer re-dirties that far) | same |
| Buoy water | sea level, water or deep water, `structure === 'none'`, not `underCanal`, all four neighbours the same (`isBuoyWater`) | same |

## Rendering
- **One emissive band, `aEmis` 10..12** (`INFRA_LIGHT_BASE`..`INFRA_LIGHT_END` in `src/render3d/infraLights.ts`). 10..11 is an LED cell, `ledTag(mode, idx)`; 11..12 is a buoy lamp, `buoyTag(pattern, phase)`. Resolution is 1/2048; the tests check the round trip through `Math.fround` because the attribute is float32 on the GPU.
- Neighbouring bands: windows 0.12..0.9, neon 0.9..2, steady accents 2.5+ (the gantry lamps use 2.5, 2.75, 2.9; the sign face uses `SIGN_FACE_E` = 2.32 and the text rows `SIGN_TEXT_E` = 2.9, so the panel is no longer a flat pale-lime rectangle), coloured wash +3, night-only beams +4..8, LCD cells 8..9, smoke 16+. **One existing line changed:** the LCD branch in `patchEmissive` (`materials3d.ts`) used to run up to the smoke base (16); it now ends at `INFRA_LIGHT_BASE` (10). LCD tags stay under 9, so nothing moves.
- **Shader:** `infraLightGlslFunctions()` (declared once with the LCD functions) and `infraLightGlslBlock()` (inserted before the LCD branch). The block decodes the tag, animates from the shared clock uniform `uLcdTime`, and sets `vE` and `glowCol`. The existing tail multiplies by `uNight`, so the glow is zero by day. LED cells also set a dark grey diffuse colour. The shader cache key is still `emis7-...` because `pr62ReviewFixes.test.ts` pins it.
- **Where the geometry goes:** only the existing per-chunk `solid`, `metal`, `emissive` and `ground` batches. `buildRoadsChunk` calls `emitInfraLighting(ctx, tx, ty, t)` once per tile (one marked block in `roads3d.ts`). No new mesh, material, batch or uniform.
- **Zero per-frame CPU work, and how that was shown.** (1) The builders receive a tag value and never a clock: `emitInfraLighting`, `emitGantryGeometry` and `emitBuoyGeometry` take no time argument (asserted by `.length` in `infraLighting.test.ts`). (2) The GLSL block reads time only through `uLcdTime`, which `setMaterialsTime` already updates once per frame for windows and the LCD sphere (`renderer3d.ts`); the test asserts the block uses `uLcdTime` and no other time source. (3) Building the same chunk twice gives identical positions and tags (`bridgeTiedArch.test.ts` determinism test), so nothing depends on when it is built. (4) No edit to `renderer3d.ts`, dynamic layers or any update loop. The CPU mirrors `buoyLightAt` and `ledShowAt` exist only for tests. **Not shown:** that the GLSL compiles and animates on a real GPU (no browser run).
- **Power:** read from the tile at chunk build (`t.powered !== false`). `tileSig` in `renderer3d.ts` already includes `powered`, so a power change rebuilds the chunk. There is no per-frame power lookup.
- **Water:** `water3d.ts` draws a flat plane at `WATER_Y` with fragment-only animation (no vertex waves), so buoys sit at `WATER_Y` and do not bob.

## Determinism and saves
- Placement uses only tile data: no `Math.random`, no tick or date input. Buoy phase comes from `hashPhase(portX, portY, k)`. Gantry sites are a pure function of the grid (`gantrySiteAt`).
- No save change. `bridgeKind` is already saved as a string (`bk`), and `tied_arch` round-trips (tested). `schemaRevision`, `PACKED_STRUCTURES` and `StructureType` are untouched.

## Geometry budget (estimate from test counts, not a measurement)
Counted by `bridgeTiedArch.test.ts` and `infraLighting.test.ts` (printed with `console.info`). **Not measured in-browser: frame time, draw calls and GPU cost are for the lead's bench.**

| Item | Triangles |
|---|---|
| Surface gantry (lit) | 204 |
| Viaduct gantry (lit) | 300 |
| Red or green buoy | 45 each |
| Fairway buoy | 75 |
| Typical port lane (2 pairs plus fairway) | 4 x 45 + 75 = 255 |
| LED lines, 8-tile road bridge, `tied_arch` | 1,280 |
| LED lines, 8-tile road bridge, `cable_stayed` or `suspension` | 512 each (new on both) |
| Whole 8-tile `tied_arch` road bridge incl. shore tiles | 6,606 (steel_arch 6,326, suspension 6,706, cable_stayed 4,258) |

- Gantries on a straight run: 204 per 7 tiles, about 29 triangles per tile of highway.
- Draw calls: all geometry is merged into the per-chunk batches that already exist, so there are **no new draw calls by construction**. A chunk that had no emissive vertices before and now gets a lit gantry, a buoy or an LED line would gain its first emissive mesh, so the honest range is **0 to +1 per chunk**, only where a chunk had no emissive batch. The brief's target for buoys was 0 to +2.
- Not measured: build time per chunk, memory, FPS.

## Tests
- `src/__tests__/bridgeTiedArch.test.ts` (23 tests, about 2 s): `tied_arch` is in `BRIDGE_KIND_ORDER`, defs, the era/span/deep-water rule, the toolbar button, save and load; pier layout and boat blocking; finite geometry, bounds (inside the span corridor, under `BRIDGE_DECK_Y + 4.5`) and no coplanar hits at the loose threshold, road and rail, for spans 1 to 8, 10 and 12 (`tied_arch` also at the strict threshold, 8 tiles); determinism; LED vertices are in the band when powered and absent when not; the same checks for `cable_stayed`.
- `src/__tests__/infraLighting.test.ts` (30 tests, about 1 s): tag round trips including float32; band clearance from LCD and smoke; blink periodicity and desynchronisation; GLSL sanity and wiring text checks on `materials3d.ts`; gantry placement determinism, spacing, never on bridge, ramp, interchange, overpass, tunnel, rail crossing, side road; gantry geometry finite, bounded, strict z-fight free, lit only when powered; paired viaduct; buoys on the correct side for all four sea directions, only on open navigable water, dropped over a bridge or land, no marks for a puddle, unfinished port, or the secondary tile of a multi-tile port; buoy geometry finite, tagged, strict z-fight free; chunk integration counts.
- Existing tests edited for the new kind (one marked line each): `bridgeExpansion.test.ts` (list length 10 to 11), `bridgePiers.test.ts` (kind added), `render3d_e2e_matrix.test.ts` (kind added to the exhaustive record, length 10 to 11).
- Neither new file is in `HEAVY_TESTS` (both run in a few seconds).

## Known limits
- **Not looked at in a browser.** The GLSL was never compiled by a GPU in this work; unit tests only check its text and the CPU mirrors. Colours, LED brightness, buoy size, gantry proportions and the exact look of the arch are unjudged. Needs the lead's `playtest` and `art-review` passes.
- **Chunk staleness.** A buoy lane reaches up to 8 tiles past the port tile (about 10 with the pair offset). The chunk signature only hashes a 1-tile tile halo plus the water mask, so a bridge or canal built on the lane from another chunk may not rebuild the port's chunk until something else dirties it. Buoys never emit onto a tile that is built over at build time. Not exercised in the live renderer.
- **Coplanar faces in `cable_stayed` spans (fixed 2026-12-13):** at 12 and 13 tiles the below-deck pylon leg's side face landed on a tile seam, coplanar with the deck curb end cap; the leg radius went 0.12 to 0.116. The hit at 10 to 11 tiles was a probe false positive far from the origin. `bridgeZFight.test.ts` sweeps cable-stayed and tied-arch spans, orientations, road/rail and 1-2 lanes and expects none.
- One fix in existing `cable_stayed` code: the two needle masts at each tower overlapped near the apex (coplanar side faces); the apex spread went from 0.05 to 0.1 in `emitCableStayedTile`. This makes the tower tops slightly wider.
- `cable_stayed` and `suspension` gain LED edge lines: 512 triangles per 8-tile bridge each, already included in their 4,258 and 6,706 totals above (about 12 and 8 percent of each).
- Buoys are not saved or simulated; they are only drawn. Ships do not steer by them.
- Gantries do not appear on curved highway tiles, at junctions, or within one tile of either, by design.
- The gantry on the elevated viaduct uses the higher of the two carriageway deck heights. Not checked on a sloped viaduct.
- Camera-rotation and LOD behaviour (`detail()`/`farOnly()`) were not specially handled: gantries and buoys are always built; they live in chunk batches so they follow whatever the chunk does.

## Shots for the lead (`__isoDebug` / bookmarks)
- Day and night of a `tied_arch` span of 8 to 12 tiles over deep water, from both ends and from the side, road and rail.
- Night shot of a `cable_stayed` and a `suspension` bridge to see the new deck-edge LED lines (check they do not look too busy).
- A straight surface highway at night, and a paired elevated viaduct at night, with one gantry in the middle of frame; same with the power cut (dark gantry).
- A `cargo_seaport` or `dock` with open water to the east: day and night, red on the right heading in.
