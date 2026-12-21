# Measuring crispness

`tools/artReview.mjs` can put numbers on "sharper" so a graphics change is shown with a measurement, not only a picture.

## Run it

```bash
# before/after of the working tree against main, at Retina pixel density, with numbers
node tools/artReview.mjs --base origin/main --dpr 2 --metrics --freeze --shots closeup,downtown,wide

# only measure the working tree (no base), default density
node tools/artReview.mjs --metrics --shots closeup
```

- `--dpr <n>`: device scale factor of the capture page (default 1, today's behaviour). The game reads
  `min(devicePixelRatio, 2)` for the WebGL canvas and the overlay canvas (`src/main.ts`), so `--dpr 2` renders and
  captures what a Retina player sees: PNGs are 2880x1800. `--crop` stays in 1440x900 page pixels and is scaled
  automatically. Captures at dpr 2 take roughly 4x the SwiftShader time.
- `--metrics`: measures every captured PNG and writes `metrics.json` in the output dir; prints a table
  `shot | side | sharp | mean | sd | bright`, and with `--base` a second table of head-vs-base deltas in %.
- Use `--freeze` for comparisons so cars, people and water do not move between base and head.

The measured region is `--crop` if given, otherwise the middle of the page (x 20-80%, y 18-88%) because the HUD
bars and panels sit around the edges (`shotMode` closes dialogs; it does not hide the HUD). Compare numbers only
between runs that used the same shots, crop and dpr.

## What the numbers mean

The maths lives in `tools/imageMetrics.mjs` (`edgeMetrics`, unit-tested in `src/__tests__/imageMetrics.test.ts`).
All use Rec.709 luma (0..255).

| column | meaning | good |
|---|---|---|
| sharp | edge gradient: mean of `abs(luma(x+1,y)-luma(x,y))` and `abs(luma(x,y+1)-luma(x,y))` over all pixel pairs in the region | higher = crisper edges |
| mean | mean luma | stays flat (about +/-1%); a shift means the change altered brightness, not only sharpness |
| sd | standard deviation of luma | moves a little with sharpness; a big jump may mean grain, halos or ringing |
| bright | share of pixels with luma > 200 | stays flat; a rise can mean blown-out highlights or bright halos |

Caveats: `sharp` also rises with real extra detail (more windows, more noise), so read it next to the picture
and the sd. Absolute values depend on the scene and dpr; only deltas between base and head are meaningful.
Doubling dpr lowers `sharp` per pixel because edges spread over more pixels, so do not compare across dpr.

## Reference row

PR #183 (sharpen strength 0.4), `closeup` shot: edge gradient **10.94 -> 13.21** (about +21%), mean luma flat.
