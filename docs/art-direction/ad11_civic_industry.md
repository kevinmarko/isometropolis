# AD11: Civic and industry (civic landmarks, industry, utilities, parks, nightlife, remote settlements)

Round of 2026-12-24. Director slug `civic_industry`, branch `art/civic`. Captures are git-ignored
(`captures/survey1..3` before, `captures/after1..2` after); 1440x900, SwiftShader, animation frozen, production build.

## What I looked at

Survey shots, all day 0.38 unless stated: civic centre (123,121) z1.3, port and industry (133,115) z1.2,
south settlement (189,195) z1.2, north settlement (188,63) z1.4, utilities corner (115,115) z1.3, east waterfront
(133,122) z1.3, civic centre from the other side (rot 2), power plant and factory (114,120) z1.4, civic centre at
night (day 0.92), plus the baseline `coast`, `closeup`, `wide`, `downtown`.

Verdict: this domain is already in good shape. Grand Central (vaults, front hall, flower-bed forecourt), the domed
town hall in its park, the museum, the container port with gantry cranes and the sewage works all read clearly at
zoom 1.0 to 1.65, and the civic centre at night is the best-looking part of the night shot. Two things were wrong.

## Changes

### 1. Shore quays join into one promenade (`buildings/industrial.ts`, `buildQuay`)

- **Seen:** along the whole waterfront (`coast`, `closeup`, `downtown`, `wide`) the quays were one terracotta pad per
  tile, each with a tan apron ring and a cream kerb ring. Side by side they read as a row of clay tennis courts, and the
  grid of rings was the loudest pattern on the coast.
- **Now:** where the next lot along the shore is also a quay, the apron, the kerb and the deck run on to the lot edge
  (inset 0.014 / 0.075 becomes 0 on that side), and the pale cobble inlay and the brown paving course along the walk run
  on across the lot edge (t = +-0.4 becomes +-0.5). The side that faces open water, and any side that faces a street,
  keeps its old inset, so the kerb still frames the ribbon. Colours are unchanged: apron `#cfa474`, deck `#bc805a`,
  kerb limestone, inlay `#e8cd96`.
- **Why:** the saturated terracotta against the turquoise water is a good accent and gives the waterfront an identity;
  what looked wrong was the tile grid, not the colour. A continuous ribbon with a kerb on the street side reads as a
  promenade.
- **Cost:** no extra triangles (the pads are the same boxes, longer). `buildQuay` is now exported for the test.
- Test: `src/__tests__/quayPromenade.test.ts` (lone quay keeps its inset, middle of a row joins both ends, the end of a
  row joins one side, water and street sides never join, inlay joins).

### 2. Landfill keeps its earth palette (`buildings/utilityPlants.ts`)

- **Seen:** the 3x3 landfill at (109,109) had a flat, saturated terracotta top (sRGB about 197,101,68) on a stepped
  mound of green, grey, tan and brown bands. The builder asks for a grey tip (`#8c8a80`), but `kit.ts` `gradeCol` treats
  any pale neutral flat surface above ground level as a roof and recolours it with one of eight roof hues, here
  terracotta. A rubbish tip with a clay lid looks like a sports court.
- **Now:** `landfill: keepColours(buildLandfill)` (the same wrapper the famous buildings use) and the tip colour is a
  dusty `#a39478` (was `#8c8a80`).
- Test: `src/__tests__/landfillTip.test.ts` (tip colour is the authored one on seven different tiles).

### 3. Landfill tip reads as a rubbish tip (`buildings/utilityPlants.ts`)

- While the mound is still being filled (`steps < 5`, not boarded) the crown carries five refuse heaps (dark grey, tarp
  blue, brown, bag white, dark grey; sizes 0.075..0.145 by 0.06..0.12 by 0.022..0.044, positions from `lot.r`) and a
  yellow bulldozer with a dark blade. All of it sits inside the existing `detail()` block, so it is near-LOD only.
  A capped mound (`steps >= 5`, green cover) stays clean.
- **Cost:** about +70 triangles per landfill, near only. Whole-scene triangles on the `util` shot: 813,069 before and
  813,169 after (+0.01%).
- Test: `landfillTip.test.ts` (tarp-blue heap tops exist on an open tip, none on a capped one).

## Numbers (production build, triangles / draw calls)

| Shot | Baseline | After | Note |
|---|---|---|---|
| coast (116,126,1.2) | 687,012 / 149 | 687,112 / 149 | +100 tris (landfill heaps are in range) |
| closeup (118,125,2.6) | 619,753 / 125 | 619,753 / 125 | identical |
| wide (128,124,0.55) | 407,215 / 185 | 407,215 / 185 | identical (near-only detail culled) |
| night (116,124,1.5, 0.92) | 677,717 / 156 | 677,817 / 156 | +100 tris, same cause |
| util (115,115,1.3) | 813,069 / 159 (survey2) | 813,169 / 159 | landfill |

Evidence: `captures/after1/head_{util,coast,closeup}.png`, `captures/after2/head_{coast,wide,night}.png` against
`captures/survey2/head_util.png` and `captures/art-review/baseline/head_*.png`.

## Tests

- `npx tsc --noEmit`: clean.
- New: `quayPromenade.test.ts` (4 tests), `landfillTip.test.ts` (2 tests): pass.
- Existing, one file per command with `--maxWorkers=1`: `utilVisual.test.ts` (7), `civicWaterfront.test.ts` (4),
  `graphicsMeshAndCache.test.ts -t quay` (1), `render3d_tier5_adversarial.test.ts -t T5-01` (zero coplanar triangles, run
  twice, once after each change set), `perfBudget.test.ts` (18), `industrialVariety.test.ts` (5),
  `ruralUtilityVariety.test.ts` (9), `kineticInfra.test.ts` (20): all pass.

## Looked at and left alone on purpose

- **Grand Central, town hall plaza, museum, opera, stock exchange, university:** silhouettes survive at zoom 1.0 and
  the lit night read is strong. No change.
- **Container port, freight depot, warehouses (133..136,111..113):** yard markings, truck bays, cranes and containers
  are already there; colour is varied, not beige-grey.
- **Sewage works, water tower, wind turbine, power plant:** small but correct, readable at zoom 1.3.
- **Remote settlements (188,195) and (188,63):** a clear identity of their own (paved plaza streets, village roofs,
  walls and gate, mage tower, shrine, fields, playground). Left alone.
- **Quay colour:** kept (see change 1).
- **Night:** nightlife and landmark glow need no work; the emissive bands were not touched.

## Found but not in my files

- `buildings/archetypes.ts:681` `marinaPontoons`: the leisure-marina pontoons are pale, thin and low-contrast on the
  turquoise shallows; at zoom 1.2 to 1.4 they read as scratches. A darker deck and a wider finger would show them.
- `buildings/kit.ts` `gradeCol` (ground role): pale neutral concrete pads of utility yards are recoloured terracotta,
  green or brown (the substation at (113,118) has a terracotta yard). Fine for houses, odd for transformer yards.
- The water tower at (128,110) stands on a floating grass pad with a grey inverted-pyramid skirt under it (terrain pad
  cut where the tile is one level lower than its neighbours); visible in `util` and `pp` shots. Probably `terrain3d.ts`.
- A long slab with a white lid and a green-grey wall lies on the north-east hill above the tunnel (visible top right of
  `wide`, `east` and `ind` captures). I could not tie it to a structure tile; not a building in the showcase index.
