# water-shore

## Built
- **Lapping foam band** (water3d.ts fragment shader): soft white band hugging every land/water edge. The swash edge breathes with `lap = 0.5+0.5*sin(uTime*0.85 + noise)`, leaves a faint wet trail, and a thinner surf line drifts opposite. Slow and low-frequency, so no flicker.
- **Shallows gradient**: sand under-wash in the first ~0.5 tile, then lagoon, turquoise shelf, cobalt, deep and navy abyss. It uses the existing blurred shore-distance field (`waterDepthAt`, passed in `aEmis`).
- **Fake building reflections** (`src/render3d/water/shoreReflect.ts`): land tiles with tall or coloured structures tint nearby water vertices with a gaussian, height-weighted falloff. The tint is baked into the water batch vertex colour (rgb * strength). The shader turns it into a faint vertical, slowly drifting streak near quays and seawalls. `vertexColors` is on and `<color_fragment>` is removed, so the colour is not a multiplier. No extra draw calls or geometry.
- Wakes, calm sparkle and navy night are unchanged. Cache key is `iso-water-v5`.

## Tuning
- `REFLECT_TUNE` and `REFLECT_RADIUS` in shoreReflect.ts (sigma, gain, maxStrength; radius in tiles). Per-structure height and colour live in `SPECS`.
- Shader: reflection mix `rs * streak * rfade * 0.8` (cap 0.62); foam `foamEdge`, `foamBand`, `wash`, `surf`; sand weight `0.38`.

## Files
src/render3d/water3d.ts, src/render3d/water/shoreReflect.ts, src/__tests__/waterShore.test.ts. Captures: captures/water-shore/.

## Known gaps
- Reflection data is read at chunk build time, so a building placed in a neighbouring chunk only updates the tint when the water chunk rebuilds.
- Reflections are colour tints only; they do not mirror building silhouettes. Only vertices within 4.2 tiles of shore are tinted.
- Stats3D: triangles unchanged (about 506k to 506k at coast; wide 694k is the current shared-baseline number); no new draw calls.

**Later (2026-12-23):** open water gained swell, ripples and dusk and night skies, and buoys float, under `__perfAB.gfxWater`; see `graphics-five-areas.md`.
