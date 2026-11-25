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

## Tests
- `src/__tests__/buildingVariety.test.ts` (new) checks four things:
  - Every new archetype and everyday type, on mid-block and corner lots, in the old-town, mixed and port-fringe districts, builds finite geometry with no degenerate triangles and no coplanar z-fighting. It uses the same probe as T5-01.
  - Townhouses, apartments, emporiums and offices give at least 5 distinct looks over 12 lots. Houses must give at least 8 distinct looks over 80 lots, which exercises every house type.
  - The round 2 shop and office builders are in the same coplanar, degenerate-triangle and dark-lot sweeps.
  - Unlit and abandoned lots have zero emissive. Lit shop signs reach `e >= 0.9`.
  - Empty lots are clean alone and when merged into one parcel, and are never emissive.
- These still pass: T5-01, T5-07, the dark-lot emissive test, `buildingLod.test.ts`, `perfBudget.test.ts`, the `graphicsMeshAndCache` silhouette pins and the r2 zone-pad overlay test.

## Captures
`captures/ad5/` is git-ignored. It holds an after-change downtown view, a close-up, a night view and a crop of the empty lots. The captures were taken with headless Chromium (SwiftShader). The showcase was mutated so that the new archetypes appear in it: density 3 → 2 on everyday commercial and residential lots, and 40 empty tiles beside roads zoned. The script is not committed.

## Known gaps
- Turrets and bay windows are only placed on the street face (+v) and the corner. Side streets get shopfront returns but no bays.
- `buildMixedUse` and `buildParisianBlock` are 1x1 or 1x2 only. Bigger lots keep the courtyard, L, H and U blocks.
- Townhouse rows choose a palette per lot, not per street. Two adjacent lots can still pick different palette families.
