# AD11: building fabric (residential and commercial, the everyday city)

Branch `art/fabric`. Files touched: `src/render3d/buildings/kit.ts`, `modular.ts`, `archetypes.ts`; new test
`src/__tests__/buildingFabricArt.test.ts`. Nothing outside the building-fabric files was edited.

## Verdict on the starting look

Already strong and mature: dense shopfront units with awnings, area-scaled roof fill, Art Deco setbacks, a stratified
wall/roof/ground colour grade, warm/cool night windows, a zero-repeat variety lattice. The brief's six hypotheses were
checked against the captures and the code; only three held up, so only three things were changed.

| Hypothesis | Finding | Action |
|---|---|---|
| Ground floors straight from pavement to windows | Plinth, fascia, awnings and entrances exist; what is missing is a *value* step, so the ground storey and the floors above are one flat wall tone | **Changed**: base-course tone |
| Roofs are plain lids | Short blocks are well covered (fill, presets). Tall blocks (8+ floors) only had a 0.075 x 0.052 stair box, about 4 px | **Changed**: plant-room penthouse |
| Neighbouring lots repeat | Selection logic is fine. The one real repeat is old-town: rows of 5-6 apartments / shop-houses with the *same* terracotta hip roof | **Changed**: terracotta family + roof form |
| Dark facades / window grid monotony | Window rows already break up (6% alt panes, per-floor lit coherence). Dark walls read fine against the sky | Left alone |
| Terracotta next to teal as a repeated tic | `ROOF_HUES` pairs are a deliberate toy-city grade and look good in the captures | Left alone |
| Night window colour temperature | Residential already warm, offices cool-cream, dark lots emit nothing | Left alone |

## Changes

### 1. Old-town roofs: a patchy tile range instead of one orange stamp
- `kit.ts` `P.oldTownRoof`: 5 tones within about luma 115-122 -> 8 tones, adding `#cf8052` (sun-washed), `#92473a`
  (deep fired), `#c58a5e` (pale clay). Luma range 90 to 150.
- New `terracottaRoof(lot, salt = 1229)` picks one tone per lot through `stratifiedIndex` (the same zero-8-neighbour-repeat
  lattice the wall grade uses), so no lot shares a tile tone with any of its neighbours.
- `modular.ts`: the fixed `P.terracotta` roofs on the medieval house (era >= 2), the historic apartment (insula), the
  market, the era-2 bank and the medieval emporium now call `terracottaRoof(lot)`. The medieval townhouse bays pick
  `P.oldTownRoof` per bay (was one flat `P.terracotta`). Thatch (era 1) is unchanged.
- `archetypes.ts` `buildMixedUse` old-town: roof form was always `hip`; now hip 50% / clipped gable 28% / gable 22%
  (`r(1920)`), pitch height 0.09-0.13 (was fixed 0.10), gable wall coloured to match. Tone per lot as above.
- Also helps `ruralVariants.ts` and `sc3kVariants.ts` (not mine) which read the shared palette.

### 2. Base course on masonry blocks
- `windowedBlock` (kit.ts): for blocks of 3+ floors with bands on and not boarded, the single wall box is split at the
  underside of the string course into a ground-storey box and a shaft box. The ground storey takes
  `baseStoreyCol(wall)`: the *graded* wall colour shaded x0.72 (pale walls) to x0.80 (dark walls), so it is a step
  deeper but never a black band. The joint is hidden by the existing fascia band.
- The base is shaded from `cityWall()` and drawn with `Frame.plain`, so it keeps the same hue as the floors above
  (shading first would push a pale wall under the grade's pale-neutral threshold and change its hue).
- It is recessed 2.5 mm so a neighbouring block sharing the wall plane (civic wings, towers in a podium) keeps winning the
  overlap and the T5-01 coplanar rule holds. Without the recess `hoover_deco_factory`, `antwerp_dome_terminus` and
  `paris_renaissance_hall` failed the flicker test.
- Pinned brick_art_deco level-3 silhouettes (`legacyClutter`) are exempt: their exact vertex counts are a guard test.
- Cost: one extra 5-face box per block, about +30 vertices, which is nothing against about 5k per building.

### 3. Plant-room penthouse on tall roofs
- `emitRoofClutter` (non-legacy path): for floors >= 8, not boarded, not industrial, roof at least 0.42 x 0.38,
  80% of seeds. A plant room about 0.2 x 0.17 x 0.05-0.07 takes the right-hand side of the roof, tried in two slots
  (behind the stair box, then the front-right) against the `used[]` footprints so it never overlaps a preset.
- Near LOD: wall-coloured block, pale coping lip, four louvre panels (steel, near-only), a fan, and either the old
  water tank (era <= 4 when the roof rolled one) or the aviation mast (beacon stays 0.90-2.0, only when lit).
  Far LOD: one raised patch (no new far geometry beyond a quad).
- It replaces the front-right mast/tank slot (`usesFrontRightCorner`) and carries that item itself, so rooftops are not
  busier, only better organised.
- Registered as an `item:true` clutter record (the same mechanism `emitRoofFill` uses), so a block built later on the same
  roof cuts it (verified by test; no penthouse floating inside a taller tower).

### 4. Wide-zoom moire on curtain-wall towers (lead from the Light director)
Real defect, found in code (not seen in a capture; no capture budget was left for it):
- `kit.ts` `curtainTower` and `modular.ts` crown tower (`CROWN_GLASS_MULLION`) wrote one 7 mm mullion strip per bay
  straight into the solid batch with no LOD scope, so the strips drew at every zoom. At wide zoom (0.55, about 44 px per
  tile) each is 0.3 px wide and 4 px apart, which aliases into diagonal stripes over the far window bands.
  Both are now wrapped in `detail()` (near LOD only); the far LOD keeps the window bands alone.
- `archetypes.ts` finned office (`buildFinOffice`): the `farOnly` per-fin faces (8 mm wide, every 0.06) had the same
  problem, so they were removed; the near fins (`detail()`) are unchanged. The far LOD loses a few quads per face.
- Guard: `buildingFabricArt.test.ts` builds a curtain tower with LOD batches and asserts mullion-sized slivers exist in
  the near LOD and none in the far LOD.

## Numbers (one capture run, three shots, `captures/r1/`)

| Shot | Tris before | Tris after | Draw calls before / after |
|---|---|---|---|
| downtown (120,120 z1.65) | 705,718 | 706,287 (+0.08%) | 138 / 138 |
| closeup (118,125 z2.6) | 619,753 | 620,292 (+0.09%) | 125 / 125 |
| eastres (147,131 z1.5 rot3, custom baseline) | 471,813 | 472,023 (+0.04%) | 124 / 124 |

Well under the 3% budget.

## What the captures show
- downtown / closeup: the ground storey of 3+ floor blocks stands on a darker base course (long brick blocks and the pale
  teal slabs read as sitting on a base, not just starting at the pavement); the big green-glass office gets a plant room.
- eastres: the old-town shop-house row has a spread of roof tones (deep fired to pale clay) instead of one orange.
- The plant room is small at these zooms (a few pixels) and most visible on 8+ floor roofs.
- The mullion moire fix is not visible in these shots (it is a wide-zoom problem); it is verified by test only.

## Left alone on purpose
- `ROOF_HUES` rainbow roofs and `WALL_HUES`: the toy-city grade the brief says to keep.
- Shopfront / awning / entrance machinery, window grids and night window mix.
- Registry and spatial variety: already stratified and tested (`antiClustering700`).
- Wide-zoom far LOD.

## Tests
- New `src/__tests__/buildingFabricArt.test.ts` (6 tests, about 0.3 s): neighbour-distinct terracotta, tone range,
  base-course colour and exemptions, penthouse presence and dark-roof emissive, penthouse cut when covered.
- Guard tests re-run: `buildingVariety`, `sc3kZoningAndVariety` (legacy counts unchanged), `realWorldBuildings` (871),
  `homeVariety`, `rciExpansionVariety`, `antiClustering700`, `perfBudget`, `districtProps`, `midBlockZoning`.
