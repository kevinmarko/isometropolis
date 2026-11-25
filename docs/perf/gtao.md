# GTAO cost cut (2026-11-25)

## What changed
- New `src/render3d/postfx/sharedDepthGtao.ts`: `SharedDepthGTAOPass` (extends three's `GTAOPass`) and `makeDepthTarget()`.
  - three@0.170 `GTAOPass.setGBuffer(depth, normal)` exists. With a depth texture and no normal texture, the shader reconstructs normals from depth (`NORMAL_VECTOR_TYPE 0`), so the pass no longer re-renders the scene (override-material normal pass) at all.
  - The composer is created with a render target that carries a `DepthTexture` (`makeDepthTarget`; the composer clones it, depth included, for ping-pong). `RenderPass` therefore writes depth for free.
  - The composer swaps buffers an odd number of times per frame, so the pass rebinds `tDepth` to `readBuffer.depthTexture` on every render.
  - The pass's own G-buffer render target is disposed (saves half-res HalfFloat RT memory).
- `renderer3d.ts` (post-FX only): `setupComposer` builds the depth target and uses `SharedDepthGTAOPass` on the `high` tier; per-frame `gtao.enabled` policy via `GTAO_MIN_ZOOM` / `GTAO_MAX_NIGHT`; debug override `r3d().gtaoForce = 'on' | 'off'`.

## Numbers (`stats3D`, 1440x900, high tier)
Before = old GTAO, captured at the start (`captures/perf_gtao/before_*.png`). After = shared depth.
Note: the building-LOD agent edited renderer3d.ts concurrently, so the *after* triangle counts also include their changes at the shots that settled; the GTAO-specific effect is the on/off delta in the same page, shown in the last column.

| shot     | before tris / calls | after tris / calls (GTAO on) | after, GTAO forced off | GTAO delta now |
|----------|---------------------|------------------------------|------------------------|----------------|
| coast    | 963,408 / 152       | 478,828 / 73                 | 479,192 / 69           | ~0 tris, +4 calls |
| night    | 1,355,157 / 216     | 481,753 / 88                 | 481,685 / 84           | ~0 tris, +4 calls |
| closeup  | 804,448 / 112       | 402,547 / 59                 | 402,983 / 55           | ~0 tris, +4 calls |
| wide     | 1,561,182 / 278     | 780,594 / 142                | 780,590 / 138          | ~0 tris, +4 calls |
| downtown | 1,319,963 / 176     | 853,626 / 125 (LOD build in flight) | settled: ~455k / 61 | ~0 tris, +4 calls |

Before, GTAO added exactly one extra full scene (triangles and draw calls ~2x). Now it adds four fullscreen draws and no geometry.
GPU time (readPixels-synced, downtown, 20-frame average): composer 6.05 ms with GTAO off, ~7.1 ms on. So the remaining AO cost is ~1.1 ms regardless of sample count (12/8/6 samples all within noise), i.e. bandwidth/fixed cost, so samples were left at 12 and the AO half-res is unchanged.

## Visual trade-offs
- Normals come from depth derivatives instead of an exact normal buffer. Flat-faced low-poly geometry makes this nearly exact; at depth edges the shader picks the nearer-neighbour derivative. Side-by-side crops (`captures/perf_gtao/cmpba_*.png`, before vs after) show contact shadows at building bases, tree bases and under eaves intact; AO is marginally softer.
- Transparent surfaces (water, glass) do not write depth in the main pass, so AO is computed on what is behind them instead of on the water plane. No visible regression.
- Fading at far zoom / night was evaluated and **rejected**: on/off crops (`cmp_wide.png`, `cmp_night.png`) show AO still adds visible depth at zoom 0.55 and at night (mean abs luma diff ~3 at wide, ~6.8 at night). With the pass now ~1 ms, the saving would not justify the loss. Constants `GTAO_MIN_ZOOM = 0.4` (below minimum practical zoom) and `GTAO_MAX_NIGHT = 2` (never) are left as knobs.
- No quality toggle UI added; `setQuality('medium'|'low')` already disables GTAO (only `high` builds it).

## Left to try
- Run GTAO at 0.5x only on `medium` too, or cut full-res depth read by sampling a half-res depth copy (the ~1 ms is mostly full-res depth fetches).
- Use `NORMAL_VECTOR_TYPE 2` with a cheap normal MRT on the main pass if depth-derived normals ever show artefacts on thin geometry (costs MRT bandwidth on every material; not needed now).
- Bloom is still half-res UnrealBloom (5 mips); it is skipped by day (`nf < 0.05`).
