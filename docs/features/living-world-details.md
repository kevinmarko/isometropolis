# Living World 3D Details (Kinetic Infrastructure, Spaceport & Attractions, Street Micro-Life)

Real-time 60 FPS animated living-city details wired into `DynamicLayer3D` (`src/render3d/dynamic3d.ts`) and chunk shader cloth animation (`ChunkBatches.flag`), following the project's instanced/merged-batch discipline, strict dark-lot gating (`aInstLit = 0` when unpowered/boarded), zero coplanar overlaps, and zero draw calls when idle or culled (`cullR <= 0`).

## 1. Kinetic City Infrastructure (`src/render3d/dynamic/kineticInfra.ts`, `ChunkBatches.flag`)
- **Wind Turbines (`wind_turbine`) & Era-3 Farm Windmills (`farm`)**:
  - Static blades/sails removed from `utilityPlants.ts` (`buildWindTurbine`) and `industrial.ts` (`buildFarm`), preserving towers, nacelles, caps, shafts, and far-LOD aviation beacons.
  - `KineticInfra3D` spins 3-blade tapered fiberglass airfoil rotors with red safety tips in the true `v-y` plane facing `+u` (fixing the old static plane), dynamically speed-scaled by nearby `state.weather` rain/storm/tornado cells; derelict/damaged/burning turbines freeze with a broken 2-blade rotor.
  - Era-3 farm windmills (`tileStyleEra === 3`, `hash01(tx, ty, 402) >= 0.6`, `variant === 1`) spin 4-arm wooden lattice + canvas sail wheels around `+v`.
- **Port & Foundry Cranes (`cargo_seaport`, `quay`, `titan_foundry`)**:
  - Static trolleys/hoists/containers/ladles removed from `heroKit.ts`, `archetypes.ts`, and `wonders.ts`.
  - Twin `cargo_seaport` ship-to-shore cranes and port-district `quay` harbour cranes run staggered 4-phase cargo pick / hoist / traverse / lower container cycles (clearing portal beams and freezing empty when boarded/blockaded/unpowered).
  - `titan_foundry` overhead bridge crane traverses `u ∈ [-0.98, +0.98]`, lowering and tilting a glowing molten-iron pouring ladle over the central casting trough (`aInstLit`-gated).
- **Smooth-Lifting Bascule Drawbridges (`drawbridge`, `bridgeKind === 'drawbridge'`)**:
  - `ChunkBuildContext.dynamicDrawbridgeLeaves` (enabled in live `renderer3d.ts`, omitted in standalone static tests like `T5-03`) delegates bascule leaf rendering on leaf tiles (`leafSides.length > 0`) to `KineticInfra3D` while retaining static piers, masonry towers, canal walls, and non-leaf approach spans.
  - Two-stage maritime interlock sequence (`0.00 → 0.25`: red/white striped warning barrier gates swing `88° → 0°` with alternating powered red flashers; `0.25 → 1.00`: twin solid steel-soffit + asphalt bascule leaves lift `0° → 52°`; reverses leaves-first, then gates-up).
  - Walkers and villagers wait short of the leaves while the bridge is up and cross once it is fully down; anyone already on a leaf hurries off.
- **Animated Fountains & Wind-Fluttering Civ Flags**:
  - Parabolic arcing water jets, dancing central water crowns, and expanding basin ripple rings across park, plaza, civic, landmark, market, and resort fountains (soft aqua night uplight when lit; shut off during freezing snowy winters or on unpowered/boarded lots).
  - Optional `ChunkBatches.flag` + `getFlagMaterial()` (`materials3d.ts`, near-LOD tagged via `tagLod(..., 'near')`) animates all 44+ `flagPole()` pennants in the vertex shader (`aEmis` stores hoist-to-fly `[0..1]`, zero emissive glow, zero CPU cost per frame, transparent fallback to `f.b.s` in tests without `flag`).

## 2. Living Landmarks, Spaceport & Attractions (`src/render3d/dynamic/landmarksAnim.ts`)
- **Periodic Spaceport Orbital Launches (`spaceport`)**:
  - Static rocket, SRBs, swing umbilical arm, and Mission Control dish bowl removed from `landmarks.ts` (`buildSpaceport`).
  - Full deterministic 42-second launch cycle per operating spaceport: standby with LOX cryo vapor → countdown strobes & 75° umbilical retraction → blazing main-engine ignition with rocket tremble, blast-trench exhaust smoke plumes, and warm orange pad flash → accelerating liftoff & gravity-turn ascent with SRB booster separation & tumble sparks → cooldown and next-rocket rollout, plus actively tracking Mission Control dish. Unpowered/boarded lots stay silent and unlit on the pad.
- **Living Zoo (`zoo`, 4×4)**:
  - Static NW Savanna giraffes & elephants removed from `parksAndAttractions.ts` (`buildZoo`).
  - 21 multi-part articulated animals strictly bounded across all 4 lot rotations: 3 neck-dipping Giraffes, 2 ear-flapping/trunk-swaying Elephants & 3 striped trotting Zebras (NW Savanna), 2 prowling Lions + waterfall mist (NE Pride Rock Canyon), 5 porpoising Penguins + splash wakes (SW Glacier Lagoon), and 6 flapping colorful Tropical Macaws orbiting the SE Victorian Aviary dome.
- **Water Park Living FX (`water_park`, 4×4)**:
  - Complements `ThemeParkRides3D`'s existing lazy river tubes, tipping bucket, and open-slide riders with 3 rolling foamy wave-pool surf crests, neon tandem rafts emerging from enclosed Slide 1 & Slide 3 into frothy splashdowns (+ Slide 2 bursts), volcano waterfall mist, and lit-gated summit Tiki Brazier flames & embers.
- **Airdock & Era ≥ 4 Hospital Rooftops (`airdock`, `hospital`)**:
  - Spinning ASR surveillance radar bar, pulsing ATC & mooring mast aviation strobes, and apron windsock on `airdock`.
  - Exact Era ≥ 4 Hospital variant resolution (`standard`, `twin_slab`, `cross_wards`, skipping Era < 4 and `sun_terrace_hospital`) with animated striped windsocks (static rigid sock box removed from `civic.ts:propWindsock`, steel pole kept), spinning rooftop comms/weather radar dish, and dusk/night pulsing green/amber helipad approach beacons.

## 3. Street-Level Micro-Life (`src/render3d/roads/surfaceRoads.ts`, `src/render3d/dynamic/streetLife.ts`)
- **Live Red / Yellow / Green Intersection Traffic Signals**:
  - `surfaceRoads.ts` exports `getIntersectionSignalLayout(tiles, tx, ty)` and emits ultra-low-poly `nearOnly(batches.metal)` cantilever poles + dark housings (60 tris/intersection, zero far-LOD cost, zero static emissives, zero coplanar overlaps across all 7 paved road styles, toll booths, sloped hills, and subway corners).
  - `StreetLife3D` renders crisp unlit R/Y/G signal lenses (`dyn-traffic-signals`, 1 draw call, never crowding `LightDotPool`) synced 100% to `isTrafficAxisGreen` (`8.4 s` cycle with realistic yellow warning and brief all-red clearance), strictly power-gated (`t.powered !== false`).
- **Seasonal Snowplows & Street Sweepers**:
  - Snowy Winter (`isSnowyWinterNow(state)`): yellow municipal **Snowplow Trucks** with angled front blades, salt hoppers, pulsing amber strobes, night lamps, red-signal/open-drawbridge stops, and billowing white rooster-tail snow spray arcing off the curb tip.
  - Non-Snowy Seasons (`!isSnowyWinterNow(state)`): white-and-teal **Street Sweepers** with vertex-shader-spinning twin front rotary gutter brushes, pulsing amber lightbars, and subtle curb mist spray.
- **Animated Road-Repair & Utility Crews (`!isSnowyWinterNow(state)`)**:
  - Active on potholed roads (`roadCondition < 60`) and urban arterials (`>= 15` paved road tiles, leaving isolated straight-road tests untouched). Uses dedicated `StreetLife3D` pools (never touching `ARCHETYPE_IDS = 83` or `dynamic-worker`): curb-parked yellow utility truck with flashing rear arrow-board, tapered orange cones, striped hazard barricade, and 2 animated hard-hat jackhammer workers with dust chips.

## Tests
- `src/__tests__/kineticInfra.test.ts` (12 tests)
- `src/__tests__/landmarksAnim.test.ts` (6 test suites)
- `src/__tests__/streetLife.test.ts` (12 tests)

## Art-Director Review & Visual Polish (2026-12-09)
Three independent Art Directors (`AD-Kinetic`, `AD-Landmarks`, `AD-StreetNight`) reviewed 10 `1440×900` Metal WebGL2 captures (canonical `wide`, `downtown`, `night` bookmarks plus tight close-ups) against `.claude/skills/art-review/SKILL.md` and `docs/art-direction/ad_round3_review.md`. All 17 P0/P1 findings were fixed and verified via side-by-side Before | After captures:
- **Kinetic Infrastructure (`AD-Kinetic`):** Nudged drawbridge towers (`±0.46`) + flush abutment aprons + dedicated 1:1 long-span leaf pool (eliminating tower clipping & `2.17×` dash stretch) + X-braced underside steel truss + matte/metal material split; widened crane hoist cables (`r = 0.0058`); shifted Titan Foundry crane over the trough mouth (`gv = 0.96`) with trunnion cable attachment & glowing molten pour stream; lowered Cargo Seaport rear portal tie beam & rotated quay crane spreaders/containers 90° (eliminating `6.2×` squash & rail wagon clipping); moved fountain uplights out of the 7 Hz neon flicker band (`e = 1 → 2.42`), calmed night aqua glow (`1.45 → 0.58`), raised ripples above `town_square` water disks (`+0.033`), widened daytime droplets, and added `farLod` droplet culling; extended farm windmill hub clearance (`+0.016`); widened bright wind turbine blades with vivid crimson safety tips; enlarged fluttering flags `1.55×` with brass finials & stronger fold shading.
- **Landmarks & Attractions (`AD-Landmarks`):** Reshaped Water Park waves into curved, multi-scalloped, edge-feathered moonlit surf ribbons; tamed Spaceport night ignition bloom, clamped flames above pad with dense billowing blast-trench smoke, dimmed unlit smoke via `uNight`, thickened/reversed umbilical arm (`+78°`), enlarged Mission Control/Hospital radar dishes, and added VAB night framing; seated Airdock ATC radar flush clear of an offset side mast, moved ATC cab glass to steady `e = 2.65`, and added apron/obstruction night markers; replaced sub-pixel/far-LOD static hospital windsock poles with guaranteed-aligned `1.5×` dynamic poles; upgraded Hospital helipads to 8-point emerald ICAO rings + steady night `'H'`/Red Crosses (`e = 2.52`); moved volcano waterfall mist clear of the footbridge, softened summit brazier flames, illuminated the Zoo Victorian Aviary glass dome at night (`e = 3.22`), and boosted scale/contrast/paths across all 6 Zoo species.
- **Street Micro-Life (`AD-StreetNight`):** Threaded `farBldg` as `farLod` into `DynamicLayer3D` → `StreetLife3D` (eliminating all wide-zoom floating traffic signal dots at `zoom 0.55`); calibrated traffic signal lenses for ACES pure ruby/amber/emerald chromaticity with night jewel halos; lifted signal poles (`#626e7c`) and moved housings to municipal signal-yellow `#d9a426` (`nearOnly(solid)`) with extended cantilever reach; scaled Street Sweepers `1.30×` in bold teal/yellow livery with outboard spinning brushes on primary boulevards; scaled Winter Snowplows `1.22×` with 8-puff vertically shaded rooster-tail snow spray; ensured road-repair crews stay strictly clear of live driving lanes with `1.22×` trucks, `1.45×` cones, two-sided glowing arrow-boards, and saw-cut asphalt patches.
