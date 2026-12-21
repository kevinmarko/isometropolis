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

- PR #183 (sharpen strength 0.4), `closeup` shot: edge gradient **10.94 -> 13.21** (about +21%), mean luma flat.
- `feat/graphics-visual-atmosphere` (`--dpr 2 --metrics --freeze` on Apple M4 Metal, `graphics-pass-v3`):
  - `coast`: sharp **10.43 -> 10.43** (+0.0%), mean **104.07 -> 103.82** (-0.2%), bright 4.3% -> 4.3%, tris 691,952 -> 695,712, calls 146 -> 147.
  - `closeup`: sharp **10.62 -> 10.62** (-0.0%), mean **97.74 -> 97.73** (-0.0%), bright 3.2% -> 3.2%, tris 614,870 -> 618,670, calls 123 -> 124.
  - `wide`: sharp **8.05 -> 8.05** (+0.0%), mean **105.68 -> 105.54** (-0.1%), bright 4.1% -> 4.2%, tris 416,136 -> 417,994, calls 182 -> 182.
  - `night`: sharp **6.63 -> 6.62** (-0.2%), mean **47.48 -> 49.15** (+3.5% from waterfront harbor & bridge light reflections), bright 2.4% -> 2.5%, tris 708,113 -> 711,957, calls 154 -> 155.
- `render3d/graphics-pass-2` (`--dpr 2 --metrics --freeze` on Apple M4 Metal vs `main` `38369c4`):
  - `closeup`: sharp **10.62 -> 10.62** (-0.0%), mean **97.73 -> 97.84** (+0.1%), bright 3.2% -> 3.2%, tris 614,744 -> 615,542, calls 124 -> 124.
  - `coast`: sharp **10.43 -> 10.46** (+0.3%), mean **103.82 -> 103.92** (+0.1%), bright 4.3% -> 4.3%, tris 691,786 -> 692,584, calls 147 -> 147.
  - `golden`: sharp **9.82 -> 9.85** (+0.3%), mean **80.77 -> 82.38** (+2.0%), bright 0.3% -> 0.4%, tris 696,105 -> 696,903, calls 158 -> 158.
  - `night`: sharp **6.61 -> 6.62** (+0.1%), mean **48.95 -> 48.59** (-0.7%), bright 2.5% -> 2.5%, tris 707,977 -> 708,777, calls 155 -> 155.
  - `wide`: sharp **8.05 -> 8.07** (+0.3%), mean **105.54 -> 105.56** (+0.0%), bright 4.2% -> 4.2%, tris 416,038 -> 416,442, calls 182 -> 182.

## Real-GPU Mac benchmark (`perf:bench -- --ab aa`, Apple M4 Metal, `1440x900 @2x`)

- **`high` (`msaa/4`, `MAX_SAMPLES=4`, ~203.6 MB est., 0 MSAA fallbacks, 0 warnings/errors):** static median frame / CPU / GPU ms (`aa off` -> `aa msaa/4`): `closeup` 11.90->16.60 / 10.70->15.15 / 20.82->29.39; `downtown` 12.80->18.20 / 11.40->16.50 / 22.58->32.84; `coast` 13.40->18.40 / 11.70->16.50 / 23.80->33.23; `night` 14.20->19.10 / 12.65->17.30 / 42.97->57.10; `wide` 7.30->11.00 / 2.20->2.40 / 21.79->31.43; `wide04` 9.80->16.55 / 2.40->2.60 / 22.77->32.37. Note: the advisory `<= 1.5 ms` AA delta threshold from `perfbench.md` failed at 2x Retina MSAA (`+4.70` to `+6.75 ms` rAF; `+8.57` to `+14.13 ms` GPU), and `MAX_COMPOSER_PIXELS = 6_000_000` caps supersampling cleanly at 5K.
- **`medium` (`smaa/0`, 0 warnings/errors):** static median frame / CPU / GPU ms (`aa off` -> `aa smaa`): `closeup` 3.80->5.55 / 2.60->3.90 / 7.41->9.69; `downtown` 5.60->6.55 / 4.00->4.40 / 9.48->11.74; `coast` 5.60->6.90 / 3.65->5.30 / 9.62->11.77; `night` 6.30->7.50 / 4.70->5.90 / 15.23->17.70; `wide` 6.30->5.90 / 2.55->2.30 / 7.08->11.15; `wide04` 8.45->8.40 / 2.50->2.80 / 6.50->7.85. Note: the advisory `<= 0.6 ms` AA delta threshold failed on `closeup` (`+1.75 ms` rAF) and `wide` (`+4.07 ms` GPU).
