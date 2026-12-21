# perfbench: frame-time benchmark for a real GPU

The perf work so far was measured headless on SwiftShader (software GL), where only triangle and draw-call counts
mean anything. `tools/perfbench.mjs` measures frame time, CPU ms and GPU ms for the six bookmarks, with a set of
`__perfAB` switches off versus the default (all on). `--ab` picks the set (see "A/B sets"): the perf-internals switches
(the default), the anti-aliasing alone (`aa`), or everything the 3D polish pass added (`polish`).

## Run it on a Mac

```sh
npm ci
npm i --no-save playwright          # the repo does not depend on Playwright; skip if you already have it (or set PLAYWRIGHT_PATH)
npx playwright install chromium     # only if Google Chrome is not installed
npm run build
npm run perf:bench
```

On macOS it uses the installed Google Chrome (`channel: 'chrome'`) with Metal ANGLE, falling back to Playwright's
Chromium, and runs **headed** (headless may silently fall back to software GL). A browser window opens and stays
in the foreground while it runs; do not cover or minimise it (occluded windows throttle rAF).

Options (pass after `--`, e.g. `npm run perf:bench -- --shots closeup,wide --frames 600`):

| option | meaning |
|---|---|
| `--url <url>` | use a running server (localhost only) instead of `vite preview` on `dist/` |
| `--shots <spec>` | names from the default set (`closeup,wide`) or `name:x,y,zoom,day;...` |
| `--frames <n>` / `--warmup <n>` | measured frames (300) / warm-up frames (60) |
| `--tier low\|medium\|high` | quality tier via `__isoDebug.setQuality3D` (default: the page's own tier; `--ab aa` and `--ab polish` read it from the page and re-apply it to rebuild the composer) |
| `--ab perf\|aa\|polish` | what the "off" baseline switches off (default `perf`), see "A/B sets" |
| `--no-ab` | skip the off baseline, measure only the default |
| `--dpr <n>` | device scale factor (2 on macOS, 1 elsewhere); Retina 2x is the real cost |
| `--headless`, `--vsync`, `--no-chrome`, `--day-speed`, `--out`, `--port` | see the header of the tool |

Results go to `captures/perfbench/perfbench-<timestamp>.{json,md}` (`captures/` is git-ignored).

## A/B sets

Every set measures the same six bookmarks and two scenarios; only what the `off` rows switch off differs.

| `--ab` | `off` rows | applied by |
|---|---|---|
| `perf` (default) | the perf-internals switches in the fixed `OFF_PERF` list of the tool (`farTrees` ... `dynShadow`). It leaves the 3D polish switches **on** | `__perfAB` + `invalidateAll()` |
| `aa` | anti-aliasing off: `window.__isoAaForce = 'off'` and `__perfAB.composerAa = false` | then `__isoDebug.setQuality3D(tier)`, which rebuilds the composer |
| `polish` | all six 3D polish switches `false`: `composerAa`, `roadWear`, `meadowTint`, `grassTufts`, `floodWash`, `waterSatCap` | `invalidateAll()` for the rebuild ones, and `setQuality3D(tier)` so `composerAa` takes effect |

For `aa` and `polish` the tool needs the tier to re-apply: it is `--tier`, else read from the page (`r3d().quality`). The
`on` rows go through the same re-apply, so both sides pay the same composer rebuild. `--ab aa` refuses `--tier low`
(the low tier has no composer; its canvas MSAA is a context setting the switches cannot turn off).

## Checking the anti-aliasing on a Mac

The MSAA scene pass (high) and the SMAA pass (medium) were only seen on SwiftShader. Run these on the Mac, plugged in,
with the browser window kept in the foreground:

```sh
npm run build
npm run perf:bench -- --ab aa --tier high   --frames 600     # default (msaa, 4 samples) versus AA off
npm run perf:bench -- --ab aa --tier medium --frames 600     # default (smaa) versus AA off
npm run perf:bench -- --ab polish --tier high --frames 600   # everything the polish pass added, for the overall picture
```

(`--shots closeup,downtown,wide` makes a run about half as long.) The report header says what the page really ran:

- `AA (default run)`: the mode, the sample count and the GPU's `MAX_SAMPLES` from `stats3D().aa`, a loud
  `FELL BACK from MSAA to SMAA: <reason>` if the runtime health check rejected the multisampled path, and an **estimate**
  of the MSAA colour + depth memory (MB). The estimate is computed by the tool from the scene target size (the canvas's CSS
  size times the tier's composer scale: 1 on high), the sample count and 12 B per sample (8 B RGBA16F colour + 4 B depth) plus
  12 B per pixel for the resolved colour and depth. It is not read from the driver: for a real number compare Chrome's
  Task Manager (Shift+Esc) GPU-process memory with `window.__isoAaForce = 'off'` and without, after `setQuality3D('high')`.
  The design predicted about 124 MB on a 1920x1080 target (about 78 MB at the 1440x900 default viewport).
- `AA (off baseline)`: should read `off`.

Each table gains a `delta ms` row (on minus off, positive = the default costs more) beside the percentage row, and the
report ends with a `Checks` section that scores the checklist below as PASS / FAIL / WARN / n/a. It is advisory:
differences under about 5% are noise, and `n/a` means the tool could not judge (no GPU timer query, or rAF pinned to
the display refresh, in which case read the GPU column).

### Acceptance checklist

- [ ] `GL renderer` in the header is the Apple GPU (`ANGLE (Apple, ANGLE Metal Renderer: ...)`), not SwiftShader.
- [ ] **high**: the `frame med` and `gpu med` `delta ms` is at most **+1.5 ms** in every shot and scenario.
- [ ] **medium**: the same `delta ms` is at most **+0.6 ms**.
- [ ] `stats3D().aa` reads `msaa` with `samples: 4` on high and `smaa` on medium (header line `AA (default run)`, or
  `__isoDebug.stats3D().aa` in the console of the real game), and has no `fallback` key.
- [ ] No console warning. The runtime health check reads 16 pixels back in the first three frames, so Chrome may print
  its own `GPU stall due to ReadPixels` notices once; the tool ignores those. A warning that starts with
  `Multisampled anti-aliasing (MSAA) failed` is the real alarm (see below).
- [ ] The picture is not black or garbled and edges are smoothed on high (a black frame with no error is exactly what the
  health check exists to catch).
- [ ] The escape hatch works: in the game's console `window.__isoAaForce = 'smaa'; __isoDebug.setQuality3D('high')`
  switches high to SMAA (`stats3D().aa.mode === 'smaa'`), and `delete window.__isoAaForce; __isoDebug.setQuality3D('high')`
  brings MSAA back.

### If MSAA is rejected on this GPU

For the first three frames after a high-tier MSAA composer is built (start-up, and every switch to high) the renderer
checks, in the same task as the render: `getError()` (drained before the render, so only errors from the render itself
count), `checkFramebufferStatus` of the multisampled framebuffer three made for the scene pass and of the single-sample
framebuffer it resolves into, and 16 single-pixel `readPixels` from the canvas (a frame that reads exactly zero
everywhere is black: the grade pass cannot lift a black input). On any failure it warns once, sets a sticky
`msaaDisabled` flag, rebuilds the composer with SMAA, redraws the frame, and reports the reason in
`stats3D().aa.fallback`. It then stays on SMAA until the page is reloaded; `__isoAaForce = 'off'` and `'smaa'` still
apply, `'msaa'` does not override it. After the third healthy frame the check is gone and costs nothing. It does not
run on low, on medium, or when `__isoAaForce` or `__perfAB.composerAa` picks another mode. The bench warm-up (60 frames)
is longer than the check, so the probed frames are not measured. If a run shows a fallback, copy the `FELL BACK` line
or `stats3D().aa.fallback` into the report: it names the failing check.

## Reading the numbers

First check the header lines: **GL renderer** must be your GPU (e.g. `ANGLE (Apple, ANGLE Metal Renderer: Apple M2 ...)`).
If it says SwiftShader/llvmpipe the tool prints a warning and the times are meaningless.

For each shot there are two scenarios, each measured off versus on, with a `change` row (negative is faster):

- **Static**: frozen day time. Shadow refreshes should be near zero with the optimisations on.
- **Day cycle**: the clock advances (`--day-speed`, default 0.014 day/s, per-frame step capped at 50 ms), so the sun moves and the shadow map refreshes.
  This is where `shadowSun` / `shadowFit` / `shadowRes` show up.

Columns:

- **frame med / p95**: `requestAnimationFrame` deltas. vsync caps these at 16.7 ms (60 Hz) or 8.3 ms (120 Hz) and hides
  headroom, so the tool launches Chrome with `--disable-gpu-vsync --disable-frame-rate-limit`. If your deltas still sit
  at exactly 16.7/8.3, ignore them and use the CPU and GPU columns. p95 is the stutter number; a p95 far above the
  median means periodic spikes (shadow refreshes, chunk rebuilds).
- **cpu med**: `Renderer3D.lastFrameMs`, the CPU time inside `render()` (culling, scene update, draw submission).
  It does not include GPU execution, which on a GPU-bound frame is hidden from the CPU.
- **gpu med**: GPU time of the whole `Renderer3D.render` (shadow pass plus the composer chain), from
  `EXT_disjoint_timer_query_webgl2`. `n/a` means the extension is unavailable; discarded disjoint samples are in the
  JSON (`disjoint`). A frame is roughly `max(cpu, gpu)` when pipelined: if gpu > cpu you are GPU-bound (triangles,
  fill, shadows, post), otherwise CPU-bound (draw calls, culling).
- **triangles / calls**: from `renderer.info` of the last render call of each frame (median). These are the
  deterministic numbers and match the SwiftShader measurements.
- **static shadow/N**: frames that re-rendered the static sun shadow map, from the renderer's own counter.
- **moving-caster map/N**: frames with the per-frame vehicle/people shadow map live (`__perfAB.dynShadow`, near zoom only). That map re-renders every frame by design, so it is not counted as a static refresh.
- **GPU ms** is best read as off vs on. On Metal ANGLE the timer query can span pipelined work, so it can exceed the rAF frame time.

Noise: run on AC power, close other heavy apps, and repeat; differences under about 5% are within run-to-run noise.
