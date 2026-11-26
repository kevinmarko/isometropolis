# perfbench: frame-time benchmark for a real GPU

The perf work so far was measured headless on SwiftShader (software GL), where only triangle and draw-call counts
mean anything. `tools/perfbench.mjs` measures frame time, CPU ms and GPU ms for the six bookmarks, with every
`__perfAB` optimisation off versus the default (all on).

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
| `--tier low\|medium\|high` | quality tier via `__isoDebug.setQuality3D` |
| `--no-ab` | skip the all-off baseline, measure only the default |
| `--dpr <n>` | device scale factor (2 on macOS, 1 elsewhere); Retina 2x is the real cost |
| `--headless`, `--vsync`, `--no-chrome`, `--day-speed`, `--out`, `--port` | see the header of the tool |

Results go to `captures/perfbench/perfbench-<timestamp>.{json,md}` (`captures/` is git-ignored).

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
