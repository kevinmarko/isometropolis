# Building animation (smoke, LCD sphere, window and neon glimmer)

Player report: buildings look frozen. Smoke should rise from chimneys, the Sphere should move, lights should glimmer.

## Audit (before this change)

| Effect | Animated? | Why |
| --- | --- | --- |
| Factory / power-plant / forge / mill / sawmill smoke and steam (`plume()`) | No | A few pale ellipsoids baked into the chunk mesh (`solid` batch), so they hung in the air forever. |
| Hearth smoke on huts and cottages (`smoke()` in `homeVariants.ts`) | No | Same: baked puffs. |
| Rooftop steel stacks on factories (`chimneyStack`) | No smoke at all | Geometry only; no plume. Same for the gas-peaker and heat-recovery stacks. |
| LCD Sphere casino | Yes, but weak | Shader-driven from the shared clock (`uLcdTime`), but the emoji strip crawled at 4 columns/s and nothing else on the orb moved. |
| Window lights | Schedule only | Windows switch off through the night (`winOffFrac`) but a lit window never changed. |
| Neon signs | No | Steady value. |
| Traffic, boats, birds, water, weather | Yes | Dynamic meshes and shaders; unaffected. |

The renderer redraws every frame and the clock uniform (`setMaterialsTime`) is updated per frame, so the animation machinery was fine; the geometry simply was not tagged to use it.

## What changed

- `src/render3d/smoke.ts` (new): smoke band `aEmis >= 16`. Each puff's tag is `16 + radiusSteps + phase`: the fractional part is the loop phase, the integer part the baked radius in 0.005 steps; the chunk shader (`materials3d.ts patchEmissive`) lifts it downwind, sways it, swells it by pushing each vertex along its unit normal by the radius (normals stay unit length, so the mesh and z-fight tests still hold) and fades it in and out with a screen-door dither. No mesh rebuilds, no sorting.
- `kit.ts smokePuffs()`: the one emitter. `plume()`, hearth `smoke()` and the new `chimneyStack(..., smoky)` all use it. Working factories, gas-peaker stacks and heat-recovery stacks now smoke; boarded (abandoned / damaged) lots do not.
- `lcdSphere.ts`: emoji scroll 8 columns/s (was 4), a ripple sweeping up the orb, random sparkle pixels, a slow brightness pulse.
- Window glimmer: about 1 in 5 lit windows flicker like a TV or candle, about 1 in 20 blink slowly. Neon signs buzz with the odd brief dropout.

Tests that asked "is anything emissive when unlit" ignore the smoke band (`isSmokeEmis`).

## Screenshots

`animated-smoke.png` (plumes above a power plant), `lcd-sphere-frame-a.jpg` and `lcd-sphere-frame-b.jpg` (same camera, two seconds apart).

## Known gaps

- Smoke casts its sun shadow where it is baked (the shadow pass is not displaced).
- Home chimneys (`chimneyStack` default) stay smokeless; only hearths and working industry smoke.
- The Mirage crater steam (`nightlife.ts`) is still a baked dome stack.
