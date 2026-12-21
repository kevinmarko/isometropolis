# Crisp and clean picture (Retina resolution, tighter shadows, edge accent, cleaner grade)

Why: the player asked for the 3D city to look crisp and clean on their Mac. After the MSAA pass (PR #179) and the
sharpen (PR #183), the biggest remaining blur was resolution: high quality drew the scene at 1 pixel per screen
point, so a Retina screen stretched each pixel over 2x2. Design: `docs/superpowers/specs/2026-12-21-crisp-clean-graphics-design.md`,
plan: `docs/superpowers/plans/2026-12-21-crisp-clean-graphics.md` (eight parallel workstreams).

## What the player sees

- **Full Retina sharpness on high** (`postfx/adaptiveResolution.ts`, `ResolutionGovernor`). High renders at up to the
  screen's own density (capped at 2x). When frames slow it steps down 2 -> 1.75 -> 1.5 -> 1.25 -> 1 and climbs back
  when calm, so it never stutters for long. A step that does not speed frames up is undone (a city slowed by the
  simulation does not go blurry for nothing). Bloom stays at half the CSS viewport so the night glow keeps its size.
  The MSAA sharpen lightens as resolution rises (0.4 at 1x, 0.2 at 2x).
- **Tighter shadow edges** (`perf/shadowFit.ts` `shadowBaseRadiusFor`): PCF radius 3.2 -> 1.8 on high, 1.8 -> 1.2 on
  medium. The fitted shadow window already snapped to whole texels (now pinned by a test).
- **Edge accent** (`postfx/edgeAccent.ts`, high with MSAA): a 1-pixel darkening on the near side of a depth step, so a
  roof against the street far below separates cleanly. One screen point wide at every resolution step (two render pixels at 2x), darkening 12% at full strength. Full at zoom 1.0 and above, faded out below 0.75 and at night.
  Never on the sky. Reads the resolved MSAA depth that GTAO uses; not built on the SMAA fallback.
- **Cleaner corner shading** (`postfx/sharedDepthGtao.ts` `gtaoSizeFor`, `gtaoParams`): GTAO at full composer
  resolution up to 1.25x, half above, with an edge-preserving denoise; 8 samples at every step so a resolution step
  never recompiles the shader.
- **Cleaner grade** (`computeEnvironmentLightingInto`): contrast 0.08 -> 0.12, vignette 0.16-0.20 -> 0.09-0.17, haze
  starts further from the camera by day, bloom radius 0.38-0.50 -> 0.25-0.35. Night fog is unchanged.
- **Calmer wide zoom** (`buildings/kit.ts` `windowRows`, `roads/surfaceRoads.ts`, `vegetation3d.ts` `farTreeColour`):
  far-LOD windows are grouped into 3-floor bands instead of 1 px stipple, lane dashes (0.3 px wide at zoom 0.55) draw
  only above zoom 0.75, and far trees take 70% of their colour from their stand.
- **Sharp district labels** (`districtLabels3d.ts`, `crispText.ts`): the label atlas repaints at the renderer pixel
  ratio (1, 1.5 or 2).

## Switches (all default on; `false` restores the previous behaviour exactly)

| `__perfAB` flag | Part |
|---|---|
| `adaptiveRes` | Retina resolution and governor (off: renderer 1.25, composer 1 on high) |
| `crispShadow` | Shadow PCF radius |
| `edgeAccent` | Edge accent pass |
| `gtaoCrisp` | GTAO size and denoise |
| `cleanGrade` | Grade, haze and bloom numbers |
| `wideCalm` | Far-LOD windows, lane dashes, far tree colour |
| `crispText` | Label atlas pixel ratio |

Console: `__isoResForce = 1.5` pins the resolution, `__isoEdgeAccent = 0..1` sets the accent strength,
`__isoDebug.stats3D().resolution` shows the governor. `shotMode(true)` holds the resolution steady.

## Measurements

Captured with `node tools/artReview.mjs --shots closeup,coast,night,wide --base 0f9fd86 --dpr 2 --metrics --freeze`
(SwiftShader, 2880x1800; see `docs/perf/crispness.md`). Base is main before this work, which composes at 1x on a 2x
page; head composes at 2x.

| Shot | Edge gradient base -> head | Mean luma | Bright share |
|---|---|---|---|
| closeup | 6.22 -> 10.70 (+72%) | -4.1% | 1.2% -> 3.2% |
| coast | 5.19 -> 10.49 (+102%) | -3.3% | 1.7% -> 4.5% |
| wide | 4.01 -> 8.10 (+102%) | -3.1% | 2.3% -> 4.1% |
| night | 4.73 -> 6.61 (+40%) | +6.0% | 1.1% -> 2.5% |

The bright share rise is lane markings, crosswalks and white roofs no longer blurred into the asphalt; no clipped
areas were seen in the crops. Triangles: unchanged except wide -1.5% (far window bands).

## Tests

`adaptiveResolution.test.ts` (23), `crispShadow.test.ts` (7), `edgeAccent.test.ts` (19), `gtaoCrisp.test.ts` (7),
`cleanGrade.test.ts` (4), `wideCalm.test.ts` (9), `crispText.test.ts` (4), `imageMetrics.test.ts` (6); expectations in
`composerAa.test.ts` and `aaSharpen.test.ts` follow the 2x composer.

## Known limits

- Real-GPU cost is not measured. At 2x the composer has 4x the pixels and GTAO runs at one sample per screen point;
  the governor protects the frame rate but a weak GPU will settle lower (it starts at 2x and drops one step per
  ~65-frame block, so 15-25 s at launch). Measure with `npm run perf:bench -- --ab aa --tier high` on the Mac.
- Memory: 4x MSAA half-float at 2880x1800 is roughly 190-285 MB of render targets. The governor watches frame time,
  not memory; a pixel cap for 5K screens is a possible follow-up.
- No edge accent on high's SMAA fallback (the depth would be read from the target being written).
- wideCalm rounds a far window cell's lit share to quarters, so a cell with one lit pane in twelve reads unlit.
- Light dots with a pixel size floor (`lightDots.ts`) are half as big on screen at 2x.
