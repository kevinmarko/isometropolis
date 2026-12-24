# Forest stands and clearings (2026-11-30)

**Problem (art review, `wide` bookmark):** away from the city the land read as wallpaper: one even, speckled
green. At wide zoom a far tree is ~5 px, a bipyramid with a sunlit yellow-green top and a dark side. Colour
(`LEAF[hash]`, 5 greens) and species (conifer vs broadleaf) were picked **per tree**, and every `forest` tile
was a dense stand. Per-tree randomness turns into high-frequency speckle at that size, and averaged over any patch it
is the same mid-green everywhere. Forests seen from the air are a patchwork of stands instead.

**Change (`vegetation3d.ts`, `forestStand()`):** variation moved from per tree to per area. Three low-frequency
`fbm2` fields (~15-25 tile features), smoothstep ramps on the fields' quartiles (~0.37 / 0.61) so stands blend:

| field | effect |
|---|---|
| `conifer` / `broad` (stand, freq 0.045) | forest and hill tiles lean to conifers (pine bias +0.7, more and bluer-dark pines, `PINE_STAND`) or to broadleaf (−0.3); about a quarter of the land each |
| `tint` (freq 0.06) | broadleaf canopy pulled 65% toward a stand colour from deep green (`STAND_DEEP`) to young yellow-green (`STAND_YOUNG`). 50% was too subtle under the distance haze at wide zoom |
| `clearing` (freq 0.11) | forest tiles outside grove cores thin to 0-1 trees: meadow openings |

Visual only: tiles keep their terrain, so lumber, fertility and pathing are unchanged. Park trees are untouched.

**Cost:** whole-map vertices 16.54M → 15.36M (−7.1%, from clearings and more of the cheaper conifers); no new
draw calls, materials or batches. Per-view triangles: `wide` −0.9%, forest near view −4.4%.

**Captures:** `node tools/artReview.mjs --shots "forestNear:88,96,0.9,0.38,0;wide;forestFar:88,96,0.6,0.38,0" --base <ref> --freeze`
((88, 96) is the densest forest block of the showcase map).

**Not done / ideas:**
- Seasons: vegetation ignores `ctx.season` (snow is shader-side). Autumn foliage on broadleaf stands (the `tint`
  field could pick which stands turn first) would be the next big seasonal win.
- Grass far from the city is still one flat green: a matching low-frequency meadow tint on the ground batch.

**Later (2026-12-23):** tree placement, sizes and crown shapes were reworked under `__perfAB.gfxForest`; see `graphics-five-areas.md`. The stand fields above still apply.
