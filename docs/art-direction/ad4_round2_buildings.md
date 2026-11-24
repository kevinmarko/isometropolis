# AD4 Round 2: Buildings and Transport

Captures reviewed: `captures/final/f1_{downtown,closeup,bridges,coast,night,wide}.png`, `captures/hwy/h1_{clover,rail}.png`. Refs 1-4 and `ad2_buildings_transport.md` re-read. Most AD2 items (material kinds, curtain towers, tunnel portals, suspension bridge, rail vault) have landed. What is left is below, ranked by visual impact. `FLOOR_H` is the floor-height unit in `kit.ts`; 1 tile = 1.0.

## Identified: the two stray blue objects

Both are the same thing: the era>=4 pressurised "water main" branch of `buildAqueduct` in `src/render3d/buildings/industrial.ts` (lines ~513-535). Crops confirm it: a square concrete pier (0.16 wide) topped at `chanY = 0.32` by two 0.12-wide boxes in `#0284c7`.
- Top-centre of `f1_closeup` (~x880,y235): a T-shaped run of pipe on a grey stub, standing on a grass terrace next to the substation.
- `f1_coast` (~x940,y710): an X where a N-S and an E-W run cross (also visible in `f1_bridges` ~x305,y622 and `f1_night` ~x950,y800).

They are intentional (water-pipe tiles), but they should not look like this. Nothing in the refs has a saturated cyan-blue object 3 floors above the ground, and the pier stub reads as a seesaw or sign. See item 2.

## Prioritised fix list

### 1. Too many saturated glass towers, and roofs are still pyramid hats
- **Wrong:** `f1_downtown` shows about 10 sky-blue curtain towers out of about 40 (right-centre, lower-centre and the cluster at x580-760,y420-760). `f1_coast` shows the same ratio. Ref1 has one pale glass tower in a masonry city. Blue panes also tint the brick towers, so the whole scene drifts cool. The tan towers still wear pyramid hips (`f1_closeup` x830,y300; x1000,y470; `f1_downtown` x930,y180).
- **Fix, count:**
  - `kit.ts lotMaterialKind` default branch: glass threshold `0.85` becomes `0.93` (glass about 8%, painted `0.93`-`0.97`, concrete the rest).
  - Classical branch glass `0.92` becomes `0.96`.
  - Glass-style branch: glass `0.5` becomes `0.3`, concrete `0.3-0.5`.
  - `modular.ts buildOfficeTower` line ~507: `r(61) < 0.85` becomes `r(61) < 0.4`.
  - Result: at most about 12% of towers are glass, none adjacent to another glass tower. Cap two per district block by checking neighbour lots.
- **Fix, colour (`kit.ts` lines ~1131-1135):**
  - `GLASS_BASE #6f9cc0` becomes `#86a2b4`.
  - `GLASS_TOP #a9d0e6` becomes `#c3d6e0`.
  - `GLASS_BOT #5580a6` becomes `#667f93`.
  - `GLASS_SPANDREL #3b4a5a` becomes `#3a444d`.
  - `GLASS_MULLION` stays `#cfd6dc`.
  - Keep `tintCol` jitter but drop its saturation: pass `s * 0.8`.
  - `WIN_DAY #3f566c` becomes `#4a5a6a`, `WIN_DAY_ALT #4c6a85` becomes `#56697c`, so brick towers stop reading blue.
  - Sky-reflection gradient: the top 22% should only lighten (up to `#dfe9ee`), never go more saturated.
- **Fix, roofs (`modular.ts` lines 101, 211-213, 259):**
  - Keep `f.hip` only on 2-3 floor rowhouses and on civic buildings.
  - For everything else use a flat roof plus 0.04 parapet plus roof clutter (stair bulkhead 0.07x0.07x0.05, 2-3 HVAC boxes, a water tank on 1 in 3 lots).
  - Mansard (`kit.ts mansard`, slate `#4f5862`) for 25% of brick towers, `decoCrown` for 20% of towers above 9 floors.
  - Green roof on at most 25% of lots (`#6a9a52`).
- **Impact:** highest. This changes the whole palette read of the downtown shots.

### 2. Water-main tile is a bright blue beam on a stump
- **Wrong:** see "Identified" above.
- **Fix (`industrial.ts buildAqueduct`, era>=4 branch):**
  - Drop `chanY` for this branch from `0.32` to `0.06`.
  - Replace the two `f.box(m,...)` runs with round pipes: `f.hcylU` / a matching V-direction cylinder, radius `0.032`, 8 sides, colour galvanised `#8d99a4` (not `#0284c7`).
  - Add flange bands (radius 0.038, length 0.02) in `#5f7380` at each tile edge and the centre.
  - Replace the 0.16 concrete centre pier with a 0.07x0.07 saddle block (`P.concrete[1]`) only where terrain drops more than 0.1 below `chanY`. On flat ground the pipe just lies on the ground, as in a real city.
  - Where two runs cross, add a 0.05 valve box in `#6e7f8c` with a 0.012 teal `#3d8fa6` hand-wheel. A teal accent is fine, a blue arm is not.
  - Isolated water tower (`!anyNS && !anyEW`): tank dome `pipeCol` becomes `#c9d0d6` pale galvanised, and reduce its height so it clears the park trees.
  - Optional: draw the whole tile only when the water overlay or X-Ray is on.
- **File:** `src/render3d/buildings/industrial.ts`. The 1.0-tile pillar plus 0.12-wide beams at `y=0.32` is the cause.

### 3. Low-rise fabric is missing: the city is all 8-16 floor blocks
- **Wrong:** compare `f1_closeup` and `f1_downtown` to ref1. Ref1 mixes 3-5 floor brick or brownstone rows, green-roofed mid-rise and a few towers. Here every lot beyond the park is a 10+ floor block with the same footprint. The skyline is a wall, so the seafront (`f1_coast` x420-800,y380-640) has no step down to the water.
- **Fix:**
  - In `modular.ts` floor calculation, cap floors by distance from the district core: `floors = min(floors, round(4 + 12 * core))`, where `core` is 1 at the centre and 0 at the edge, with a 0.35 random jitter.
  - Force 3-5 floor brownstone or rowhouse (`P.brownstone`, gable allowed) on 30% of non-core residential lots.
  - Footprints: 1x1 lots get a 70% lot-coverage inset instead of the current near-full block. Leave 0.05 side gaps and a 0.06 courtyard tree on 1 in 3.
  - Set-backs: `setbacks` currently needs 9+ floors, so lower it to 7 and raise the probability from 0.4 to 0.55.
- **File:** `buildings/modular.ts` (footprint and floor calculation), `kit.ts` for `lotMaterialKind` input.

### 4. Windows and facades are fine up close but flat at game zoom
- **Wrong:** `f1_downtown` x500-900,y380-560. The brick towers show a regular window grid, but there is no vertical modulation: no piers, no stepped cornices, and a single cream band is the only horizontal break. Ref1's towers have strong vertical piers and double-tier cornices.
- **Fix (`kit.ts windowedBlock` / `windowRows`):**
  - Every 3rd bay gets a 0.016-wide pier in `trim` colour, protruding 0.01.
  - Add a second cornice at 60% height on towers above 9 floors (0.03 out, 0.025 tall, `#e8dcc0`).
  - Ground floor: 1.5x `FLOOR_H`, dark base course `#4a3a30` 0.04 high.
  - Awnings: cycle `P.awnings` on every street-facing shop bay (saturated reds, greens, navy). Currently they barely read.
  - Per-building tint jitter: widen `tintCol` lightness from +/-6% to +/-9%.
  - Add 2 accent brick colours: oxblood `#8a3a2e` and ochre `#b5774a`.
- **Impact:** medium-high. Removes the repeated-stamp look.

### 5. Street furniture and ground-level life are too sparse
- **Wrong:** `f1_closeup` x100-560,y450-640. Roads, crosswalks and sidewalks are correct, but compared with ref2's tree avenue and tram tile the streets are empty: few street trees, no benches or bollards, three cars in view, none with visible shadows or brake lights, no pedestrians at this zoom.
- **Fix (`roads/surfaceRoads.ts` around lines 582-615, `dynamic/traffic.ts`):**
  - Street trees: `emitBroadleafTree` on `tree_avenue` is called once per tile at scale 0.65. Make it two per tile at offsets +/-0.3 along the tile, scale 0.5-0.7 randomised, canopy mix `#4f8a3c / #6aa448 / #3f7c35`.
  - Also plant a tree every other tile on plain `street` sidewalks, sidewalk-side only, scale 0.45.
  - Props: hydrants (0.012 radius, `#c0392b`), bollards, bins `#3d4a52`, 1 bus shelter per 12 road tiles.
  - Cars: raise the target density from about 3 to about 8 per 10 road tiles on `avenue_4lane`, 4 on `street`. Add a 0.012 dark contact shadow quad under each. Palette `#c0392b #e9e4d8 #2f5f9c #3b3f46 #d9a521 #3d8a52`.
  - Sidewalk: darken the curb line to `#8f8a80` (0.012 wide) so lanes separate from walks.

### 6. Elevated highway reads as one flat grey slab with no supports visible
- **Wrong:** `h1_clover` x100-840,y280-620 and `f1_bridges` x400-880,y330-560. The deck is a uniform dark grey, with no underside shadow and no visible piers in most views (ref3 shows pier rows every ~1 tile with cap beams). Ramp loops are good in shape but tiny and flat-coloured, with no gore island of lawn.
- **Fix (`roads/elevated.ts`):**
  - Make the underside lighter, `#6b7078` against a deck top of `#3a3d42`, so a light soffit line shows on every edge.
  - Hammerhead bents (the code exists at ~line 476) every 1.0 tile, not every 2-3: columns radius 0.08, cap `0.28x0.07x0.14` in `#a8a39a`.
  - Barrier: jersey barrier `#c9c6bd`, 0.025 high, on both edges. It is currently dark and merges with the deck.
  - Add a solid yellow median line (`#e2b23a`, 0.014) on the main deck, dashes white `0.10/0.10`.
  - Loop ramps: raise the radius of the cloverleaf loops by about 25% and fill each loop centre with a lawn pad `#7fb55a` plus 3 pines.
  - Expansion joint rib every 0.5 tile: a 0.008 darker strip across the deck.

### 7. Bridges: suspension is good, the steel arch is too dark and thin
- **Wrong:** `f1_bridges` x940-1180,y560-640. The arch bridge reads as a near-black thin truss against the water, where ref3's arch is a pale silver-blue, bold and clearly the second landmark. The cargo ship in `f1_bridges` (~x1150,y595) is tiny and has no wake.
- **Fix (`roads/bridges.ts` `emitSteelTrussTile`, ~line 311-345 and ~666):**
  - Chords `#8e9aa8` (currently reads about `#3d4650`), chord thickness 0.035, rise 18% of span.
  - Diagonal members `#a8b3bf` at 0.014.
  - Stone abutments `#bfb8a8` where the deck meets land.
  - Ships (`dynamic/models.ts`, `dynamic/wakes.ts`): scale cargo and ferry hulls 1.4x, and make wakes 2x longer and brighter (`#eaf6f8`, opacity 0.7) so boats read in `f1_coast` and `f1_wide`, as in ref1.
- **Keep:** the red suspension bridge.

### 8. Night: windows are bright but blue-black facades and uniform warm grid
- **Wrong:** `f1_night` x600-1100,y200-700. The windows are dense and warm, which is good, but the buildings are near-black navy with an identical lit-window pattern, so towers merge into a texture. Ref4 has distinct lit floors and a few cool-white offices.
- **Fix (`kit.ts windowRows`, `LIT_PAL` ~line 475):**
  - Lit fraction per building type: office 55%, residential 35%, clustered per floor (a floor is on or off with 70% coherence) rather than independent panes.
  - Fully light 1-2 whole floors per tower.
  - Give the facade a night wall tint `shade(wall, 0.4)` mixed 20% toward `#2b3a55` so brick still shows its hue.
  - Rooftop beacon: `#ff5a3c`, emissive 1.0, on every tower above 12 floors.
  - Shopfronts at ground level `#ffd890`, emissive 1.0.
  - Landmarks (City Hall, Grand Central) get 2 ground uplights, each a 0.05 emissive box in `#ffe6b0` at the base of the facade.

## Three things that already work (must not regress)
1. **The red suspension bridge** (`f1_bridges`, `f1_wide`). Orange-red towers, correct catenary, good scale against the water. It matches ref3 and is the strongest landmark in the scene. Do not touch `emitSuspensionTile`.
2. **Tunnel portals and cloverleaf geometry** (`h1_clover`). The arched stone portals into the hill and the loop ramps are legible and match ref3's layout. Item 6 changes colour and supports only, not geometry.
3. **Grand Central and the City Hall plaza** (`f1_closeup` x580-700,y540-640; `f1_downtown` x630-800,y620-720). The vaulted station and teal-domed hall give civic hierarchy and a strong green-and-gold accent against the red brick. Keep the dome colour (note: the `#38bdf8` era>=5 dome in `civic.ts` line 79 would break this, so do not let it apply).

## Quick wins
Items 1 (colour and probability constants) and 2 (pipe tile) are number edits in `kit.ts`, `modular.ts` and `industrial.ts`. They remove the two oddest visuals and about two thirds of the blue.
