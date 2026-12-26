# 700-design catalog (new looks for existing buildings, six new district themes)

Why: the player asked for 700 new building styles and types, built by a team of 20 agents with art directors, and
then asked that growing cities never put the same building right next to itself. These are new *looks* for structure
types that already exist (house, villa, bank, office tower, school, ...), not new toolbar types. Nothing in the
simulation changes: jobs, demand, cost and coverage are exactly what they were.

## What the player sees

- Six new district styles in City Hall's district brush: Hong Kong Kowloon (`hong_kong_kowloon`), Chicago Prairie
  (`chicago_prairie`), Gulf Arabesque (`gulf_arabesque`), Latin Colonial (`latin_colonial`), Dutch Canal
  (`dutch_canal`) and Ottoman Bosphorus (`ottoman_bosphorus`). 35 buildings each (210). They paint like the older
  world styles and show up in the Living Inspector by name.
- 490 more looks that appear in ordinary auto-era zones, 35 per file:

| Pool (where it registers) | Files in `src/render3d/buildings/` |
|---|---|
| `WORLD_STYLE_BUILDERS` (six themes) | `world/{hongKong,chicago,gulf,latinColonial,dutch,ottoman}Buildings.ts` |
| `RESIDENTIAL_EXPANSION_VARIANTS` | `catalog/resHouses.ts`, `resTownhouses.ts`, `resVillas.ts`, `resApartments.ts` |
| `COMMERCIAL_INDUSTRIAL_VARIANTS` | `catalog/comShopsFood.ts`, `comRetailBanks.ts`, `comOffices.ts`, `indHeavy.ts`, `indLogistics.ts` |
| `CIVIC_STYLE_VARIANTS` | `catalog/civicServices.ts`, `civicCultureTransit.ts` (plus shared helpers `civicKit.ts`) |
| `REAL_WORLD_DESIGNS` | `realWorld/globalHomes.ts`, `globalCommerce.ts`, `globalCivic.ts` |

- `civicStyleCatalog.ts` also gained looks for three types that had none: library, courthouse and post office.
- Looks are chosen from the tile position, era and level only, so a city looks the same on every load and the Living
  Inspector names what is drawn (`describe*` functions use the same math as the renderer).

## Anti-clustering (no same building next to itself)

Since 2026-12-24 all catalog designs share one draw (`cityMix.ts`, see `building-mix.md`); the notes below on separate
catalog pickers describe the first version. The pick for a lot is `stratifiedIndex(x, y, poolSize, salt)` in `spatialVariety.ts`, a lattice where no two of the 8
neighbours share an index once a pool has 4 or more entries. Three things broke that in practice, all fixed here:

1. **Multi-tile lots.** The lattice only guarantees spacing when neighbours are 1 tile apart. A 2x2 lot's neighbour
   is 2 tiles away, and the lattice repeats at exactly that spacing for many pool sizes. Fix: `designSeed.ts`
   `seededXY(tx, ty, seed, w, h)` and `latticeXY(lot)` sample the lattice in lot units (`floor(tx / w)`). 1x1 lots
   are unchanged. Every picker (`registry.ts`, `workshopVariants.ts`, `homeVariants.ts`, `shopVariants.ts`,
   `sc3kVariants.ts`, `civicKit.ts`, `tourismTransport.ts`, `worldStyles.ts`, the three catalog pickers) uses it.
2. **Independent coin flips in the older picker.** `districtVariant` in `registry.ts` runs before the catalogs and
   used `v2 < 0.5` style rolls, so for example half of all freight depots became the same goods shed whatever the
   catalog offered. Those single-look gates now call `thin(lot, customRng, v2, share, salt)`: about `share` of lots
   pass and two touching lots almost never both pass (a checkerboard that drifts slowly, 0.52 / 0.48 of a cycle per
   step in x / y). A custom `lot.r` (tests, pinned designs) keeps the plain threshold.
3. **Do not gate with a small modulus lattice.** A first version used `stratifiedIndex(.., 2, ..)` as the gate. A
   2-way gate locks onto any even-sized pool behind it (parity of `x + y` decides the pool index), so half that
   pool could never appear. `rciExpansionVariety` caught it (`sawtoothFreightHouse` unreachable). `thin()` is
   deliberately not a modular lattice for this reason. Rule for the next agent: never put a small-modulus lattice
   in front of another lattice.

Also: `granary` and `freight_depot` no longer reserve 58% of lots for downstream pickers (they have almost none), so
their whole catalog rotates (`commercialIndustrialVariants.ts` `DISTRICT_FREE_GUARD`).

Measured with `antiClustering700.test.ts` (44x44 probe map through the real `pickVariant`, auto-era, level 2):

| Rows with 6+ designs and over 5% touching repeats | Before | After |
|---|---|---|
| 1x1 lots | 13 of 92 | 7 of 92 |
| 2x2 lots | 46 of 85 | 8 of 92 |
| 3x3 lots | 24 of 79 | 12 of 91 |

What is still high, and why: era 1 pools have only 2 or 3 eligible looks, so the plain base building holds most lots
(office tower 40%, emporium and warehouse about 17%); rare 3x3 estate houses, townhouses and villas keep a large base
share (house 21%). The base building has its own colour variety. These are short menus, not clustering, and the test
excludes them.

## Things the catalog must not override

- **Rail-served freight depots keep the base look.** Only the base depot draws the siding that meets a ground track
  and the spur for an elevated viaduct. `registry.ts` `depotKeepsBaseDesign` (ground rail sockets, or
  `resolveStationElevationMode !== 'ground'`) makes `pickVariant` return null for such a depot, and
  `describeRciExpansionBuilding` mirrors it so the Living Inspector never names a look that is not drawn. Found by
  `r5RailFreightAlignment` and `elevatedDepotFlank`. A depot with no track still rotates through the whole catalog.
- **Hospital rooftop windsock and landing beacon.** `dynamic/landmarksAnim.ts` `resolveHospitalRoofAnchor` only knew
  the three base hospital roofs, so a hospital with a catalog look got its windsock and beacon floating in mid-air.
  It now takes `tiles` and `designSeed` and returns null for real-world and catalog civic looks (same call the
  Living Inspector makes, `describeCivicWaterfrontBuilding`). `landmarksAnim.test.ts` covers both cases.

## Rates and limits

| Rule | Value |
|---|---|
| Looks per catalog file | 35 (`PER_FILE` in `catalog700.test.ts`) |
| Triangle budget per design | under 12,000 |
| Strict z-fight bar | 2e-5 m2 coplanar overlap (`COPLANAR_STRICT` in `helpers/coplanarProbe.ts`) |
| Office windows / residential windows / neon / accents | emissive 0.12-0.228 / 0.23-0.88 / 0.90-2.0 / 2.5+ |
| `thin()` salts | 801-899, kept apart from the older 401-425 and 461-469 |

## Round and stepped towers stand apart (Hong Kong, Gulf, Ottoman, Chicago)

Different designs of one plan-view family read as one building repeated: three round drums in a row, or a round
apartment tower beside a round office tower. `WorldStyleBuilderEntry.silhouette?: 'round' | 'stepped'` (`worldStyles.ts`) tags
them (a theme tags one kind only, because the slot pattern is shared): Hopewell Centre, Highcliff and IFC Two (Hong Kong); Aldar disc, Doha lattice cylinder, Al Bahar drums, Almas and
Rose Tower (Gulf); Galata Stone Drum, Sail View, Skyland Twins and Spiral Dome (Ottoman). Chicago's family is
`'stepped'`, the wedding-cake setback towers: Tribune Tower, Board of Trade, Carbide and Carbon, 311 Wacker, Two
Prudential and Colonnade Bank (its one round design, Marina City, stays untagged). Latin Colonial and Dutch Canal have
no such family, so a family of one or none is left untagged (`pickGenericTheme`
skips any family under 2).

Rules in `pickGenericTheme`:
- Only 1x1 lots take the round family. Slots are counted in lot units, so a 1x1 beside a 2x2 or 3x3 could put two round
  towers closer than a lot apart; in a packed mix of lot sizes 27 to 34 of every 100 round towers touched another.
  With 1x1 only, the same mixes measured 0 touching pairs. Multi-tile lots rotate through the untagged designs.
- A 1x1 round tower may stand only on a `silhouetteSlotCell` lot, one in five on a quincunx (nearest slots 1 across and
  2 along, never orthogonal or diagonal neighbours). The slot pattern depends on the theme only, so every structure type
  shares it.
- The other lots rotate through the untagged designs (only used while those make a pool of 4 or more).
- The round design on a slot comes from `silhouetteIndex`: a lattice over the slot's own cell, sheared by the smallest
  factor that keeps neighbouring slots and a street row on different designs. A lattice over the raw lot position locked
  every round tower in a row to one design (five slots 5 lots apart on a mod-5 lattice).
- Rerolled lots (custom `lot.r`) skip all this.

Cost: round towers are about 15% of 1x1 tall lots and never appear on 2x2 or 3x3 lots. Measured in a grown city
(three seeds, all 1x1) and the showcase city: 0 touching round pairs. Test: `towerSilhouetteSpacing.test.ts`.

## Window share (Chicago and Latin Colonial)

`emitWindowedBand` / `emitCurtainRingStack` take an optional `mullFrac` (half-width of a masonry window as a share of the
bay step; default 0.30 masonry, 0.16 glass). `CHI_MULL` and `LATIN_MULL` are 0.18, so these two themes' masonry towers
show more window and light more wall at night. Measured lit wall share (3x3, powered): Chicago median 0.169 to 0.217,
Latin Colonial lowest five 0.089-0.150 to 0.124-0.205 (median 0.251 unchanged).

## Tests

- `towerSilhouetteSpacing.test.ts` (38): tags (Hong Kong, Gulf, Ottoman round; Chicago stepped; none on Latin Colonial, Dutch; one kind per theme), slot
  lattice, no touching round towers within or across structure types on 1x1 grids, no design repeating beside itself,
  every round design still used, multi-tile lots never round, and a packed mix of 1x1, 2x2 and 3x3 lots (12 layouts per
  theme) with zero touching round towers.

- `catalog700.test.ts`: per group (20) clean geometry on every footprint, powered and dark, strict z-fight, far LOD
  keeps the crown, unique looks, plus cross-pool unique ids. `CATALOG_ONLY=<key>` runs one group.
- `antiClustering700.test.ts`: no catalog look repeats next to itself above 10%, base repeats stay under 12% on wide
  menus, multi-tile lots cluster no worse than 1x1, freight depots and granaries rotate. `ANTI_CLUSTER_REPORT=1`
  prints the full table.
- Older suites that iterate whole pools now include the new looks: `realWorldBuildings`, `rciExpansionVariety`
  (strict z-fight on every residential look at 1x1 and 2x2), `waterAndCivicVariety`, `commercialIndustrialAndVariety`.
  `waterAndCivicVariety` checks the original 30 civic styles (`ORIGINAL_CIVIC_STYLES`); the pool is now 100.
- `rciExpansionVariety` scans a 148x148 window for reachability because pools passed 100 looks.
- Hard-coded counts moved with the new styles: `render3d_e2e_matrix` (18 district themes), `nycSubwayBridgesStyles`
  (17 world-style themes, 578 builders, 274 skyscrapers; the six new themes split 8 / 11 / 16 by density).
  `tourismBuildings3d` finds the three grand hotel looks by lot (2x2), not by tile.
- `HEAVY_TESTS` gained `realWorldBuildings`, `catalog700`, `nycSubwayBridgesStyles`,
  `commercialIndustrialAndVariety` and `waterAndCivicVariety` (all run well over 8 s).

## Known limits

- Night glow was measured once (2026-12-16, powered lots, window area on walls): the new looks light slightly less of
  their walls than the originals (see the handover, fourth pass). Nothing was tuned to match; the new themes sit inside
  the spread of the older themes except Chicago (masonry with punched windows).
- Art review was done from contact sheets, plus one real-GPU session and one night capture; nobody zoomed in on every
  design. Real-world designs were mostly modelled from memory; only `globalCommerce`, `globalCivic` and part of
  `globalHomes` fetched reference pages.
- The six theme builders have no era field, so those looks are not era-gated.
- A few landmarks exist twice on purpose with different takes (Kavanagh, Torre Velasca, Unite d'Habitation, Bo-Kaap,
  Barbican, a medieval hospice).
- Existing saved cities will see some buildings change look after this update, because many picks now sample in lot
  units and several older gates moved to `thin()`. Nothing about the buildings' function changes.

## Second wave: 400 more looks (2026-12-23)

Why: the player asked for 400 more buildings, built with 10 agents. Same rules as above: new looks for existing
structure types, no sim change.

| File in `src/render3d/buildings/catalog/` | Pool | 40 looks across |
|---|---|---|
| `resHouses2.ts` | `RESIDENTIAL_EXPANSION_VARIANTS` | house |
| `resTownhouses2.ts` | `RESIDENTIAL_EXPANSION_VARIANTS` | townhouse |
| `resVillas2.ts` | `RESIDENTIAL_EXPANSION_VARIANTS` | villa |
| `resApartments2.ts` | `RESIDENTIAL_EXPANSION_VARIANTS` | apartment |
| `comShopsFood2.ts` | `COMMERCIAL_INDUSTRIAL_VARIANTS` | bistro, cocktail bar, grocer, market, taproom, tavern |
| `comRetailBanks2.ts` | `COMMERCIAL_INDUSTRIAL_VARIANTS` | bank, boutique arcade, department store, emporium, showroom (8 each) |
| `comOffices2.ts` | `COMMERCIAL_INDUSTRIAL_VARIANTS` | business park, data center, office tower |
| `industry2.ts` | `COMMERCIAL_INDUSTRIAL_VARIANTS` | 13 industrial and logistics types |
| `civicServices2.ts` | `CIVIC_STYLE_VARIANTS` | fire station, police station, hospital, school (10 each) |
| `civicCultureTransit2.ts` | `CIVIC_STYLE_VARIANTS` | library, courthouse, post office, train station (10 each) |

- `catalog/mottleWindows.ts` `mottled()` wraps these ten arrays where they join the pools. It nudges each window face's
  emissive by at most 0.003 so faces do not all share one on/off roll at night (see "Night windows" below). The first
  wave is not wrapped. The wrapper keeps the original builder as `fn.source`; `tools/designSheet/page.ts`
  `registered()` reads it, without which the sheet tool cannot tell which file a design comes from.
- Tests: `catalog700.test.ts` has ten more groups (`count: 40`); `mottleWindows.test.ts` (4) covers the wrapper.
- The brief the builders followed is `tools/catalog700/BRIEF2.md`.

### Night windows

The shader switches windows off in groups that share one emissive value and colour on one tile cell. A design that
uses one value on every pane can go completely black. Office-band glass (0.12-0.228) below about 0.198 is mostly off
late at night; residential glass above 0.78 mostly stays on. A scan of the 400 (40 tile positions, 22:00 and
midnight, a CPU copy of the shader rule) found no design with neither lit windows nor lamps; the scan was a temporary
test and is not in the repo. Some designs have lamps only, on purpose (ice house, kiln, seed vault, ruin facade), and
many industrial looks and large-glass stores are dim late at night.

### Known limits of the second wave

- Reviewed on day and night contact sheets. Not played in game and not checked on a real GPU.
- References to real places come from model knowledge; none were looked up.
- Some subjects appear in two categories with different takes (for example Tbilisi balconies as a house and a
  townhouse).
- Saved cities will show some different looks, because the pools are longer.
