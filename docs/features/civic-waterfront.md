# Civic variety, landmarks, waterfront and terrain features (AD6)

Art direction: `docs/art-direction/ad6_civic_waterfront.md`. Test: `src/__tests__/civicWaterfront.test.ts`.

## 1. Civic alternative designs (`buildings/civic.ts`, `buildings/civicKit.ts`)

Each civic type now has two or three designs, chosen per lot by `civicVariant(lot, n, salt)`. The choice is a stable hash of the lot origin plus `Tile.variant`, so neighbouring repeats differ and a reroll of `variant` cycles the design. Era rules still decide what is allowed: no alternative replaces the era-1 primitive designs, and the modern fire station only appears from era 4.

| Type | Design A (unchanged) | New design | Eras for the new design |
|---|---|---|---|
| `town_hall` | Teal dome, portico, clock-tower wing | **Belfry hall**: brick hall (limestone in era 5) with a hip roof and a front belfry tower, clocks on three faces, copper spire, arched entrance, two flags | 2+ |
| `fire_station` | Brick hall, hose tower on the right | **B, cream brick**: tower on the left, three panelled square bays, red string course. **C, modern**: concrete with a red fascia, glazed bays that glow warm at night, a red lattice drill tower | B 1+, C 4+ (C falls back to B before era 4) |
| `police_station` | Limestone two-tier block | **Brick precinct**: three storeys, blue hip roof, 8-sided corner turret with a cone, blue lamps at the door | 3+ |
| `hospital` | White podium + glass slab | **Twin slabs**: podium with two ward slabs of different heights, glass skybridge, green roof, helipad on the taller slab, red cross on the lower | 4+ |
| `school` | Gabled block + cupola | **L-plan**: main range plus a tall gym wing (mirrored per lot), schoolyard with a hoop, bell-cote with clock | 2+ |
| `university` | U-quad, dome, clock tower | **Gothic quad**: sandstone, steeper slate roofs, gate tower with lancet window, clock, corner pinnacles and spirelet, grass quad with path and trees | 2+ |
| `academy` (library) | Observatory dome / planetarium | **Era 2–3: reading-room rotunda** on a stepped octagonal drum behind a six-column flat colonnade. **Era 4+: glazed stacks**, a limestone block behind a full-height glass atrium with mullions | 2+ |
| `shrine` (temple) | Domed portico temple | **Pagoda**: three tiers with lacquer columns, flared teal hip roofs, gold finial, glowing sanctuary door, front gate | 2+ |

There are no `library` or `temple` structure types. `academy` is the learning and library building and `shrine` is the faith building, so they carry those designs.

- Identity cues are kept in every design (flags and clocks, red bays, the blue lamp, red cross and helipad, bell, dome, sanctuary glow). Players still recognise the function.
- New helpers live in `civicKit.ts`, because `kit.ts` belongs to another art director: `civicVariant`, `setCivicVariantOverride` (test hook), `ringBand`, `pinnacle`, `blueLamps`, `hoop`, `smallBoat`, `parasol` and `marinaReach`.
- **`ringBand` vs kit `band()`.** `band()` is a solid box, so its hidden top face spans the whole footprint and can land exactly on a cornice or roof plane of the block it wraps. That was the only coplanar failure found while building these designs. `ringBand` emits only the visible skin (four faces plus the ledge ring).
- Small props (blue lamps, hoop, drill-tower braces, HVAC, boat masts and cabins, parasols) are `detail()`. Massing, roofs, towers and spires stay core.
- Light is gated on `lit > 0 && !boarded`. Lamps and signs that must read are `e = 1`. Glazed bays and the atrium use 0.45–0.55.

## 2. Landmarks (`buildings/landmarks.ts`)

- **C1, Grand Central vaults:** glass `#a9c3c8` (was `#93b4c6`), light glazed end lunettes `#cfe0e2` (were dark steel), and five wrought-iron ribs per vault in `#4a5550` at 0.035 wide (were ten steel ribs at 0.024).
- **Floodlights:** the town hall (both designs), Grand Central, the Opera House and all five wonders already call `floodlights()`. The audit found one clash: on Grand Central the two parked taxis stood inside the floodlights on the same row. They now park at ±0.54·hu, between the lamps.

## 3. Marina (`civic.ts` `buildMarina`, `civicKit.ts` `marinaReach`)

A `dock` becomes a marina when all of these hold:
- it touches water;
- it is era 2 or later and at elevation 1 or below;
- within 5 tiles there is at least one home, park or leisure building and no industry (warehouse, factory, cargo seaport, freight depot, power plant, forge, mine, lumber camp, workshop, recycling centre, Titan Foundry).

No showcase tagging was needed. The showcase docks resolve to a marina at (60,67) on the downtown promenade and at (84,60) in the far-shore village, and a working wharf at (72,51) in the container port.

Layout, from land to water:
1. Quay apron and seawall coping, with bollards, railings and lamps.
2. A white clapboard boat club with a blue gable roof, and a timber terrace with two parasols and a club flag.
3. A gangway down to a fixed landing stage on pilings, at the same level as the dock pier.
4. A second gangway down to a floating spine pontoon (grey floats, timber deck) with finger berths: three when two open-water tiles lie ahead, two when only one does.
5. Moored craft in the berths: white sailboats with masts and sail covers, a navy cabin cruiser and a red runabout. The kinds rotate per lot.
6. Pontoon lamps, and a harbour light at the spine end. Both glow only when lit; the harbour light also shows when blockaded.

## 4. Rip-rap, boulders and scree (`terrain3d.ts`)

- **Seawalls (R3):** every seawall edge now gets a continuous two-row rubble toe. Each edge has 7 faceted rocks in `#9b958c` / `#7e786f` / `#aaa398`, half drowned. Before, only about 40% of edges had a few domes. Natural cliff-to-water edges keep a sparse single row on about half of them.
- **Rock primitive:** `emitRock` makes an 18-triangle faceted stone (jittered base ring, twisted shoulder, off-centre crown), so rocks read as split stone, not domes.
- **LOD:** rip-rap rocks go to `solid.lodNear`. Each seawall edge also gets a 2-triangle dark sloped rubble strip in `solid.lodFar`, so the wall foot still reads when zoomed out.
- **Outcrops (T2):** hill and mountain tiles outside the tree groves get outcrops of 2–4 boulders. They use the same grove mask as `vegetation3d`. The chance is 16% on hills and 35% on mountains, plus up to 35% more on steep tiles. The largest stone stays in the core LOD and the rest are near-only. Heights come from `terrainSurfaceHeightAt`, which matches the rendered triangles exactly.
- **Scree:** dry cliffs that drop 0.9 elevation units or more get a fallen rock at their foot on 16% of edges.

## 5. Streams and waterfalls (`terrain3d.ts`)

**Finding:** the showcase coast is low. Every natural shore drops less than one elevation unit into the water. Inland, adjacent natural tiles share corner heights, so there are no wall cliffs between them; the hills step down through terrace risers inside the analytic surface. A literal waterfall off a wall into the sea has nowhere to go.

**What was built:**
- **Scenic streams (up to two).** Steepest descent runs over the tile height grid from a hashed 6% sample of high natural tiles (elevation 2 or more). A path is kept only if it stays on untouched natural land and reaches water. Paths are ranked by height plus the number of terrace risers crossed. The best two, at least 24 tiles apart, are resampled every 0.04 tile on `terrainSurfaceHeightAt` and drawn as:
  - a 0.13-wide blue channel with a light centre line;
  - white cascades (0.15 wide) where a run drops more than 0.9 per unit length, with a foam ring at each cascade foot;
  - a spring pool at the source and foam at the mouth.

  A 0.14-tile sine meander, tapered to zero at both ends, stops straight descents reading as a pipe.

  The showcase gets two streams:
  - from (142,107) to the sea at (145,111), with 14 cascade segments down the terraced bluff;
  - from (89,110) to the lake at (89,115), winding through forest.

  `terrainWaterFeatures(tiles, mesh)` lists them for debugging.
- **Sim waterfalls.** `Tile.hasWaterfall` (set by the sim when a carved river meets high ground) was drawn only by the old 2D renderer. It now draws in 3D as an edge fall: a three-strip sheet standing 0.032–0.066 proud of the cliff strata, a lip, a stream channel above and a foam apron below.

**Picking stays exact.** Nothing changes the heightfield. Streams and falls are geometry laid on, or in front of, the analytic surface that `surfaceViewTileCorners` and `pickTileAtScreen` use. The bughunt picking test is unchanged and passes.

**Cost and caching.** The stream trace costs about 12–18 ms once per map. When `mesh.builtVersion` changes, the kept streams are revalidated instead of retraced: every crossed tile must still be untouched at the same height and the mouth must still be water. That check covers about 100 tiles (about 5 ms including the `hasWaterfall` scan), so an edit elsewhere never causes a whole-map trace.

## 6. Street lamps, shelters and the highway deck (`roads/surfaceRoads.ts`, `roads/elevated.ts`)

- **V1, lamps:**
  - Poles are cast-iron slate `#4b535d`.
  - Heads are small and dark (`#2f343a`), about 0.6x the old glowing slab, over an always-lit warm lens whose sides read from the iso camera.
  - Vintage lamps are now a lantern under a pointed cap, so they read as lanterns, not mushrooms.
  - Highway lamps keep the cool lens and galvanised pole.
- **V1, shelters:** the roof used to float with no posts, and its glowing strip poked out of the roof. Shelters now have four `#5a6470` posts, a slate frame with a glass roof `#9fc4d8`, a route-colour fascia stripe, a glazed back wall and a lit advert panel on the end wall.
- **R2, deck tone:**

  | Part | Before | After |
  |---|---|---|
  | Asphalt | `#4a4c50` | `#55524e` |
  | Ramp asphalt | `#505258` | `#5a5753` |
  | Parapet | `#d9d6cd` | `#cfc8bb` |
  | Parapet shade | `#c3c0b7` | `#bab3a6` |
  | Parapet cap | `#ebe8df` | `#e4ded2` |
  | Fascia | `#b9b5ab` | `#c4bdb0` |
  | Soffit | `#5a5f66` | `#5e5c5a` |
  | Piers | `#a8a39a` | `#aaa499` |
  | Pier caps | `#b7b2a8` | `#bdb6aa` |

  The parapet height stays 0.075, because tunnel approaches (`tunnelsRail.ts`) build the same profile at 0.075 and a taller parapet would step at every portal.

## Numbers (whole 256² showcase map, offline chunk build)

| Item | Count | Triangles |
|---|---|---|
| Rip-rap rocks | 1,472 | about 26.5k (near-only) + 80 far-only |
| Boulders and scree | 2,303 | about 41k (about 15k core, the rest near-only) |
| Streams | 2 | under 2k |
| Terrain `solid` total | | 38.8k core / 53.8k near-only / 80 far-only |

The scene budget (`perfBudget.test.ts`) is about 4.58M near / 1.73M far triangles. The additions are about +1.5% near and under +1% far. No new draw calls or materials. Civic designs stay within about ±15% of the triangles of design A.

## Visual check (headless Chromium, SwiftShader, `captures/ad6/`, local only because `captures/` is git-ignored)

| Shot | Focus | What it shows |
|---|---|---|
| `ad6_hall` | 116,126 | Showcase town hall rolls the belfry design |
| `ad6_fire` | 127,124 | Fire station rolls cream brick B; highway deck reads warm grey with cream parapets |
| `ad6_gc` | 122,124 | Vaults are cool grey-blue with five heavy ribs, no longer saturated yellow |
| `ad6_marina` | 124,131 | Boat club, terrace and parasols, landing stage, pontoon with berthed craft, continuous rip-rap toe |
| `ad6_night` | 118,126 | Lunettes and floodlit facades glow; nothing new lit on dark lots |
| `ad6_stream1` / `ad6_stream2` | 143,109 / 89,112 | The two streams |

`stats3D` at the marina and civic views (zoom 1.6): 450–530k triangles and 67–89 calls, in line with the existing near bookmarks (downtown 454k / 61).

## Tests

`src/__tests__/civicWaterfront.test.ts`:
1. Every civic design × era 1–5 × powered/unpowered × two orientations has: no coplanar overlaps (the exact T5-01 probe), no degenerate triangles, all geometry inside the lot, and zero emission when unlit.
2. Each type's designs produce distinct geometry.
3. A dock among homes becomes a marina with a runabout: overlap-free, non-degenerate and dark when unpowered. A dock beside a warehouse stays a wharf.
4. Showcase terrain has over 200 rip-rap rocks, over 40 boulders and 1–2 streams, with no degenerate triangles and finite picking corners.

**Suite timeouts.** On this 4-core container, the untouched baseline (`HEAD` before this work) already fails `perfBudget.test.ts` by timeout: 573/574, with the test taking 11–17 s against the suite's 15 s default. With one more test file in the run, T5-07 or the Tier-4 whole-showcase build can also tip over. My chunk builds are not slower: all 256 terrain chunks take 1.67 s vs 1.64–1.72 s on the baseline, and buildings and roads are within 10 ms.

The fix was an explicit `60_000` timeout on exactly those three whole-map tests: T5-07, Tier-4 "builds all … chunks of createShowcaseMetropolis()", and `perfBudget` "measures". No assertion changed. My own sweep was also made cheap (19 s down to 0.9 s) by checking bounds once per build instead of calling `expect()` per vertex.

Result: `npx tsc --noEmit && npm run build && npm test` passes with 25 files and 578/578 tests.

## Follow-ups (outside this brief's files)
- **Trees in streams.** `vegetation3d.ts` still places wild trees on tiles a stream crosses (visible on the forest stream). It could skip `terrainWaterFeatures(...).streams` tiles.
- **Tunnel approach asphalt.** `tunnelsRail.ts` uses `#3a3d42`, darker than the elevated deck. That was already true before this change and is slightly more visible now. The owner of that file could switch it to `#55524e`.
- **Kit `lampPost`.** The kit's lamp (`kit.ts`, used on lot plazas) is still a flat cream slab when lit. The V1 treatment above could be mirrored there by the kit owner.
