# Crisp and clean 3D picture - design

**Date:** 2026-12-21. **Status:** approved by the user ("Go with it") on the 8-part design below.

## Intent

The player wants the city to look crisp and clean on their own Mac screen: sharper buildings, roads and edges, less
haze and blur. Earlier work (PR #179 MSAA, PR #183 sharpen) fixed jagged edges and gave back some fine detail; this
pass goes after the remaining softness.

## What the code does today (why it is soft)

1. Resolution: on high quality the composer renders at device pixel ratio 1 (`getTierComposerDpr()`), even on a
   Retina screen (dpr 2), so each rendered pixel is stretched over 2x2 screen pixels. Medium renders at 1.25.
2. Shadows: PCF with `shadow.radius` 3.2 on high (`applyShadowTierParams`), soft by design.
3. GTAO and its denoise run at half resolution; bloom runs at half resolution.
4. Grade: contrast 0.08, vignette 0.16-0.20, distance fog (`computeEnvironment`).
5. The scene has almost no textures (vertex colours); district labels are a `CanvasTexture`.

## Goals

- High quality renders at the screen's real resolution (up to dpr 2) whenever the frame rate allows.
- Edges of buildings, roofs and roads read cleanly at every zoom; no shimmer or speckle at wide zoom.
- Night lights glow without smearing; daytime has slightly more contrast and less near-camera haze.

## Non-goals and anti-goals

- No cartoon outlines, no grain, no halos (the sharpen at 0.6 was rejected as grainy).
- No drop in frame rate the player can feel: resolution must step down on its own when frames slow.
- Keep merged vertex-colour batches; no per-object meshes; respect LOD and the perf budget test.
- Low quality is unchanged. Medium only changes where noted.

## Approach (chosen)

Eight parallel workstreams, each in its own module or region, merged by the lead into one PR with before/after
captures and measurements. Alternatives considered: a single "render at 2x always" switch (rejected: up to 4x pixel
cost with no safety net on a busy city), and a TAA/temporal upscaler (rejected: ghosting on moving traffic and far more
risk than the gain at this camera).

1. **Adaptive resolution on high** - render at min(dpr, 2); a frame-time governor steps through 2 / 1.75 / 1.5 / 1.25 / 1
   with hysteresis and recovers when frames are calm. The MSAA sharpen scales down as resolution goes up.
2. **Shadow edges** - tighter PCF radius on high so edges read as edges, with no new acne or peter-panning.
3. **Edge accent** - a subtle depth-based darkening where a silhouette meets something far behind it (roof against
   street, wall against sky) on high, faded at far zoom and at night. Not an outline.
4. **Ambient occlusion** - corner shading follows edges without a halo (denoise/upsample tuning; full resolution where
   affordable).
5. **Grade and bloom** - a little more contrast, lighter vignette, less near-camera haze, tighter bloom radius.
6. **Wide-zoom stability** - find and damp the source of speckle/shimmer at zoom 0.55-0.75.
7. **Crisp in-world text** - district labels and any canvas-drawn sprites render at device resolution.
8. **Measurement and review** - a sharpness/contrast metric script over captures, frame-time reporting for the
   governor, and an independent review of the merged branch.

## Left to the builder

Exact strengths and thresholds, tuned against captures (closeup, night, coast, wide) and the edge-gradient measure
used for PR #183. Every new effect gets an A/B switch in `__perfAB` and a test.
