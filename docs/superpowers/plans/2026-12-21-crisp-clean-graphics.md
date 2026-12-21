# Crisp and clean 3D picture - implementation plan

> **For agentic workers:** eight workstreams run in parallel, each in its own git worktree. Do not commit, do not run
> the full suite, do not start a dev or preview server. Write your report to the report path in your brief.

**Goal:** remove the remaining softness from the 3D picture on high quality without a felt frame-rate cost.

**Architecture:** each workstream adds a small module under `src/render3d/postfx/` (or edits only its named region),
exposes an A/B switch in `PerfAB` (`src/render3d/perf/perfFlags.ts`, one new optional boolean each), and is wired into
`Renderer3D` (`src/render3d/renderer3d.ts`) in the region named below. The lead merges the worktrees, resolves
overlaps in `renderer3d.ts` and `perfFlags.ts`, captures before/after and runs `npm run check`.

**Tech stack:** TypeScript, three@0.170 (WebGL2, EffectComposer), vitest (no jsdom; stand-in renderers via
`Object.create(Renderer3D.prototype)` as in `src/__tests__/aaSharpen.test.ts` and `composerAa.test.ts`).

**Spec:** `docs/superpowers/specs/2026-12-21-crisp-clean-graphics-design.md`

## Global constraints

- Low quality unchanged. Merged vertex-colour batches only; no per-object meshes. LOD ranges (`detail()`/`farOnly()`
  in `kit.ts`) and the perf budget test stay green.
- Every new effect: an A/B flag in `PerfAB` (default on), a vitest file in `src/__tests__/`, and a doc comment.
- `noUnusedLocals`/`noUnusedParameters` are errors: `npx tsc --noEmit` must be clean.
- Run only your own tests plus `composerAa.test.ts`, `aaSharpen.test.ts`, `faceShadeAndPostfx.test.ts` when you touch
  the composer: `npx vitest run <files> --testTimeout=60000`.
- No grain, no halos, no cartoon outlines. Night must still read as night (HUD 22:00-02:00).

## Review focus

1. A resize or quality switch while the resolution governor has stepped down must not leave a pass at the old size.
2. The MSAA health check (`msaaDisabled`, PR #181) and its SMAA fallback must still work at every resolution step.
3. Edge accent must not draw lines across water, through transparent glass, or on the sky at the map edge.
4. Night: bloom and grade changes must keep lit windows inside their emissive bands and not wash out.
5. Wide zoom (0.55): no new shimmer when the camera pans slowly.

---

### WS1: Adaptive resolution on high (Opus)
**Owns:** new `src/render3d/postfx/adaptiveResolution.ts`; in `renderer3d.ts` `getTierRendererDpr`,
`getTierComposerDpr`, `resize`, the GTAO/bloom size lines in `setupComposer`, and `updateAaSharpen`.
- `class ResolutionGovernor` with `steps = [2, 1.75, 1.5, 1.25, 1]`, `cap(dpr)`, `sample(frameMs)`, `current()`;
  step down after ~45 frames averaging over 20 ms (configurable), step up after ~3 s averaging under 13 ms; no change
  while the camera is idle-shot mode is forced. Pure, deterministic, unit tested with synthetic frame times.
- High: renderer and composer dpr = governor value capped at `min(dpr, 2)`; medium unchanged. Changing step calls
  `resize` once (not every frame). Console override `__isoResForce` (number) pins it; `stats3D()` reports it.
- Sharpen: `aaSharpenAmount` result scaled by `1 / max(1, resolution)` (0.4 at 1x, ~0.2 at 2x).
- Flag `adaptiveRes`. Tests: governor stepping/hysteresis/recovery; stand-in renderer gets composer pixel ratio 2 at
  dpr 2 and 1 when forced; quality switch keeps the current step; sharpen scales.

### WS2: Shadow edges
**Owns:** `applyShadowTierParams` and `fitShadowCamera` in `renderer3d.ts` only.
- Tighten `shadowBaseRadius` on high (3.2 today) towards ~1.6-2.0 and medium (1.8) towards ~1.2, compensating bias so
  no acne. Check whether the fitted window snaps to whole texels; if not, snap it so shadow edges do not crawl while
  panning. Flag `crispShadow`. Test: radius per tier with flag on/off; texel snap keeps the window origin a multiple of
  texel size.

### WS3: Edge accent (Opus)
**Owns:** new `src/render3d/postfx/edgeAccent.ts`; in `setupComposer` one `addPass` line after GTAO, before bloom.
- A `ShaderPass` reading the shared depth texture (`postfx/sharedDepthGtao.ts`, `makeDepthTarget`): darken a pixel by
  up to ~12% where its linear depth is much nearer than a neighbour's (silhouette against something far behind), one
  pixel wide at the current resolution, faded to 0 at far zoom (< 0.75) and with the night factor. Skip sky/far plane.
  High only. Uniforms updated per frame from the renderer (camera near/far, zoom, night).
- Flag `edgeAccent`; console strength override `__isoEdgeAccent`. Tests: JS mirror of the edge function (flat depth
  -> no change; step -> darkening bounded; far plane -> none), pass present only on high, strength 0 at far zoom.

### WS4: Ambient occlusion clean-up
**Owns:** `src/render3d/postfx/sharedDepthGtao.ts`; the `gtao.update*Material` lines in `setupComposer`.
- Reduce the halo/smear of corner shading: tune denoise (`lumaPhi`, `depthPhi`, `normalPhi`, `radius`) for edge
  preservation and run GTAO at full composer resolution when the composer dpr <= 1.25, half above. Flag `gtaoCrisp`.
  Tests: size selection per dpr; parameters with flag on/off.

### WS5: Grade and bloom
**Owns:** `computeEnvironment`'s grade/fog/bloom block (`g.uSat` ... `out.bloom.radius`, `out.fogNear/Far`) and the
`GradeShader` constants except `uSharp`/`uTexel`.
- Day: contrast 0.08 -> ~0.12, vignette lighter, fog starts further from the camera; bloom radius tighter
  (0.38-0.50 -> ~0.25-0.35) so night lights stay round and small. Keep the night look. Flag `cleanGrade` switches back
  to today's numbers. Tests: values with flag on/off at noon and midnight; emissive band test files still pass.

### WS6: Wide-zoom stability
**Owns:** investigation, then only the far-LOD colour/geometry files it names in its report (likely under
`src/render3d/buildings/`, `vegetation3d.ts`, `terrain3d.ts`).
- Find what speckles or shimmers at zoom 0.55-0.75 (high-frequency per-object colour, sub-pixel geometry, window
  stipple in `lodFar`) and damp it at its source with low-frequency variation; no shader blur. Flag `wideCalm` where a
  switch is possible. Tests pin the damped variation.

### WS7: Crisp in-world text
**Owns:** `src/render3d/districtLabels3d.ts` and any other `CanvasTexture`/sprite text the agent finds under
`src/render3d/` (list them in the report).
- Draw canvas text at the device resolution actually used (renderer pixel ratio), with mipmaps off / linear filtering
  and anisotropy from `renderer.capabilities.getMaxAnisotropy()`; redraw when the pixel ratio changes. Tests: canvas
  size follows pixel ratio.

### WS8: Measurement and review tooling
**Owns:** `tools/artReview.mjs`, `tools/captureLib.mjs` (additive options only), a new `docs/perf/crispness.md`.
- `--dpr <n>` (deviceScaleFactor for captures) and `--metrics`: compute, in the headless page, per shot the
  edge-gradient mean (mean abs horizontal+vertical luma difference), luma mean/sd and bright share, written to
  `metrics.json` and a table for base vs head. Document how to read them. No new npm dependency.
