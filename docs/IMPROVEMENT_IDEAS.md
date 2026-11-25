# Improvement backlog (brainstorm, 2026-11-25)

Each idea has a rough **Impact** and **Effort** rating, from S (small) to L (large). Ideas are grouped by area and ordered by value inside each group. Agents taking an item should note it in the Status log in `docs/HANDOFF.md`.

## Quick picks (best value next)
1. **Rain and snow particles plus wet-road sheen** (Weather) — the sim already has seasons and weather; the 3D view barely shows them.
2. **Window light schedules at night** (Buildings) — random windows switch off after midnight, so the city "breathes".
3. **Shoreline foam and shallow gradient** (Water) — the biggest remaining gap against ref1.
4. **Cinematic camera mode** (UX) — a slow orbit or fly-over for screenshots and trailers.
5. **Frame-time HUD and perf budget test** — protects the perf round from regressing.

## Performance (beyond the current GTAO and building-LOD work)
- **Frustum and chunk culling audit:** confirm off-screen chunks skip draw. Impact M, effort S.
- **Shadow-map tuning:** a tighter shadow camera fit to the view, lower resolution at wide zoom, and cached static shadows refreshed only when the sun moves noticeably. Impact M–L, effort M.
- **Instanced props:** lamps, benches, trees and cars as InstancedMesh instead of merged triangles, where counts are huge. Impact M, effort M.
- **Chunk build in a Web Worker:** move GeoBatch building off the main thread to remove hitches while panning. Impact M, effort L.
- **Terrain LOD:** a coarser mesh for far chunks, and skip shoulder triangles on flat chunks. Impact M, effort M.
- **Perf regression test:** a headless capture that fails if triangles or draw calls exceed a budget at the `wide` bookmark. Impact M, effort S.

## Visual and art
- **Water:**
  - Shoreline foam band, plus a sand-to-turquoise gradient over shallows (ref1). Impact L, effort M.
  - Animated shoreline lapping, and gentle reflections of tall buildings (a cheap vertical smear). Impact M, effort M.
- **Weather:**
  - Rain streaks, wet darkened roads with specular sheen, and puddle highlights. Impact L, effort M.
  - Snow on roofs and trees in Winter (terrain already whitens; roofs don't). Impact M, effort S.
  - Fog banks over the bay at dawn. Impact M, effort S.
- **Night:**
  - Window light schedules and office vs residential patterns. Impact M, effort S.
  - Car headlight and taillight streaks, and lamp-pool decals on the ground. Impact M, effort M.
  - Lit bridge cables and landmark floodlights. Impact M, effort S.
- **Life:**
  - Birds or gulls over the water, sailboats and kayaks, and trains on any rail. Impact M, effort M.
  - Construction animation: scaffold and crane while a lot builds, instead of popping in. Impact L, effort M.
  - Parks with paths, fountains, playgrounds and benches. Impact M, effort M.
- **Buildings:**
  - More archetypes: glass curtain-wall offices, brick warehouses converted to lofts, a stadium (arena roof B2), and a marina. Impact M, effort M–L.
  - District identity: an old town (terracotta and pitched roofs), a financial core (glass), and an industrial port (corrugated metal). Impact L, effort M.
- **Terrain:**
  - Rip-rap seawall (R3), rocky outcrops and boulders on hills, and a few streams or waterfalls off the cliff. Impact M, effort M.
  - Replace the brown cracked-ground decals on empty lots (review bug 7). Impact S, effort S.
- **Lighting:**
  - Clouds casting moving shadows (a scrolling noise in the grade or light cookie). Impact M, effort S.
  - Seasonal colour grade: warm autumn and cool winter. Impact S, effort S.

## Gameplay and UX
- **Cinematic and photo mode:** hide the HUD, orbit and depth-of-field tilt-shift (fits the miniature look). Impact L, effort S–M.
- **Data overlays in 3D:** traffic heatmap on roads, land value and pollution tints on terrain. Impact M, effort M.
- **Click inspection:** click a car or person to follow it (followCam.ts exists), and click a building for an info card with a 3D highlight. Impact M, effort S–M.
- **Smooth rotation:** animate the 90° camera rotations instead of snapping. Impact M, effort S.
- **Day/night speed control and a time-of-day slider in the UI.** Impact S, effort S.
- **Onboarding:** a short guided tour of the showcase city. Impact M, effort M.

## Code health
- **Split renderer3d.ts (1,600+ lines):** separate modules for post-FX, chunk pipeline, LOD visibility and lighting. Two agents editing it at once is the main conflict risk. Impact M, effort M.
- **Faster tests:** the full suite takes about 100–130 s. Tag heavy E2E tests so a fast subset runs in under 20 s. Impact M, effort S.
- **Visual regression:** store reference captures per bookmark and fail on a big pixel diff (PIL or pixelmatch). Impact M, effort M.
- **Docs:** keep `docs/HANDOFF.md` current. Add a short per-builder guide on how to add a building archetype. Impact S, effort S.
