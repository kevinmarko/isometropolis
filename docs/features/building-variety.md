# Building variety (AD5)

Everyday buildings (houses, townhouses, apartments, shops, offices, the port) now come in more forms, roofs and colourways, so a street of one building type stops looking repeated. The district identities are kept: a terracotta old town, a glass financial core and a corrugated-and-brick port. The art direction is in `docs/art-direction/ad5_building_variety.md`.

## What was added

### Kit helpers (`src/render3d/buildings/kit.ts`)
| Helper | What it draws | LOD |
|---|---|---|
| `shopfrontUnits()` / `BlockStyle.shopUnits` | Splits a ground-floor shopfront into units. Each unit gets its own fascia colour (`SHOPFRONTS`: bottle green, oxblood, navy, mustard, teal, cream, black, plum), glass tint and awning, plain or striped (`AWNINGS_X`). Lit units get a lettering strip with `e = 0.95`. | Fascias, glass and awnings are core. Unit pilasters are `detail()`. |
| `stripedAwning()` | An awning made of alternating fabric stripes. | core |
| `bayStack()` | A canted three-face bay-window stack with a cap and windows on every face. | Body and windows are core. String courses are `detail()`. |
| `balconyRow()` | Either wrought-iron balconies (`iron`) or slab balconies with coloured panels. | Iron is `detail()`. Panels are core, because they carry the façade colour. |
| `cornerTurret()` | An octagonal corner turret with window rings and a conical or domed cap. | Core. The finial is `detail()`. |
| `arcadeFront()` | A ground-floor arcade (portici): piers, lintel and walkway slab. | Core. The soffit recesses are `detail()`. |
| `roofDeck()` | A timber roof terrace with a planter strip, parasols and shrubs. | Deck and planter strip are core. Parasols and shrubs are `detail()`. |
| `streetSides()` / `cornerSide()` | The local sides that face a street, and corner detection. | n/a |
| `PASTEL_ROW` | Pastel colours for painted terrace rows. | n/a |

### Variants in existing builders (`modular.ts`)
- **House**: three new types next to the porch house.
  - `jettiedHouse`: a half-timbered house whose upper storey overhangs the street, with a street-facing gable. Used in the old town and early eras.
  - `crossGableHouse`: an L-plan cottage with a gabled wing facing the street, a bay window and a corner porch.
  - `foursquareHouse`: a two-storey hipped house with a bay stack, an attached gabled garage and a driveway with a car.
  - Doors are painted from `DOORS`.
- **Townhouse**:
  - Each unit picks its own roof: flat with a parapet, a street-facing gable or clipped gable, a mansard or a roof deck. Classical units choose between a mansard and a flat roof with balconies. The old town keeps terracotta gables only, but now mixes in some side gables.
  - 30% of rows are painted pastel rows.
  - Units get canted bay stacks or iron balconies.
  - The end unit on a street corner becomes a corner shop with shopfront units.
  - Mansards now sit on the parapet coping. They used to float 0.024 above it.
- **Apartment**: masonry and old-town shop floors use per-unit shopfronts. Modern concrete and painted blocks get stacked balconies with coloured panels.

### New archetypes (`archetypes.ts`)
| Builder | Look | Routed from (`registry.ts`) |
|---|---|---|
| `buildParisianBlock` | A limestone mid-rise with shopfront units, iron balconies on the 2nd and top floors, and a zinc mansard with dormers and paired chimneys. Corner lots get a domed corner turret. | `apartment`: era 3 or later, not glass or pantheon, density ≤ 2, `coreFactor < 0.55`. 25% of mid-block lots, 25% of corner lots. |
| `buildMixedUse` | A 3–5-storey shop-house: shopfront units, a bay window, and a mansard, hip roof or roof deck. Corner lots get a turret with a conical copper or slate cap. In the old town it has an arcade (portici) and a terracotta hip roof instead. | `emporium`: outside the core, density ≤ 2, 70% of corner lots and 40% of others. `apartment`: 12% of mid-block lots, 25% of corner lots, and 35% of corner lots in the old town. `tavern`: 40% in the old town. |
| `buildMidRiseOffice` | A 5–9-storey office: pilotis over a glazed lobby, ribbon windows between concrete or terracotta spandrels, brise-soleil fins, a set-back plant room and a part green roof. | `office_tower`: outside the financial core, density ≤ 2, `coreFactor < 0.4`, 50%. |
| `buildPodiumTower` | A limestone podium with an arcade, then a curtain-wall tower in 2–3 stepped setbacks with planted terraces. | `office_tower` in the financial core: 30% of the glass-office share. |
| `buildEmptyLot` | See "Empty lots" below. | `buildings3d.ts` for any zoned tile with `structure === 'none'`. |

### Round 2: more homes, shops and offices
**Houses** (`modular.ts`). `buildHouse` now chooses between 6 suburban types and 3 modern types:
- `bungalowHouse`: a wide single-storey house with a low hip roof, a full-width porch on posts, and a carport with a car.
- `mediterraneanHouse` (classical style): white stucco, a terracotta hip roof, three dark arches across the ground-floor loggia, and a belvedere tower at a back corner.
- `duplexHouse`: a semi-detached pair. The two halves have different colours, share one roof, have their doors side by side at the party wall, and have bay windows at the outer ends.
- `boxStackHouse` (modern): a white render ground box under a timber-clad upper box that is shifted across and cantilevered toward the street, with full-height glazing and a driveway.
- `shedRoofHouse` (modern): one steep mono-pitch roof in dark standing-seam metal, a tall back wall and a glazed street front.
- Townhouse palettes (brownstone/brick versus a pastel row) are now chosen per 3x3-tile block instead of per lot, so neighbouring lots along a street match.

**Shops** (`archetypes.ts`):
- `buildShopRow`: a high-street parade of narrow independent shop buildings on one lot. Each has its own wall colour, its own height (2–3 floors), shopfront units, and a flat parapet, street gable or mansard roof. On a corner, the end unit's shopfront returns round the side.
- `buildCornerCafe`: a café or pub. The ground floor is glazed tile with a sign band and lit lettering (`e = 0.95`) on the street and corner faces. Brick or stucco flats sit above under a hip or flat roof. It has striped awnings and a pavement terrace with planters, tables and parasols.

**Offices** (`archetypes.ts`):
- `buildStreamlineOffice`: Streamline Moderne. A rounded street corner (a 16-sided drum quarter) with ribbon windows wrapping round it, three accent "speed stripes", a vertical name fin with a neon edge (`e = 0.95`) and a plant room.
- `buildFinOffice`: a contemporary office. A glass box behind vertical terracotta, sage or cream ceramic fins on all faces, a double-height stone lobby, a recessed glass top floor and a roof garden. The fins are near-only boxes. For the far LOD they become cheap front quads, so the striped look survives zooming out.

**Routing** (`registry.ts`):

| Lot | Choices |
|---|---|
| `office_tower` outside the financial core (density ≤ 2, `coreFactor < 0.4`), 60% of lots | 40% `buildMidRiseOffice`, 30% `buildStreamlineOffice`, 30% `buildFinOffice` |
| `office_tower` in the financial core | 30% `buildPodiumTower`, 12% `buildFinOffice`, otherwise curtain-wall glass |
| `emporium` (era 3 or later, density ≤ 2, not in the core), corner lots | 45% `buildMixedUse`, 25% `buildShopRow` |
| `emporium`, mid-block lots | 25% `buildMixedUse`, 30% `buildShopRow` |
| `tavern` outside the old town and the core (1x1 lot, era 3 or later) | 50% `buildCornerCafe` |

| Round 2 builder | Near tris | Far tris |
|---|---|---|
| shopRow | 575 | 348 |
| cornerCafe | 748 | 415 |
| streamline | 1036 | 492 |
| finOffice | 1479 | 410 |

With round 2 included, whole-map `perfBudget` triangles are **4,588.5k near / 1,732.5k far**. `main` is 4,583.7k / 1,732.8k, so near is +0.1% and far is unchanged.

### Round 3: civic and landmark designs (`civicVariants.ts`)
These are alternative designs for civic and landmark types that the AD6 civic pass does not vary. AD6 (kevinmarko/isometropolis#5) covers the town hall, hospital, school, university, academy, fire station, police station and shrine in `civic.ts`. The new designs live in a separate file, `civicVariants.ts`, and `registry.ts` routes lots to them with a stable per-lot hash, so neither `civic.ts` nor `landmarks.ts` changes and PR #5 merges without conflicts. Each type keeps its original design on about half its lots, so different cities get different landmarks. The modern designs need era 4 or later.

| Type | Original design | New alternative | Near / far tris |
|---|---|---|---|
| `stadium` (2x2) | oval athletics bowl | **Football ground**: striped pitch with markings and goals; four separate raked stands in the realm colour (`lot.civCol`); white cantilever roofs with team-colour fascias on the long stands; brick outer facade with arched entrances; scoreboard lit at night; four corner floodlight pylons (`e = 1`) | 856 / 414 |
| `opera_house` (2x2) | sail-shell opera | **Beaux-Arts opera palace**: limestone block with piers and cornice, a 7-bay arcaded loggia over three steps, an attic with a gilded statue group, a copper auditorium dome, a fly tower with a copper gable, and gilded corner statues | 1122 / 716 |
| `botanical_dome` (2x2) | Victorian crystal palace | **Geodesic biomes**: three overlapping faceted pale domes on concrete ring walls with grey meridian ribs (near-only), a timber visitor centre with a sedum roof, a pond and planting | 848 / 498 |
| `mayors_manor` | classical manor | **Tudor-revival manor**: brick range with a steep roof, two cross-gabled wings with half-timbered gables, a gabled porch with lanterns that stay lit (`e = 1`), a bay window, tall chimney stacks, and a forecourt with topiary | 741 / 413 |
| `metro_station` (era 4+) | Art Nouveau stair | **Modern glass pavilion**: frameless glass box under a thin cantilevered white roof; an "M" totem lit at night (`e = 0.95`); bike racks, bench and trees | 250 / 80 |
| `transit_depot` (era 4+) | brick barrel-vault depot | **Bus garage**: brick shed with a sawtooth north-light roof and roller doors, buses in the realm colour, and a fuel canopy with a lit fascia | 192 / 150 |
| `amphitheater` (era 4+) | Roman stone tiers | **Bandshell**: a double-sided quarter-sphere shell, warm-lit inside at night (`e = 0.9`), over a timber stage; semicircular grass terraces with stone risers; light masts | 571 / 480 |

With round 3 included, whole-map `perfBudget` triangles are 4,586.9k near and 1,730.2k far (`main` is 4,583.7k / 1,732.8k). The new `buildingVariety` civic test checks each design for coplanar overlaps, degenerate triangles, staying inside the lot (±0.02), not dipping below ground (≥ −0.005), zero emissive when unlit or abandoned, and at least `e = 0.9` when powered.

A note on the visual check: the first biome capture rendered dark grey. That happened because I had placed the lot away from any road, so the sim marked it abandoned and it rendered in weathered colours. That is correct behaviour. Placed beside a road, the domes render pale as intended.

### Round 4: more homes, shops and offices, and the first villa and market variants
Every new design is routed per lot by a stable hash, so a street mixes them, and each takes a share that used to fall through to the original design. All existing designs keep their share.

**Homes** (`modular.ts`, picked inside `buildHouse` / `buildTownhouse`):

| Design | Where | What makes it read |
|---|---|---|
| **Queen Anne Victorian** | suburban houses (era 3–4), ~9% of non-classical lots and ~7% of classical ones | polychrome paint (sage, rose, mustard, slate blue, lavender) with a contrasting trim; a two-storey body under a steep slate hip; a projecting front gable bay with an accent-coloured gable and fish-scale bands; an octagonal corner turret with a witch's-hat cone; a spindle porch with a small pediment over the steps |
| **Dutch-colonial gambrel** | suburban houses, ~7% of non-classical lots | a new `gambrelRoof` kit helper (steep lower slopes, shallow upper slopes, wall-coloured pentagon gables); a full-width shed dormer on the front lower slope; a pedimented door hood; an outside brick end chimney; a glazed sunroom wing. Barn red, grey-blue, cream and sage clapboard |
| **A-frame cabin** | modern houses (glass style or era 5), ~17% | a steep two-slope roof down to a stone base, a fully glazed street gable in a timber frame that glows at night, a deck with a rail, a stove pipe and a woodpile |
| **Crow-stepped gables** | brick townhouse rows and the port fringe: about half of the street-gable units | a new `steppedGable` kit helper: four or five brick tiers that each rise clear of the roof slope, with stone copings, a finial and a hoist beam. Brick streets now get a Low Countries canal-house skyline |

**Villas** (`archetypes.ts`). This is the first time `villa` is routed; until now every villa used the one U-plan builder. Old-town villas keep it.
- **Prairie-school villa** (non-old-town villas: ~58% in era 3, ~28% from era 4 once the Modernist villa takes its share): a long, low composition, with a two-storey centre and single-storey wings under very shallow hips with deep eaves. It has continuous stone sill bands, ribbon casements, one broad chimney mass, and a raised terrace with planter urns and a clipped hedge. The roofs are mostly slate or green.
- **Modernist villa** (era 4+, ~30%): a white upper box with one continuous ribbon window on slim round pilotis over a recessed dark-glazed ground floor. It has a curved solarium screen and a timber roof terrace, an external ramp to the roof, a garden pool (new `gardenPool` helper; its underwater light is `e = 0.9` when powered, off otherwise) and a gravel forecourt.

**Shops** (`archetypes.ts`):
- **Chrome diner** (`tavern`, era 4+, 1x1, ~25%): a stainless "railcar" body with rounded ends and a barrel monitor roof, a coloured enamel stripe, warm wrap-round windows and a vestibule. It has a neon roof edge, a roof sign and a kerbside pole sign (all `e = 0.95`, so they stay lit all night) and a small car park with bay lines and cars. It takes part of the corner-café share in era 4+.
- **Strip mall** (`emporium`, era 4+, on the suburban edge only: `coreFactor < 0.35`): one storey of independent shop units (reusing `shopfrontUnits`) behind a continuous canopy on posts, with a raised sign parapet. A car park sits out front with bay lines, cars, light poles and a trolley corral, and a pylon sign whose three tenant panels stay lit (`e = 0.95`).
- **Iron-and-glass market hall** (`market`, eras 2–4, ~40%, never in the financial core). This is the first time `market` is routed. It has brick side walls with tall warm windows and a glazed iron barrel vault (glass batch) with iron ribs, half of them near-only, plus a ridge lantern. The street gable is a semicircular brick wall carrying the vault's profile, with a stone coping, a fan (lunette) window with iron spokes that glows warm at night (`e = 0.9`), a clock, an arched entrance and two arched windows. Striped stalls spill onto the forecourt.

**Offices** (`archetypes.ts`). Low and medium density outside the core now draws from six designs instead of three, and on 75% of eligible lots instead of 60%. The split is mid-rise ribbon 20%, Streamline 15%, terracotta fins 15%, **Art Deco 20%**, **Brutalist 15%** (era 4+; otherwise Chicago) and **Chicago 15%**.
- **Art Deco setback office** (6–10 storeys): cream terracotta with continuous vertical piers and dark metal spandrels, two wedding-cake setbacks, and the kit's stepped `decoCrown` with a gold finial. The crown corners are floodlit (`e = 0.95`). The tall lobby has a bronze surround, a stepped bronze canopy and a chevron frieze above the shopfronts.
- **Brutalist office** (5–9 storeys, era 4+): dark board-marked concrete in three bands, each cantilevering further out than the one below (an inverted ziggurat; the top band oversails the bottom by 0.1 per side), with a down-facing soffit so the overhang reads solid. It has deep-set dark windows, a projecting floor ledge on every storey, a dark lobby behind three massive piers, and two windowless stair cores on the side ends that rise past the roof.
- **Chicago-school office** (6–8 storeys): a two-storey stone base with shop units, a brick shaft of wide three-part windows between piers with two projecting copper-capped oriel bays, and an attic storey under a heavy bracketed cornice. It has a rooftop water tank, and on a party wall that faces no street, a faded painted advertisement (a "ghost sign": a darkened panel with three bands of faded lettering).

#### Bugs the new test caught (and why the fixes are shaped the way they are)
The round-4 test runs the same coplanar probe as T5-01 over every new design. It flagged four real z-fights before anything shipped:
1. **Diner:** the enamel stripe boxes ended exactly on the body box's end planes. Both are inside the round end caps, so you'd never see it, but the GPU would still fight over those pixels at grazing angles. Fix: inset the stripe ends 2 mm.
2. **A-frame:** its gravel path ran over the front walkway that `buildHouse` lays for every house (both are flat tops at nearly the same height). Fix: the path stops where the walkway starts.
3. **Strip mall / Art Deco:** the sign parapet and the bronze entrance surround sat exactly on the plane of trim that `windowedBlock` already draws (the parapet face at `v1 + 0.004` and the stall riser at `v1 + 0.006`). Fix: bring them forward to `v1 + 0.012` and `v1 + 0.014`.
4. **Chicago ghost sign:** on blind party walls, each stacked `windowedBlock` adds a base course only 2 mm proud of the wall, exactly where the sign panel sat. Fix: the panel at 5 mm and the lettering at 8 mm.

The general lesson: anything you add in front of a `windowedBlock` face needs an offset that is not 0.002, 0.004 or 0.006. Those are taken by its plinth, parapet and shop trim.

### Round 5: industrial and port designs (`industrialVariants.ts`)
Before this round, every factory before era 4 was the same brick sawtooth foundry, every workshop was one shed, and a port quay was a leisure promenade even in a working harbour. The new designs live in their own file, `industrialVariants.ts`, so `industrial.ts` keeps its base builders (only `isOpenWaterSide` and `mooredBoat` became exports). `registry.ts` routes lots to them with the same stable per-lot roll (`lot.r(402)`) as the earlier rounds, and every type keeps its original design on a share of its lots.

| Type | When it is picked | New design | Near tris (1x1 / 2x2) | Base design (1x1 / 2x2) |
|---|---|---|---|---|
| `factory` | era 2–3, 40% | **Brick textile mill**: 4–6 storeys of small windows with floor bands, a stair tower with a clock (lit at night) and a pyramid roof on the street face, a shallow hipped slate roof, a gabled engine house, a tall round chimney that smokes unless the mill is derelict, bales and a lorry in the yard | 967 / 1423 | 930 / 1162 |
| `factory` | era 3, a further 30%; era 4, 35% | **Concrete daylight factory**: an exposed frame of piers and spandrels with every bay filled by steel-sash glazing, a glazed roof monitor, a rooftop water tank, a name board on the parapet whose letters glow at night (`e = 0.95`), loading doors under a canopy on half of the ground floor | 658 / 1118 | |
| `warehouse` | inland, era 4+, 35% (before the loft conversion) | **Distribution centre**: a low box in two-tone cladding with a brand stripe, a row of dock doors with seals (trailers backed into about half), a glazed two-storey office pod, a lit brand logo (`e = 0.95`), roof lights, a floodlight mast (`e = 1`) | ~650 / ~1350 | 384 / 580 |
| `warehouse` | port or port fringe, era 2–3, 50% | **Bonded dock warehouse** (after Liverpool's Albert Dock): brick upper floors carried on squat cast-iron Doric columns over the quay apron, arched doors in the recessed ground storey, a central stack of loophole doors under a hoist jib, a low hipped roof, gas lanterns on the end piers (`e = 1`), a rail line and bollards on the apron | 1117 / 1938 | |
| `warehouse` | port, era 4+, 30% (before the corrugated shed) | **Tank farm**: white storage tanks with cone roofs and company bands inside a concrete bund wall (2 on a 1x1 lot, about 6 bigger ones on a 2x2), ladder cages, a pipe rack to a covered tanker loading gantry, a control hut, two floodlight masts | 616 / 1148 | |
| `workshop` | era 3+, not old town, 35% | **Quonset hut workshop**: corrugated half-cylinder huts on a concrete kerb with painted or timber end walls and sliding doors; one hut gets a lean-to bay with a car on blocks, a big lot gets two huts; a sign board whose lamp stays lit | 421 / 732 | 534 / 603 |
| `granary` | era 2–4, 45% | **Maltings**: a long low brick block of malting floors with small shuttered windows, a timber hoist lucam breaking the eaves, and one or two square kilns with steep pyramid roofs and white louvred cowls (steam while working) | 525 / 823 | 666 / 1130 |
| `quay` | port, era 3+, 60% | **Working quay**: the same seawall coping as the promenade quay, but a concrete apron with a corrugated transit shed on the landward half, a rail spur with goods wagons along the berth, a container stack, the harbour crane on the open-water side, fender pilings and sometimes a tug | 751 (1x1) | 658 (1x1) |

Whole-map `perfBudget` triangles with round 5 (merged with `main`, which now includes round 4) are 4,654.1k near and 1,744.6k far, against 4,654.0k / 1,744.2k on `main`: flat (+0.02%), because the showcase has few industrial lots of the right era and district. The cost table above is the average over 12 seeds on a street lot.

Design notes:
- **Every lit design keeps a light that is not detail-only.** `lampPost` draws only in the near LOD, so a building whose only night light is a lamp post goes dark when you zoom out. Each design has at least one light outside `detail()` with `e >= 0.9`: the mill clock, the daylight factory's letters, the distribution centre's logo and mast, the Quonset sign lamp, the maltings mast, the bonded warehouse's pier lanterns, the tank farm's masts and the quay's mast.
- **Fewer, bigger tanks.** The first tank farm placed about 20 small tanks on a 2x2 lot and read as a tray of tins. The radius now grows with the lot, which gives the scale of a real depot.
- **Shallow roofs on big blocks.** A hipped roof with a fixed rise looked enormous on a 2x2 mill. The mill and the bonded warehouse now cap the rise at 9% of the depth. Real mills and dock warehouses had low roofs that you barely see from the street.
- **Merge-friendly routing.** The new types (`factory`, `workshop`, `granary`) join routing through a separate `AD5_INDUSTRY_TYPES` set rather than an edit to the `DISTRICT_TYPES` line, and the new tests are in their own file. That keeps this branch independent of round 4 (kevinmarko/isometropolis#15), which edits those lines.

### Round 6: farms, utilities and power stations (`ruralVariants.ts`, `utilityVariants.ts`, `powerVariants.ts`)
Before this round, every farm was one barn-and-field design in every era, every substation one fenced yard, and every power plant one design whatever the city burned. A lone aqueduct tile, the first piece of a water network, was a stub of arches. The new designs live in three new files, so `industrial.ts` and the other base files are unchanged. `registry.ts` routes lots to them with the same stable per-lot roll (`lot.r(402)`), through a separate `AD5_RURAL_UTILITY_TYPES` set, and every type keeps its base design on a share of its lots.

| Type | When it is picked | New design | Near / far tris 1x1 | Near / far 2x2 |
|---|---|---|---|---|
| `farm` | era 1, 45%; era 2, 30% | **Longhouse farm**: thatched hip longhouse, strip fields, wattle-fenced yard, haystacks, a granary on staddle stones | 565 / 320 | 625 / 380 |
| `farm` | era 2–3, 15%; era 4+, 10% | **Orchard**: a grid of fruit trees (at most 5×4, crowns scaled to the lot), blossom in spring, fruit in summer, coloured leaves in autumn, bare in winter | 1139 / 615 | 982 / 536 |
| `farm` | era 2–3, 15%; era 4+, 10% | **Vineyard**: two-storey hip-roofed mas, dovecote tower, pergola and barrels, vine rows, cypresses | 896 / 422 | 912 / 428 |
| `farm` | era 3, 30%; era 4+, 20% | **Dairy farm**: gambrel barn end-on to the street with framed doors, hay-loft door and yard lamp; twin silos (blue glass-lined at era 4+); white-railed paddock with cows; round bales and churns | 892 / 300 | 966 / 310 |
| `farm` | era 4+, 25% | **Grain farm**: corrugated grain bins with a bucket-elevator leg and lamp, machine shed, clapboard farmhouse with a porch, crop rows | 879 / 531 | 1248 / 748 |
| `substation` | era 3, 50%; era 4, 30% | **Brick substation**: Victorian hall with a string course, louvred green doors, name panel, cornice and hipped slate roof; railed transformer yard | 498 / 266 | 558 / 292 |
| `substation` | era 4, 30%; era 5, 30% | **Transmission yard**: lattice pylon with cross-arms and a red beacon, breaker bays and gantry, two transformers behind a blast wall, control block | 1150 / 644 | 1244 / 708 |
| `substation` | era 5, 30% (75% in the financial district) | **Gas-insulated (GIS) hall**: clad hall that keeps the switchgear indoors, louvre band, transformer bays with blast walls, planted verge | 533 / 248 | 776 / 316 |
| `aqueduct` | era 3+, 55%, **lone tile only** | **Pumping station**: on a stone footing down to the lowest tile corner. Era 3: brick engine house and an Italianate standpipe tower with a beacon. Era 4+: rendered pump house, blue pipework, surge tank, grassed covered reservoir | 346 / 244 | — |
| `power_plant` | era 1–2, 40%; era 3, 30% | **Gasworks**: brick retort house with stoking doors that glow at night, round chimney, column-guided telescopic gasholders that rise and sink with a per-lot fill level, coke heaps and wagons on big lots | 995 / 698 | 1674 / 1113 |
| `power_plant` | era 3, 35%; era 4, 35% | **Coal station**: turbine hall (brick to era 3, clad after) before a taller boiler house, twin chimneys with aviation lights, coal stockyard and conveyor gallery, hyperbolic cooling towers on two-tile lots | 802 / 668 | 1440 / 1278 |
| `power_plant` | era 4, 25%; era 5, 25% | **Gas peaker / combined cycle**: 2–4 turbine units with intake filter houses and lit exhaust stacks, transformer bay, control building; deep lots add heat-recovery boilers and an air-cooled condenser deck; era 5 swaps fuel tanks for battery containers | 763 / 434 | 1635 / 834 |
| `power_plant` | era 5, 25% | **Solar farm**: rows of tilted PV tables, inverter cabins on a gravel spine, a fenced substation corner with a floodlight, grazing sheep | 498 / 174 | 1654 / 364 |
| `power_plant` | era 5, 25% | **Wind farm**: 1–4 three-blade turbines on hedged pasture with gravel tracks and crane pads, a switch house | 327 / 266 | 744 / 620 |

Whole-map `perfBudget` triangles with round 6 (merged with `main` at `565bfbe`, after its far-LOD work) are 4,655.7k near and 1,212.4k far, against 4,654.9k / 1,212.8k on `main`: flat (+0.02% near, −0.03% far; before that merge it was 4,653.2k / 1,743.4k against 4,652.4k / 1,743.8k), because the showcase has only a few farm, substation and power-plant lots. The per-design costs in the table are what matter on a player-built farm belt or utility edge.

For scale, the base farm is 755 / 391 (1x1) and 782 / 435 (2x2), the base substation 914 / 637 and 1086 / 826, and the base power plant about 1380–1510 near. Costs are averaged over 12 seeds on a street lot, at the latest era each design is used in.

Design notes:
- **Only a lone aqueduct becomes a pumping station.** `isLoneAqueduct(lot)` requires a 1x1 tile above sea level with no aqueduct, canal, bridge, rail bridge or water-pipe neighbour, on gentle ground (corner spread ≤ 0.1). Aqueduct runs are network pieces whose arches line up with their neighbours, so replacing one would break the line.
- **The footing starts exactly at the lowest corner.** Terrain inside a tile is interpolated between its corners, so it never dips below the lowest one, and a footing starting there can never show a gap. An earlier version sank a 1 cm skirt below it, which the bounds test caught as geometry under flat ground.
- **Never put a ground slab on the same rectangle as `fence()`.** The dairy paddock and the brick substation's yard both drew a 4 mm slab on exactly the fence's bounds, so the slab's side walls and the fence panels shared a plane and z-fought. Both slabs are now inset 5 mm inside the rails. The fix is local, not in `fence()`, because every other building uses that helper.
- **Orchards are capped.** The first orchard planted a tree per 0.2 tiles and reached 12.9k near triangles on a 2x2 lot. Trees are now capped at a 5×4 grid with crowns scaled to the spacing, one fruit box per tree, and the fruit and trunks are near-only. Vine rows are capped at 14 and crop rows at 10.
- **Wind turbines all face world +X**, so every rotor in a city points the same way, as if into one prevailing wind. The camera always looks diagonally, so the blades are never seen exactly edge-on.
- **Every lit design keeps a light outside `detail()` with `e >= 0.9`**, so it still reads at far zoom at night: yard lamps on the farms, the pylon and standpipe beacons, the gasworks' stoking doors, aviation lights on chimneys, stacks and nacelles, and substation floodlights.
- **The base power plant keeps 40% of era 4 lots** because it is the domed, nuclear-looking station, and no new design replaces that look.
- **Built with a helper agent.** The power stations were written in parallel by a sub-agent in their own file and test (`powerVariants.ts`, `powerVariety.test.ts`). Routing, docs and integration stayed in one place, so the two never edited the same file.

### Round 7: banks, exchanges, logistics and the resource trades (`commerceVariants.ts`, `logisticsVariants.ts`, `resourceVariants.ts`)
Before this round each of these eight types had one design in every era. A bank, a stock exchange, a recycling centre, a freight depot, a parking garage, a lumber camp, a mine and a forge looked the same in 1300 and 2000. The new designs are in three new files, so `industrial.ts`, `modular.ts` and the other base files are unchanged. `registry.ts` routes lots to them with the same stable per-lot roll (`lot.r(402)`), through a separate `AD5_ROUND7_TYPES` set. Every type keeps its base design on a share of its lots (35–100% depending on era). The lumber camp, mine and forge picks live in `resourceVariant()` in their own file, so the two halves of the round (one written by a helper agent) never edited the same file.

| Type | When it is picked | New design | Near / far tris 1x1 | Near / far 2x2 |
|---|---|---|---|---|
| `bank` | era 2, 45%; era 3, 25% | **Palazzo bank**: rusticated ground floor with an arched door and voussoirs, a string course, two or three floors of arched windows, a deep cornice and hip roof; a court with a well and cypresses on deep lots | 674 / 634 | 746 / 672 |
| `bank` | era 3, 30%; era 4, 30% (not in the financial district) | **Jewel-box bank**: a small brick cube on the corner with great terracotta-framed arched windows on two faces, mosaic and terracotta bands, cartouches; an annexe behind | 412 / 258 | 428 / 256 |
| `bank` | era 4, 30%; era 5, 45% (not in the old town) | **Drive-up bank**: a glass pavilion whose flat roof carries on over two drive-through lanes and a teller island with a pneumatic-tube column; a lit pylon sign; era 5 has a green roof | 304 / 152 | 304 / 152 |
| `stock_exchange` | era 3–4, 50% | **Brick bourse** (after Berlage's Beurs): a long brick hall with stone bands, square and arched windows, an entrance arcade, a glazed roof inside a parapet, and a corner clock tower with belfry and pyramid cap | 408 / 396 | 516 / 504 |
| `stock_exchange` | era 5, 55% | **Trading pavilion**: two-storey office podium wrapped in a lit ticker band, a market-chart media wall, and a set-back glass tower with flags | 938 / 490 | 1416 / 616 |
| `recycling_center` | era 2, 50%; era 3, 40% | **Scrap yard**: board-fenced earth yard, rusting scrap heaps, a derrick crane with a grab, weighbridge and brick office, a lean-to sorting shed | 318 / 184 | 354 / 190 |
| `recycling_center` | era 4, 40%; era 5, 50% | **Household drop-off centre**: a raised deck with a ramp and railings; cars tip into a row of open skips below it; bottle banks, site cabin, floodlight | 280 / 250 | 280 / 250 |
| `freight_depot` (always 2x1) | era 2–3, 50% | **Goods shed**: long brick shed with the siding running through arched ends, arched side windows, slate roof with a ridge vent, a canopied loading platform, a wagon and a hand crane | 568 / 358 (2x1) | — |
| `freight_depot` | era 4–5, 50% | **Cross-dock**: long, low clad shed with dock doors down both sides, semi-trailers backed in, a fascia band, gatehouse and lighting masts | 186 / 156 (2x1) | — |
| `parking_garage` | era 3, 45%; era 4, 30% | **Art Deco motor garage**: cream stucco decks with ribbon openings, speed-line bands round a rounded corner drum, stepped parapet, a sign fin that glows at night, a ramp arch and a petrol forecourt on wide lots | 270 / 242 | 320 / 272 |
| `parking_garage` | era 4, 30%; era 5, 45% | **Park-and-ride**: two rows of up to nine bays, lighting columns, a bus shelter with a flag stop; era 5 rows stand under solar carport canopies | 308 / 192 | 376 / 234 |
| `lumber_camp` | era 1–2, 55% | **Charcoal clearing**: turf-covered charcoal mounds on charred ground (one smoking, with an ember vent), a billet cone, cordwood, a bark hut | 481 / 349 | 545 / 413 |
| `lumber_camp` | era 3, 55%; era 4, 25% | **Steam sawmill**: open post shed over the saw bench, brick boiler house and round chimney with a plume, log pond, timber stacks, sawdust cone | 636 / 596 | 656 / 616 |
| `lumber_camp` | era 4, 35%; era 5, 60% | **Timber yard**: log decks, clad drying kilns with fans, wrapped timber packs, a knuckle-boom loader, lorry, floodlight mast | 522 / 418 | 662 / 526 |
| `mine` | era 1–2, 55% | **Bell pits**: spoil-ringed pits, sheer-legs, a horse gin with its trodden circle, windlass, thatched hut | 527 / 409 | 551 / 433 |
| `mine` | era 3, 60%; era 4, 30% | **Colliery**: backlegged headframe with twin winding wheels, brick winding-engine house, boiler house and chimney, spoil cone, tubs on a track | 688 / 596 | 688 / 596 |
| `mine` | era 4, 30%; era 5, 60% | **Open-cast quarry**: three stepped benches cut into the ground, dump truck, crusher on legs, inclined conveyor to a stockpile | 310 / 280 | 310 / 280 |
| `forge` | era 1, 55%; era 2, 30% | **Village smithy**: open-fronted stone smithy (thatched era 1, slate era 2) with a glowing hearth, quench trough, anvil, shoeing frame, horseshoe sign | 532 / 354 | 532 / 354 |
| `forge` | era 2, 30%; era 3, 55% | **Ironworks**: stone blast furnace against a charging bank with a glowing throat, charging bridge and casting arch; water wheel and bellows house to era 2, blowing-engine house and chimney in era 3 | 496–556 / 436–496 | same |
| `forge` | era 4–5, 60% | **Steelworks**: long clad shed with roof monitors and an ember-lit door, a banded stack, an overhead crane gantry, coils and slabs | 544 / 500 | 560 / 514 |

Costs are near / far triangles at level 3 on a street lot: averaged over 3 seeds and the design's eras for the commerce and logistics designs; worst of 6 seeds for the resource designs. **Every commerce and logistics design is cheaper than the base it stands in for** (base bank ~890–1820 near, base stock exchange ~1830–3280, base recycling ~810–860, base freight depot ~840–910). The resource designs are within 1.5x their base (the worst, the sawmill, is ~1.43x on 1x1 era 3).

Design notes:
- **Banks read the district, the others do not.** A jewel-box bank is a small-town bank, so the financial district never gets one; a drive-up bank never appears in the old town. So `bank` is not in `DISTRICT_FREE_TYPES`; the other seven round 7 types are, and skip `lotDistrict`.
- **Freight depots are fixed 2x1**, so their designs work along the lot's long axis. When the long side is local v, the helper swaps the axes, which is a reflection: it flips the winding of a hand-built quad. So the freight builders use only primitives that work out their own winding (boxes; faces from an outward normal, with the tangent negated).
- **Grass verges on merged lots.** A capped design on a 2x2 or larger lot sat in a lot-wide asphalt or paving void. `hardstand()` (in `logisticsVariants.ts`) paves only the area a design uses and lays grass pads beside it, never under it: a pad under the paving would put two upward faces in one plane. The drive-up bank, park-and-ride and Deco garage use it; on 1x1 the hardstand fills the lot.
- **Three z-fights the test found:** the Deco garage's corner drum cap sat at the roof slabs' height (now 2 mm lower, under the parapet drum); the pavilion's media wall stood 0.012 out, exactly as far as `windowedBlock`'s office fascia (now 0.016); and the first scrap yard drew more heaps on bigger lots, breaking the merged-lot cap (now a fixed two or three).
- **A park-and-ride row is as long as its bays.** The first version capped cars at seven but let the row (and its canopy) run 1.4 long, so the cars bunched at one end of an empty strip. A contact-sheet render caught it; no test would have.

### Round 7 follow-up: merged lots, the strip mall corner and stale chunks

- **Designs tuned for 1x1 scale up on merged lots** (`lotScale.ts`). The scrap yard, drop-off centre, colliery, smithy and ironworks were laid out for one tile and sat in a corner of a 2x2 or 3x3 lot. `buildScaled(lot, k, fn)` now builds the design on a virtual lot k times smaller, into scratch batches, and copies every triangle in scaled by k about the lot centre and ground. k comes from the lot's shorter side: 1.4 for 2, 1.8 for 3, capped at 2.0 for 4, so a 2x1 lot is unchanged and a 2x4 lot spreads along its long side. Why scale and not re-lay-out: a uniform scale cannot create z-fighting (two faces are coplanar after it only if they were before), keeps everything inside the lot, keeps flat normals valid, and adds no triangles, so the 1.1x merged-lot cap holds by construction. The cost is that doors and lamps grow with the works; at game zoom that reads as a bigger plant. Raised geometry now covers 20-30% of a 2x2 lot's interior and 14-20% of a 3x3 (it was 9-17% and 3-8%).
- **Two latent faults the scaling exposed.** The ironworks' charging-bridge deck topped out exactly at the bank's top where it rests on the bank. At 1x1 the shared patch (0.05 x 0.02) was just under the z-fight probe's area threshold; scaled by 1.4² it crossed it. The deck now stands 2 mm proud. The scrap yard's third heap switched on at a half-width of 0.75, which a 2x2's virtual lot (0.71) missed, so its 2x2 count fell to the 1x1 count and a 3x2 broke the cap; the switch is now 0.7.
- **The strip mall faces the main street** (`stripMallFront` in archetypes.ts). On a 1x1 corner lot both streets count one tile, and `frontRot` settles the tie toward the camera, so the car park could face the side street. Tile state has no road class, so the main street is the longer straight street run past the lot (`streetRun` in kit.ts: the street tiles beside the lot plus the unbroken run up to 6 tiles past each end). If the side street's run is strictly longer, the strip mall turns its frame to face it; ties keep the old layout, so most lots do not change.
- **Chunks no longer keep a stale look when the neighbourhood changes** (PR #24 review finding 5, `neighbourhoodSig.ts`). A chunk rebuilds only when its signature changes, and the signature covered the chunk plus 1 tile, but district bands, tower heights, the marina checks and now the strip mall's street run read up to 8 tiles out. The signature now folds what those lots read there (threshold signs, rounded heights, marina results, run comparisons), memoised per chunk on the hash of every structure within 8 tiles. See docs/reviews/pr24-review.md (Resolution, #5) for the numbers.

### Port (`archetypes.ts`)
- `buildCorrugatedShed`: 45% of sheds now have brick gable-end walls under a corrugated barrel roof with a ridge ventilator.
- `buildLoftWarehouse`: 40% get a glass-and-steel penthouse with a timber terrace and steel balconies on alternate bays. Window frames come in black, bottle green or oxblood.

### Empty lots (review bug 7 / B4)
- In 3D, a zoned empty tile is now a tidy parcel instead of the 2D zone diamond.
  - Industrial lots are mostly gravel (`#a59a86`) with tyre tracks and weed tufts. Residential lots are mostly mown grass with stripes and wildflowers.
  - Fences run only on sides that do not continue into another empty lot of the same zone, so a run of lots reads as one parcel. Residential lots get a picket fence, the other zones a grey mesh fence. There is a gate gap where the lot faces a street.
  - The leftmost lot along a street gets a "plot for sale" board in a muted zone colour.
  - Industrial lots get a pallet stack.
- Nothing on an empty lot is emissive. Every prop is near-only (141 triangles near and 16 far per lot).
- The brown "cracked ground" was the 2D zone pad, a translucent diamond with 3x3 parcel lines drawn over the grass. `src/render/sprites.ts` `drawZonePad` now draws it in 3D only while zoning, meaning the zoning overlay is on or a zone tool is active. **That one-line change is in a file the UX session owns. Please keep it when merging.** The 2D renderer is unchanged.

### Why mid-rise archetypes only take density ≤ 2
Density-3 lots stay towers and courtyard blocks. That keeps the dense core tall. It also keeps `graphicsMeshAndCache`'s silhouette test passing: that test pins density-3 office and apartment lots to the base archetypes.

## Numbers

### Showcase variety audit
I used a throw-away script that builds each lot alone and compares its triangle bucket, height and main roof colour. It cannot see shopfront, awning, door or balcony colours, so it under-counts the change.

| Type | Lots | Distinct looks before → after | Largest clone group before → after |
|---|---|---|---|
| house | 10 | 4 → 6 | 5 → 3 |
| townhouse | 32 | 18 → 21 | 6 → 6 |
| apartment | 42 | 26 → 29 | 9 → 6 |
| warehouse | 6 | 4 → 5 | 2 → 2 |

Most showcase apartments and offices are density 3, so the showcase shows only part of the new mid-rise archetypes. Player-zoned low and medium density streets show them much more.

### Triangle budget (`perfBudget.test.ts`, whole 256² showcase)
| | main | this branch |
|---|---|---|
| solid near / far | 242.6k / 174.4k | 243.8k / 175.2k |
| emissive near / far | 51.4k / 26.7k | 51.3k / 27.1k |
| metal near / far | 49.7k / 29.3k | 49.1k / 26.0k |
| **TOTAL near / far** | **4,583.7k / 1,732.8k** | **4,583.8k / 1,730.7k** |

Average cost per lot, 1x1, from 12 seeds:

| Builder | Near tris | Far tris |
|---|---|---|
| parisian | 1048 | 464 |
| mixedUse | 869 | 451 |
| midRiseOffice | 1104 | 358 |
| podiumTower | 1306 | 493 |
| emptyLot | 141 | 16 |
| glassOffice (existing) | 911 | 242 |
| apartment base (existing) | 944 | 456 |

### Round 4 numbers
Whole-map `perfBudget` on this branch (merged with the latest `main`, which now includes AD6): **4,654.0k near / 1,744.2k far**, against 4,654.6k / 1,744.5k without round 4. That is flat, because most showcase lots are density 3 or old town, which keep their existing designs. The real cost shows on player-zoned low and medium density streets, so here it is per building (1x1 except the 2x2 market hall, 12 seeds):

| Builder | Near tris | Far tris |
|---|---|---|
| prairieVilla | 590 | 390 |
| modernistVilla | 553 | 351 |
| diner | 513 | 462 |
| stripMall | 508 | 292 |
| marketHall (2x2) | 1009 | 689 |
| artDecoOffice | 1524 | 510 |
| brutalistOffice | 1258 | 344 |
| chicagoOffice | 1112 | 472 |
| midRiseOffice (existing, for scale) | 1113 | 385 |
| cornerCafe (existing, for scale) | 607 | 293 |

The Art Deco office is the heaviest up close (its stepped crown and piers), but its far LOD drops to a third. Railings, mullions, ribs, bay lines, fins, brackets and sign lettering are all near-only.

## Tests
- `src/__tests__/buildingVariety.test.ts` (new) checks four things:
  - Every new archetype and everyday type, on mid-block and corner lots, in the old-town, mixed and port-fringe districts, builds finite geometry with no degenerate triangles and no coplanar z-fighting. It uses the same probe as T5-01.
  - Townhouses, apartments, emporiums and offices give at least 5 distinct looks over 12 lots. Houses must give at least 8 distinct looks over 80 lots, which exercises every house type.
  - The round 2 shop and office builders are in the same coplanar, degenerate-triangle and dark-lot sweeps.
  - Unlit and abandoned lots have zero emissive. Lit shop signs reach `e >= 0.9`.
  - Empty lots are clean alone and when merged into one parcel, and are never emissive.
- Round 4 adds two tests:
  - The eight new archetypes are built on 1x1, 1x1-corner, 2x1 and 2x2-corner lots in the mixed and port-fringe districts. Each must be finite, non-degenerate and coplanar-free, stay inside the lot (±0.02) and above ground, and have zero emissive when unlit or abandoned. The signed ones (diner, strip mall, Art Deco) must reach `e >= 0.9` when powered.
  - Houses (brick era 4, classical era 3, glass era 5; 60 seeds each) and brick / port-fringe townhouses (24 seeds each) run through the routed builders, which exercises the Queen Anne, gambrel, A-frame and stepped-gable branches with the same cleanliness, bounds and dark-lot checks. They must also give at least 6 distinct looks (3 for glass-style houses, whose four designs include two in the same triangle-count bucket) and 4 for townhouses.
  - Debug aid: `CPDBG=1 npx vitest run src/__tests__/buildingVariety.test.ts` prints every offending face pair (normal, vertices, colours). That is how each of the four fixes above was found in one step.
- `src/__tests__/industrialVariety.test.ts` (round 5, in `HEAVY_TESTS`, ~25 s) checks the industrial and port designs:
  - The seven land designs build clean geometry (finite, no degenerate triangles, no coplanar z-fighting) and stay inside the lot and above ground on 1x1, 2x1 and 2x2 lots, on mid-block and corner streets, across their eras.
  - The working quay is clean on lots with water at the front or the side. Only the crane, pilings and boats may reach over the water.
  - Unlit and derelict lots have zero emissive. Powered lots keep a light with `e >= 0.9`.
  - The registry really picks each new design for its type, district and era, and keeps the base design on some lots.
- `src/__tests__/ruralUtilityVariety.test.ts` (round 6, fast, ~2 s) checks the farm, utility and pumping-station designs:
  - Clean geometry, inside the lot and above ground on 1x1, 2x1 and 2x2 street and corner lots, across each design's eras, and at all 4 rotations on 1x1, 1x2, 2x1 and 2x2 lots. The pumping station is checked on a raised lone aqueduct tile.
  - Orchards and vineyards stay clean in spring, autumn and winter.
  - Unlit, derelict and damaged lots have zero emissive. Powered lots keep a light with `e >= 0.9` in both the near and the far view.
  - A triangle budget per design (farms ≤ 1300 near / 800 far, utilities ≤ 1400 / 900).
  - `isLoneAqueduct` is true only for an unconnected, raised aqueduct tile.
  - The registry picks every new farm, substation, pumping-station and power-plant design for its era and district, keeps the base design on some lots, and never turns a connected aqueduct run into a pumping station.
- `src/__tests__/powerVariety.test.ts` (round 6, fast, ~1.5 s) runs the five power stations through the same harness: clean and inside the lot on all four lot shapes, mid-block and corner, at all 4 rotations, derelict and damaged; and the dark-lot / far-light check.
- Round 6 full run (`npx tsc --noEmit && npm run build && npm test`): **914/914 pass**. Earlier in round 6 it was 910/914. The four failures were whole-showcase sim tests from the warfare and grid-crisis work that also failed on `main` at `a41e8b7`: they take 20–80 s each, but sat in the fast tier with its 15 s timeout. Round 6 moved each one, assertions unchanged, into a sibling `*.showcase.test.ts` file (`aiRivalry`, `gridCrisesScale`, `warfarePacingFixes`, `worldTensionPacing`). Those files are in `HEAVY_TESTS`, pass `SHOWCASE_SIM_TIMEOUT_MS` (300 s) and `await yieldToEventLoop()` once per simulated tick, so vitest's 60 s worker RPC timeout cannot fire inside one long test. `stripChosenGarrison` moved to `support/garrison.ts` so both halves of `worldTensionPacing` can use it. After merging `main` (946 tests), its new whole-map check that wild trees avoid streams (`followUpsPr5`, ~31 s, also a 15 s timeout) moved to `followUpsPr5.showcase.test.ts` the same way. Final: fast tier 325/325, full suite 946/946.
- `src/__tests__/commerceLogisticsVariety.test.ts` (round 7, fast, ~2.5 s) checks the bank, stock-exchange, recycling, freight and parking designs:
  - Clean geometry, inside the lot and above ground on street and corner lots, and at all 4 rotations, on 1x1, 2x1, 1x2 and 2x2 (freight: 2x1 and 1x2 only).
  - Merged 3x2, 2x3, 3x3, 4x3 and 4x4 lots stay inside the lot at all 4 rotations and draw at most 1.1x the design's 2x2 count.
  - Unlit, derelict and damaged lots have zero emissive; powered lots keep a light with `e >= 0.9` in both the near and the far view.
  - A triangle budget per design of ~1.5x its own measured count (not the base's: every design is cheaper than its base, so a base-derived budget would let one double unnoticed).
  - The four district-free types pick the same design in every district; banks do depend on it.
  - The registry picks every design for its era and district, keeps the base design on at least a quarter of lots, and never puts a jewel-box bank in the financial district or a drive-up bank in the old town.
  - Planted-bug check: a drop-off floodlight that ignored `lit` failed the dark-lot test with `dropOffCentre 1x1 era=4 seed=0: unlit emissive 1`.
- `src/__tests__/resourceVariety.test.ts` (round 7, fast, ~3 s) runs the lumber camp, mine and forge designs through the same checks, plus: routing over 200 seeds (each design >= 10%, base 30–60%, no design outside its eras), district independence, and no smoke plume on derelict or damaged lots (checked by triangle count).
- Round 7 follow-up tests:
  - Both round 7 files check that the five scaled designs cover at least 18% (2x2) or 11% (3x3) of the lot interior with raised geometry at all 4 rotations. Built unscaled they fail it (the scrap yard covers 14% of a 2x2).
  - `commerceLogisticsVariety.test.ts` builds a strip mall on a corner lot twice, with the through road on either side, and checks the shop block (area-weighted roof centroid) sits away from the through road. With the turn disabled it fails (`main=+X ... block centroid offset (0.00, -0.24)`).
  - `src/__tests__/neighbourhoodSig.test.ts` (heavy, ~9 s): 300+ 3x3 edits 2-8 tiles outside the showcase's reader chunks; every one that changes a chunk's building geometry must change its signature, and at least one must change geometry (so the test cannot pass vacuously). It also checks the merged-lot ring fold and that undoing an edit gives back the same signature.
- These still pass: T5-01, T5-07, the dark-lot emissive test, `buildingLod.test.ts`, `perfBudget.test.ts`, the `graphicsMeshAndCache` silhouette pins and the r2 zone-pad overlay test.

## Captures
`captures/ad5/` is git-ignored. It holds an after-change downtown view, a close-up, a night view and a crop of the empty lots. The captures were taken with headless Chromium (SwiftShader). The showcase was mutated so that the new archetypes appear in it: density 3 → 2 on everyday commercial and residential lots, and 40 empty tiles beside roads zoned. The script is not committed.

Round 4 captures are in `captures/ad5/r4/`: day close-ups of all twelve designs and night shots of the diner, strip mall, Art Deco office, Chicago office and market hall. A temporary, uncommitted hook in `registry.ts` / `modular.ts` (`window.__ad5Force`) forced a chosen design onto chosen tiles. The gallery sat on the showcase's eastern edge, where the ground is flat; the camera's `focusTile` ignores elevation, so hillside lots drift out of frame. That edge is off the power grid, so for the night shots the tiles' `powered` / `missingUtility` were pinned with property getters. The sim re-derives them every tick, and unpowered lots are correctly dark.

## Known gaps
- **Scaled designs grow their details too.** On merged lots the scrap yard, drop-off centre, colliery, smithy and ironworks scale up as a whole (round 7 follow-up), so their doors and lamps are up to 2x size on a 4x4. The base designs for these types still do not grow with the lot, and the smithy and ironworks keep some open yard at 3x3.
- Turrets and bay windows are only placed on the street face (+v) and the corner. Side streets get shopfront returns but no bays.
- `buildMixedUse` and `buildParisianBlock` are 1x1 or 1x2 only. Bigger lots keep the courtyard, L, H and U blocks.
- Townhouse palette families are chosen per street block (round 2), but the block grid is a fixed 3x3 tiles, so a long street can still change family mid-way.
- The round-4 house types are chosen by hash, not by neighbourhood, so a Queen Anne can stand next to an A-frame in a mixed suburb. That is fine for an organic suburb; a planned estate of identical houses would need a district-level choice.
- The strip mall picks the main street by street-run length (round 7 follow-up). Two equally long streets keep the frame front, which can still be the busier-looking one's side street. A real road class would settle it.
- A district's arch theme is not tile state, so changing it does not change chunk signatures; it is applied by a full redraw.

## City colour grade and contact sheets (2026-12-12)

Most designs are authored in cream, white and grey, so whole blocks read as one pale mass at play zoom. `kit.ts`
(`gradeCol`) now gives pale walls, flat roofs and lot pads a per-lot hue, colour only. Wrap a builder in
`keepColours(...)` when its colour is part of its identity (real-world designs, landmarks, wonders do; hospitals set
`lot.f.plain`). `tools/designSheet.mjs` renders every design as labelled sheets; `--compare <dir>` shows before|after.
