# 3D polish pass: shader and LOD design (2026-12-20)

Five items for the implementer: anti-aliasing, road wear, meadow tint + grass tufts, floodlit town hall and wonders,
and calmer water. Each section gives one recommendation, the exact files and names, the constants, the LOD gate,
the triangle / draw-call budget and the test that proves it. Read `docs/HANDOFF.md` (renderer, Verify) and
`.claude/skills/art-review/SKILL.md` (emissive bands) before starting. Do not touch `src/ui/`, `index.html`,
`src/style.css` or `src/main.ts` (another session owns them). No colour grading, no tilt-shift.

Every item gets a `__perfAB` key in `src/render3d/perf/perfFlags.ts` (`PerfAB` interface, read with `perfOn(key)`),
default on, so `artReview` / `abCompare` can A/B it: `composerAa`, `roadWear`, `meadowTint`, `grassTufts`,
`floodWash`, `waterSatCap`.

Suggested split for parallel agents (disjoint files): A = item 1 (`renderer3d.ts`, `postfx/`); B = items 2 + 3
(`roads/surfaceRoads.ts`, `terrain3d.ts`, `terrainField.ts`, `vegetation3d.ts`); C = item 4 (`buildings/landmarks.ts`,
`civic.ts`, `wonders.ts`, `realWorld/globalCivic.ts`); D = item 5 (`water3d.ts`, `climatePalettes.ts`). The lead adds
all six `PerfAB` keys to `perfFlags.ts` first.

---

## 1. Anti-aliasing

### Finding: the final image is NOT anti-aliased on the medium and high tiers

- `renderer3d.ts` ~2602 creates `WebGLRenderer({ antialias: true })`. That only multisamples the **default
  framebuffer** (the canvas).
- On `medium` and `high`, `setupComposer()` (~2942) builds an `EffectComposer`. In three@0.170
  (`examples/jsm/postprocessing/EffectComposer.js:27`) its targets are `new WebGLRenderTarget(w, h, { type: HalfFloatType })`
  with `samples: 0`; on `high` the target comes from `makeDepthTarget()` (`postfx/sharedDepthGtao.ts`), also
  `samples: 0`. `RenderPass` draws the whole scene into that single-sample target. Every edge is aliased before any
  pass runs.
- The only draw that reaches the canvas is the last `ShaderPass(GradeShader)`: a full-screen quad, which has no
  interior edges, so canvas MSAA does nothing useful there (it only costs memory).
- Worse on `high`: `getTierComposerDpr()` is 1 while the canvas runs at up to 1.25, so the aliased 1x image is also
  bilinearly upscaled.
- Only `low` (no composer, `renderer.render` straight to the canvas, ~3968) is anti-aliased today.

### three@0.170 facts that shape the fix (checked in `src/renderers/webgl/WebGLTextures.js`)

- `samples > 0` on a WebGL2 target without `WEBGL_multisampled_render_to_texture` (desktop) renders into
  multisampled renderbuffers and resolves with `blitFramebuffer` at the end of `renderer.render()`
  (`updateMultisampleRenderTarget`, called from `WebGLRenderer.js:1275`).
- **MSAA + `depthTexture` works**: the multisampled FBO gets a multisampled depth renderbuffer built with
  `getInternalDepthFormat(stencil=false, UnsignedIntType)` = `DEPTH_COMPONENT24`, and because
  `resolveDepthBuffer` defaults to `true`, `DEPTH_BUFFER_BIT` is blitted (NEAREST) into the single-sample
  `DepthTexture`. The blit needs identical depth formats: keep `depthTexture.type = UnsignedIntType`,
  `format = DepthFormat`, `stencilBuffer: false` (as `makeDepthTarget` does). A `FloatType` depth texture would
  pair with `DEPTH_COMPONENT32F` on both sides and also work; a `DepthStencilFormat` on one side only would fail.
- The resolved depth is sample 0 per pixel; GTAO at half resolution does not care.
- Putting `samples` on the composer's own targets is the wrong place: the composer clones target 1 into target 2
  (`RenderTarget.copy` copies `samples`), so both ping-pong targets become MSAA and every full-screen pass that
  writes into them (GTAO blend, bloom composite, OutputPass) pays a 4-sample write plus a colour + depth resolve
  blit. That is ~4 resolves per frame and ~250 MB at 1080p. Rejected.

### Recommendation: MSAA for the scene pass on `high`, SMAA on `medium`, canvas MSAA on `low`

New file `src/render3d/postfx/antialias.ts`:

```ts
export type AaMode = 'msaa' | 'smaa' | 'canvas' | 'off';
export const COMPOSER_MSAA_SAMPLES = 4;
/** low -> 'canvas'; force 'off' | 'smaa' | 'msaa' wins ('msaa' only when maxSamples >= 2, else 'smaa');
 *  high with maxSamples >= 4 -> 'msaa'; everything else -> 'smaa'. */
export function composerAaMode(quality: Quality3D, maxSamples: number, force?: unknown): AaMode;
/** Renders the scene into its own multisampled HalfFloat target (with a resolved DepthTexture), then copies the
 *  resolved colour into readBuffer with a FullScreenQuad + CopyShader. needsSwap = false, like RenderPass. */
export class MsaaRenderPass extends Pass {
  readonly target: THREE.WebGLRenderTarget; // { type: HalfFloatType, samples, depthTexture: DepthTexture(UnsignedIntType, DepthFormat) }
  constructor(scene: THREE.Scene, camera: THREE.Camera, width: number, height: number, samples: number);
  render(renderer, writeBuffer, readBuffer): void; // setRenderTarget(target); clear(); render(scene, camera); copy -> readBuffer (or screen if renderToScreen)
  setSize(w: number, h: number): void;            // target.setSize
  dispose(): void;
}
```

(`import type { Quality3D } from '../renderer3d.ts'` is type-only, so no runtime cycle.)

Changes:
- `postfx/sharedDepthGtao.ts`: `SharedDepthGTAOPass` takes an optional 5th constructor argument
  `depthSource?: () => THREE.DepthTexture | null`; `render()` uses `this.depthSource?.() ?? readBuffer.depthTexture`.
- `renderer3d.ts setupComposer()`:
  `const mode = perfOn('composerAa') ? composerAaMode(this.quality, this.renderer.capabilities.maxSamples, (globalThis as { __isoAaForce?: unknown }).__isoAaForce) : 'off'`.
  - `'msaa'`: `new EffectComposer(this.renderer)` (no depth target; the composer targets stay single-sample),
    first pass `new MsaaRenderPass(scene, camera, vw * dpr, vh * dpr, Math.min(COMPOSER_MSAA_SAMPLES, maxSamples))`,
    GTAO built with `() => msaaPass.target.depthTexture`.
  - otherwise: today's path (`RenderPass`, `makeDepthTarget` on high). For `'smaa'` add
    `new SMAAPass(vw * dpr, vh * dpr)` (`three/examples/jsm/postprocessing/SMAAPass.js`) **after `OutputPass` and
    before the grade**: SMAA must see tone-mapped sRGB, and the grade's dither noise must come after it.
  - Store `this.aaMode`. `composer.setSize()` already calls every pass's `setSize`; the existing explicit
    half-size `gtao.setSize` / `bloom.setSize` calls stay after it.
  - `getStats()` gains `aa: { mode: AaMode; samples: number; maxSamples: number }` so tools read it through the
    existing `__isoDebug.stats3D()` without touching `main.ts`.
- Leave `antialias: true` on the context (the `low` tier relies on it; the context cannot change later).

Cost (estimates; must be measured on the Mac with `npm run perf:bench`, see Verify):
| tier | extra GPU time 1080p | extra memory 1080p (1440p) | draw calls |
|---|---|---|---|
| high, MSAA 4x | 0.6-1.2 ms (4x raster of the scene pass + 1 resolve + 1 copy) | ~124 MB (~220 MB): colour 4x8 B, depth 4x4 B, resolved 8+4 B per px | +1 (copy quad) |
| medium, SMAA | 0.3-0.5 ms (3 full-screen passes) | ~33 MB (two HalfFloat RTs) + 2 small LUTs | +3 |
Triangles: unchanged (the MSAA pass replaces `RenderPass`, it does not add a scene render).

### What can and cannot be verified here (SwiftShader VM)
- Can: mode selection (unit test); that `stats3D().aa` reports `msaa` with `samples === 4` when SwiftShader reports
  `MAX_SAMPLES >= 4` (it normally reports 4; if it reports less, the high tier falls back to SMAA and the probe says so);
  no WebGL errors in the console; GTAO still darkens contact areas (depth resolve works); edges show intermediate
  colours in captures (SwiftShader rasterises MSAA and SMAA correctly, only slowly).
- Cannot: frame time and memory pressure, Apple/ANGLE-Metal resolve behaviour, driver-specific depth-blit format
  rejections (only a real GPU shows a black frame or `GL_INVALID_OPERATION` there), retina sharpness.

### Tests and verification
- `src/__tests__/composerAa.test.ts` (fast): `composerAaMode` table (`low`+any -> canvas; `high`,4 -> msaa;
  `high`,0 -> smaa; `medium`,8 -> smaa; force `'off'` -> off; force `'msaa'` with maxSamples 0 -> smaa);
  `new MsaaRenderPass(scene, cam, 64, 64, 4).target` has `samples === 4`, `depthTexture.type === UnsignedIntType`,
  `depthTexture.format === DepthFormat`, `stencilBuffer === false` (constructing targets needs no GL context).
- `tools/aaEdgeProbe.mjs` (new; decodes PNGs in a headless page like `artReview.mjs`, no image library): for two
  captures computes the **intermediate-edge ratio** = among pixels whose 3x3 Sobel luma gradient > 40/255, the fraction
  whose luma is more than 6/255 away from both the 3x3 min and max. Procedure: `--freeze`, shot `downtown`, once with
  `window.__isoAaForce = 'off'` then `setQuality3D('high')`, once with the default. Pass: AA ratio >= 1.3x the off
  ratio and `stats3D().aa.mode === 'msaa'`; repeat on `medium` for SMAA.
- Real GPU (user's Mac): `npm run perf:bench` with `__isoAaForce` `'off'` vs default on high and medium; accept if
  the frame time rises <= 1.5 ms on high and <= 0.6 ms on medium.

---

## 2. Road wear (vertex colour only)

Today every carriageway tile is one flat colour (`surfaceCol`, `roads/surfaceRoads.ts` 2008-2014; junction stubs
3477-3484; palette `C.asphalt #495059`, `C.asphaltDark #3d434b`, `C.asphaltHwy #383f48`, ~line 32).

### Recommendation
Post-tint the carriageway vertices just emitted, with a continuous world-space field, so tiles share edge values
(no seams) and no geometry is added.

In `roads/surfaceRoads.ts`:
```ts
export const ROAD_WEAR_AMP = 0.035;      // broad +-3.5 % value swing, ~3.6-tile wavelength
export const ROAD_WEAR_FINE_AMP = 0.012; // +-1.2 % at ~1.1 tiles
export const ROAD_WEAR_WARM = 0.012;     // aged asphalt bleaches warm grey: r * (1 + w), b * (1 - w)
export const ROAD_JUNCTION_STAIN = 0.05; // up to 5 % darker within 0.2 tile of a junction centre (oil, tyre scrub)
/** Multiplier for a carriageway vertex at world (x, z): 1 +- (AMP + FINE_AMP), continuous in x and z. */
export function roadWearFactor(x: number, z: number): number {
  return 1 + ROAD_WEAR_AMP * (2 * valueNoise2(x * 0.28, z * 0.28, 4101) - 1)
           + ROAD_WEAR_FINE_AMP * (2 * valueNoise2(x * 0.9 + 7, z * 0.9 - 3, 4102) - 1);
}
/** Tints gGround vertices [from, g.vertexCount): value factor, warm shift (valueNoise2(x*0.16, z*0.16, 4103)),
 *  junction stain when junction != null. Scales the amplitudes by `amp` (1 asphalt, 0.5 cobble). */
function applyRoadWear(g: GeoBatch, from: number, amp: number, junction: { cx: number; cz: number } | null): void;
```
`valueNoise2` comes from `terrainField.ts` (deterministic, already used by terrain). Never `Math.random()`.

Call sites: record `const wearFrom = gGround.vertexCount` immediately before the carriageway emits in the main
surface builder (the `emitConformingRibbon/Quad/Disc(..., surfaceCol, ...)` block, ~2074-2301) and call
`applyRoadWear(gGround, wearFrom, amp, topo.armCount >= 3 ? { cx: tx + 0.5, cz: ty + 0.5 } : null)` right after
it, before sidewalks, markings, bike lanes and overlays are emitted (they stay crisp). Same around the carriageway
emit in the stub function near 3477. `amp`: 1 for street / one_way / avenue_4lane / highway, 0.5 for cobble,
0 (skip) for dirt (already hashed per tile) and `bike_green`. Junction quads (2273-2276) meet at the tile centre
and the discs have a centre vertex, so the stain becomes a radial gradient for free. Gate with `perfOn('roadWear')`.

Type safety: the worst-case street (asphalt x 0.903) stays lighter than the best-case avenue (asphaltDark x 1.047):
linear luma ~0.072 vs ~0.059, so an avenue never reads as a street or the reverse, and every value stays inside the
shader's road detector (`WX_SURFACE`: luma < 0.17, saturation < 0.22), so snow ploughing and wet sheen are unchanged.
Nothing touches `t.roadStyle` / `level`; `roadTypeStays.test.ts` is sim-level and unaffected.

Budget: 0 triangles, 0 draw calls, no new faces (no z-fight risk; `COPLANAR_STRICT` unaffected). Static in world
position, so nothing new goes into `tileSig`. Cost: one pass over ~10-60 verts per road tile.

Test `src/__tests__/roadWear.test.ts` (fast):
- `roadWearFactor` over a 512 x 512 sample stays in `[1 - 0.047, 1 + 0.047]`; continuity:
  `|f(x, z) - f(x + 0.01, z)| < 0.002`; determinism (same input, same output).
- Using `helpers/render3dProbe.ts`, build a flat patch with a straight `street`, an `avenue_4lane` and a 4-way
  junction; collect `ground` vertices at carriageway height inside `+-kRoad`: max linear luma of every avenue vertex
  < min luma of every street vertex; street colours are not all equal (wear is present); vertex count with
  `__perfAB.roadWear = false` equals the count with it on (no geometry added).

---

## 3. Meadow tint and grass tufts

The `wide` bookmark is flat mostly because open grass is one green (HANDOFF 2026-11-30). Terrain already varies
value at 0.04-0.06 frequency in `vertexColor` (`terrain3d.ts` ~1476-1478). Add **hue** at lower and mid frequency,
plus near-only tufts.

### 3a. Meadow tint (colour only)
In `terrainField.ts` (shared by terrain and vegetation):
```ts
/** Broad meadow field 0..1 (~36-tile features). */
export function meadowField(x: number, y: number): number { return fbm2(x * 0.028 + 31, y * 0.028 - 7, 81); }
/** Mid-scale clump field 0..1 (~9-tile patches); also drives tuft density. */
export function meadowClump(x: number, y: number): number { return fbm2(x * 0.11 + 5, y * 0.11 + 9, 82); }
```
In `terrain3d.ts` add `export function applyMeadowTint(c: RGB, vx: number, vy: number, pal: ClimateTerrainPalette, season: Season, snowy: boolean): RGB`
and call it in `vertexColor` after the forest/hill/fertile/dry mixes and **before** the crease shading and
`seasonGrass` (so seasons still win):
- `warm = smooth01(0.50, 0.72, meadowField) * 0.24` -> `mix(c, pal.dryGrass, warm)` (sun-bleached hay meadows)
- `lush = smooth01(0.46, 0.26, meadowField) * 0.14` -> `mix(c, pal.forestFloor, lush)` (deep, damp grass)
- `clump = smooth01(0.62, 0.80, meadowClump) * 0.08` -> `mix(c, pal.dryGrass, clump)` (seed-head patches)
- Weights x1.3 in Autumn, x0.5 in non-snowy Winter, 0 in snowy Winter. Skip when `beach > 0`, `mountain > 0`,
  `forest / cnt >= 0.5`, `cnt === 0`, or `perfOn('meadowTint')` is false.
The far terrain merge samples the same `vertexColor` (~2064-2077), so near and far match. Static in position (season
and climate already rebuild chunks): no `tileSig` change. 0 triangles, 0 draw calls.

### 3b. Grass tufts (merged geometry, near only)
In `vegetation3d.ts`:
```ts
export const TUFT_MAX_PER_TILE = 4;
export const TUFT_TRIS = 3;                 // three-sided tent: three triangles, no base
export const TUFT_CHUNK_TRI_CAP = 600;      // 200 tufts per 16x16 chunk at most
export const TUFT_MAP_TRI_CAP = 150_000;    // whole showcase, asserted by the test
export interface TuftPlan { x: number; y: number; z: number; h: number; r: number; rot: number; col: RGB }
/** Pure planner (testable without batches): tufts for one chunk, in tile order, truncated at the chunk cap. */
export function planGrassTufts(ctx: ChunkBuildContext): TuftPlan[];
function emitGrassTuft(g: GeoBatch, p: TuftPlan): void; // apex at (x + 0.25r*cos(rot), y + h, z + 0.25r*sin(rot)), base corners at radius r, angles rot + k*2pi/3
```
- Emit into `gNear` only when `gFar !== null` (same gate as far trees): the far LOD (`zoom < TREE_LOD_ZOOM 0.75`)
  drops them automatically, and builds without the tree LOD pair (tests, tools) are unchanged. `measureSceneBudget`
  keeps the tree pair in plain mode too, so the near-LOD parity test in `perfBudget.test.ts` still holds.
- Per tile count: `n = min(TUFT_MAX_PER_TILE, floor(smooth01(0.38, 0.70, meadowClump(tx, ty)) * 4.99))`; fertile
  tiles x1.2 before the floor. Positions `tx + 0.1 + hash01(tx, ty, 401 + i) * 0.8` (z with salt 411 + i), `h = 0.034 + hash01(..., 421 + i) * 0.024`,
  `r = 0.018 + hash01(..., 431 + i) * 0.008`, `rot = hash01(..., 441 + i) * 2pi`, `y = surfH(x, z) - 0.002` (sunk so the base never floats).
- Colour: `shade(mix(pal.grassA, pal.dryGrass, warm), 0.80 + 0.12 * hash01(tx, ty, 451 + i))` (darker than the
  ground so it reads as texture, never as a light speckle); Autumn mix 0.45 toward `pal.dryGrass`; non-snowy Winter
  mix 0.5 toward `WINTER_LEAF`.
- Where tufts must NOT appear: water tiles; `t.structure !== 'none'` (roads, rails, buildings, parks with styled lawns,
  farms, campus quads); `t.zone !== 'none'` (zoned / for-sale lots); `elevatedDeck`, `isTunnel`, `tunnelTube`;
  terrain `sand` (beaches) and `isSummerBeachTile`; `lava`, `scorched`; `forest` (hidden under canopy, wasted tris);
  `mountain` with `elevation >= 3` (rock and snow line); snowy Winter (none at all); `onStream(x, z)`; near lava
  (`isNearLava(tiles, tx, ty, 2)`); and any point failing the existing riser test (height difference > 0.07 over +-0.07).
  These are the inputs wild trees already read, so `tileSig` needs nothing new. If a later change makes tufts depend on
  park dryness, districts or anything else, fold it into the chunk signature.
- Draw calls: 0 (treeNear exists in every chunk with trees; a chunk with tufts but no trees gains one near-only
  mesh: acceptable, measure in the bookmark `stats3D`). Shadows: treeNear casts, so tufts enter the static shadow map,
  which is only redrawn when the sun moves.

Budget: trees near +<= 150k triangles (showcase), far 0. Before landing, run `perfBudget.test.ts` and read the logged
`trees near` row: if it exceeds 3.13M (budget 3.25M less ~4 % headroom), lower `TUFT_MAX_PER_TILE` to 3, not the budget.

Tests:
- `src/__tests__/meadowTint.test.ts` (fast): over the 257 x 257 lattice, mean neighbour |dRGB| added by the tint
  < 0.004 (low frequency, no speckle); the spread of hue (max - min of `g - r` over the map) grows by >= 0.03 versus
  the untinted colour (visible); snowy Winter returns `c` unchanged; deterministic.
- `src/__tests__/grassTufts.test.ts` (HEAVY_TESTS if over ~8 s): on the showcase, every chunk's plan has
  `length * TUFT_TRIS <= TUFT_CHUNK_TRI_CAP`, the sum <= `TUFT_MAP_TRI_CAP`; no plan point lies on a tile that is water,
  sand, forest, zoned or has a structure; snowy Winter plans are empty; `treeFar` triangle count is identical with
  `__perfAB.grassTufts` on and off; `treeNear` grows by exactly `TUFT_TRIS * plan.length`.

---

## 4. Floodlit town hall and wonders at night

### What exists today
- `floodlights(lot, f, hu, hv, y, count)` (`buildings/landmarks.ts:79`): small ground fixtures plus a 0.02 x 0.05
  upward spill strip, inside `detail()` (near only), tagged **`e: 1`**. That is the **neon band** (0.90-2.0), so the
  shader buzzes it (7 Hz shimmer and dropouts) - wrong for floodlights - and at far zoom nothing glows.
- Callers: Grand Central (`landmarks.ts:207`, `grandCentralHall.ts:66`), Opera (`landmarks.ts:945`), courthouse and
  museum (`civicExpansion.ts:159, 418`), `buildTownHall` (`civic.ts:479`) and **all five wonders** in
  `WONDER_BUILDERS` (`wonders.ts`): `wonder` (Sun Megalith era <= 2 / Beaux-Arts dome era 3-4 / Eco-Arcology era 5,
  line 143), `solar_colossus` (447), `poseidon_harbor` (569), `titan_foundry` (687), `world_tree_sanctum` (787).
- Real facade washes exist only in the real-world looks via `floodlight(f, on, e, draw)` (`realWorld/offices.ts:54`),
  which re-routes faces into `f.b.e` with `e` 0.025-0.115 when lit and into solid (with `f.plain`) when dark. For the
  town hall only `crown_tower_city_hall` (`civicLandmarks.ts:1073`) has it. `paris_renaissance_hall`,
  `vienna_gothic_rathaus`, `siena_curved_palazzo` (`realWorld/globalCivic.ts:1461, 1505, 1556`) have no floodlighting.

So "already floodlit" means: fixtures only (town hall + 5 wonders), a true wash only on the crown-tower hall.

### Band choice
The shader (`materials3d.ts` ~293-338) leaves tags below 0.12 out of the window schedule and the neon buzz, and
emits `glowCol * e * uNight * 1.7`. Use that **facade-wash band 0.02-0.119** (the one `floodlight()` already uses) for
lit walls, and the steady accent band for fixtures:
```ts
// buildings/landmarks.ts
export const FLOOD_WASH_E = 0.06;   // lit walls, plinths, porticos
export const FLOOD_CROWN_E = 0.10;  // towers, domes, spires, statues: brighter towards the top
export const FLOOD_LAMP_E = 2.75;   // fixture lens (steady accent band, as the yard floodlights in indHeavy.ts)
export const FLOOD_SPILL_E = 2.55;  // upward spill strip
/** Facade wash: floodlight(lot.f, lit && !abandoned && !damaged && perfOn('floodWash'), e, draw). */
export function floodWash(lot: Lot, e: number, draw: (bat: GeoBatch) => void): void;
```
`floodlights()` switches its two `{ e: 1 }` to `FLOOD_LAMP_E` / `FLOOD_SPILL_E` (also fixes Grand Central, Opera,
courthouse, museum). Do not add a new band; do not use 0.12-0.88 (windows) or 0.9-2.0 (neon).

### Rules for wrapping (`floodWash`)
- Only wrap **primitive** calls that take the batch argument (`f.box`, `f.rbox`, `f.cyl`, `f.hip`, `f.dome`,
  `f.ellipsoid`, `emitTube(f, bat, ...)`): pass `bat` instead of `s`. Never wrap `windowedBlock`, `domeOnDrum`,
  `archFace` or any helper that writes its own batches or emissive tags: `floodlight()` rewrites every `f.b.e` tag
  emitted inside the callback, so window and lantern tags would be lost.
- Wrap the same calls in both branches: dark lots fall back to solid automatically (`floodlight` with `on = false`),
  so dark output is byte-identical to today.
- Pick the hero parts only; at most ~40 % of a lot's solid triangles move to emissive.

Per builder (anchor comments are in the source):
- `buildTownHall` (`civic.ts:468`): era <= 1 longhouse `f.rbox(s, u0, v0, u1, v1, baseTop, hallH, ...)` -> WASH.
  Era >= 2: clock-tower shaft `f.rbox(s, ku0, kv0, ...)` and its `f.hip` spire -> CROWN; attic pedestal
  `f.rbox(s, -attR, ...)` and the two portico step `f.rbox` -> WASH; clock face `f.box(s, 0, topY - 0.065, ...)` -> CROWN.
- `globalCivic.ts` town halls (Hotel de Ville, Vienna Rathaus, Siena): add `floodlights(lot, f, hu, hv, plazaY, 4)`
  (2 for Siena when `hu < 0.6`) and wrap the tallest tower / belfry shaft call -> CROWN.
- `wonder` era <= 2: ziggurat tier `f.rbox` (line ~161) -> WASH; summit sanctuary `f.rbox` (~229, ~235) -> CROWN.
  Era 3-4: twin corner bell-tower shafts (section "Twin detailed corner bell-towers") -> CROWN; inset portico -> WASH
  (the dome is `domeOnDrum`: leave it). Era 5: the 8 limestone structural ribs -> WASH (the spire already glows 3.26).
- `solar_colossus`: "Sanctuary podium portal, sculpted frieze" -> WASH; the bronze Helios legs, cuirass, arms and
  sun-crown primitives -> CROWN.
- `poseidon_harbor`: central island sea-rotunda primitives -> CROWN; twin gate pylon shafts (not the lanterns) -> WASH.
- `titan_foundry`: forge-cathedral brick walls ("Brick & steel 3-bay forge cathedral") -> WASH; leave the stacks
  (the molten pour already lights the yard).
- `world_tree_sanctum`: silver trunk `f.cyl(s, 0, daisY, ...)` and the 6 root-buttress `emitTube` -> CROWN; leave the
  foliage (a glowing canopy reads as a lamp).

### Bloom
The UnrealBloom constructor threshold 0.92 is overwritten every frame by `env.bloom.threshold`
(`renderer3d.ts:2364`: 1.05 by day, lerping to **0.84** at full night) and strength is ~0 by day. A wash adds
~0.10 (WASH) to ~0.17 (CROWN) linear emissive on top of a dim night diffuse: well under 0.84, so washed facades
do **not** bloom into blobs and keep a readable silhouette. Fixture lenses at 2.75 give `vE` 0.75, ~1.27 emissive:
above threshold, a small round sparkle (the Gaussian kernel from `bloomBlurCoefficients`), as intended. By day
`uNight = 0`: no emission and the diffuse is untouched.

Budget: 0 draw calls (every one of these lots already writes to `f.b.e` when lit: lamps, `archFace`, lanterns; check
`stats3D().calls` is equal at the `night` bookmark). Triangles: 0 net for washes (faces move from solid to emissive);
+144 near-only per new `floodlights()` call on the three globalCivic halls. Emissive layer near grows by the moved
faces only on the few showcase landmarks (expect < 5k of the 72k budget).

Test `src/__tests__/floodlitLandmarks.test.ts` (use `helpers/render3dProbe.ts`, multi-tile footprints as in
`buildingRotation.test.ts`, `setCivicVariantOverride` and the real-world design override for every town-hall look):
for `town_hall` (both civic designs, eras 1-5, plus the three globalCivic looks) and each `WonderStructureType`
(`wonder` at eras 2, 4, 5):
- powered: >= 24 emissive vertices with `0.02 <= e < 0.12`; no vertex with `0.995 < e < 1.005` (the old neon tag);
  every tag is in an allowed band (`< 0.12`, `0.12-0.88`, `0.9-2.0` only from pre-existing signs, `>= 2.5`, smoke
  via `isSmokeEmis`, lava via `isLavaEmis`).
- unpowered, and powered but abandoned: `maxEmis(b) === 0` ignoring the smoke band (the dark-lot rule).
- total triangles (solid + emissive + glass + metal) are equal with `__perfAB.floodWash` on and off.
- `findCoplanarOverlaps([solid, emissive, glass, metal])` stays empty (moving faces between batches must not create
  a duplicate face).

---

## 5. Calmer water

`climatePalettes.ts` water colours are near-maximum saturation (HSL S): temperate shallow 0.81, lagoon 0.76,
shelf 0.80, mid 0.79, deep 0.78, abyss 0.80; tropical shallow 0.91, lagoon 0.84; the `atoll_lagoon` preset raises
shallow / lagoon further. The shader then brightens them (`cShallow * 1.18` reef lip and halo, coral mix up to 0.74).

### Recommendation: cap HSL saturation per band in the palette, keep lightness; trim three shader boosts
In `climatePalettes.ts`:
```ts
export const WATER_SAT_CAP = { shallow: 0.58, lagoon: 0.55, shelf: 0.58, mid: 0.60, deep: 0.60, abyss: 0.62 } as const;
export const WATER_SAT_CAP_TROPICAL_BONUS = 0.06; // tropical climate and atoll_lagoon preset keep a little more colour
/** HSL: same hue and lightness, saturation min(S, cap). Sand is never capped. */
export function capSaturation(c: readonly [number, number, number], cap: number): [number, number, number];
```
Apply it at the end of `getClimateWaterPalette` (after the preset overrides, so every climate x preset is covered),
gated by `perfOn('waterSatCap')`. Leave the raw constants as they are (one rule, not 25 edited triples).
Resulting temperate values: shallow (0.407, 0.843, 0.793), lagoon (0.221, 0.759, 0.745), shelf (0.187, 0.623, 0.703),
mid (0.165, 0.464, 0.660), deep (0.135, 0.347, 0.540), abyss (0.097, 0.244, 0.415). Rec. 709 luma still falls
monotonically shallow 0.75 > lagoon 0.64 > shelf 0.54 > mid 0.42 > deep 0.32, so the depth gradient stays readable.

In `water3d.ts` (fragment, ~360-396):
- reef lip: `wc = mix(wc, cShallow * 1.18, lip * 0.34 ...)` -> `cShallow * 1.08`, weight `0.28`;
- reef halo: `cShallow * 1.18` -> `cShallow * 1.08`;
- coral: `reefMask * (0.48 + 0.26 * clearT)` -> `(0.40 + 0.22 * clearT)`; `reefGlowAmt` `0.28 + 0.42 * clearT` -> `0.22 + 0.34 * clearT`.
Do not touch the foam (`cFoam`, `foamAmt`, `cFoamLit`), the sand-to-shallow ramp breakpoints or the night tint: the
shoreline foam and the shallow gradient are what make coasts read. `reefStrength` is unchanged
(`naturalSetpieces.test.ts` asserts it).

Test `src/__tests__/waterPalette.test.ts` (fast): for every `WorldClimate` x (no preset, `atoll_lagoon`,
`archipelago_realms`): HSL S of each band <= its cap (+ bonus where it applies) + 1e-6; hue within 1 degree of the
uncapped colour; HSL L within 1e-6; Rec. 709 luma strictly decreasing shallow > lagoon > shelf > mid > deep > abyss;
`sand` unchanged; with `__perfAB.waterSatCap = false` the palette equals the raw constants.

Capture check: `node tools/artReview.mjs --shots coast,wide --base <hash> --freeze`, plus a tropical / atoll world
(`"atoll:<x>,<y>,1.2,0.38,0"`). In the compare PNGs, water pixels (crop the bay) should lose about 20-30 % mean HSV
saturation; foam pixels (luma > 0.9) should keep the same count +-5 %; the sand -> shallow -> lagoon bands must still
be distinguishable by eye at `coast` zoom 1.2.

---

## Perf and risk

| Item | Triangles (showcase) | Draw calls | CPU build | GPU |
|---|---|---|---|---|
| 1 AA | 0 | high +1, medium +3 | 0 | high +0.6-1.2 ms, ~124 MB at 1080p; medium +0.3-0.5 ms |
| 2 Road wear | 0 | 0 | +1 colour pass per road tile | 0 |
| 3a Meadow tint | 0 | 0 | +3 fbm2 per terrain vertex (cached per chunk in `vcCache`) | 0 |
| 3b Tufts | trees near +<= 150k, far 0 | 0 (rarely +1 near-only mesh in a tree-less chunk) | planner ~1-3 ms whole map | small, near zoom only |
| 4 Floodlit | 0 net (faces move solid -> emissive); +144 near per new `floodlights()` | 0 | negligible | negligible |
| 5 Water | 0 | 0 | 0 | 0 (same shader terms, smaller constants) |

Run `node tools/perf/abCompare.mjs` for whole-map vertices and `chunkBuildBench` timings before and after items 2-4;
report base/head `stats3D` for all seven bookmarks (`wide` for tufts' far removal, `night` for the floodlights).

Tests most likely to break, and why:
- `perfBudget.test.ts`: `trees.near` (3.25M) from tufts; `emissive.near` (72k) from washes; the near-LOD parity test
  if tufts are emitted outside the `gFar !== null` gate; `L.trees.far / L.trees.near < 0.25` gets easier, not harder.
- Dark-lot emissive checks (`civicWaterfront.test.ts`, `buildingVariety.test.ts`, the `*Variety` suites): any wash
  emitted without the `lit && !abandoned && !damaged` gate. Use `floodWash`, never raw `{ e: ... }`.
- `civicWaterfront.test.ts` / `coplanarProbe.ts` (`COPLANAR_STRICT`): a wrap that draws a face twice (once in the
  callback, once outside) creates a coplanar duplicate.
- `nightLights.test.ts` and `followUpsPr5.test.ts`: lamp / floodlight expectations; re-read before changing
  `floodlights()` tags.
- `naturalSetpieces.test.ts`: reef boost values (must stay as they are).
- `districtChunkSignature.test.ts`: only if a new visual reads a per-tile input that the signature lacks (none of
  these designs do).
- Picking (`render3d_core`) and `animatedMinY`: not affected (no geometry or people change).
- `roadTypeStays.test.ts`: not affected (sim-level); the new `roadWear.test.ts` guards the visual side.

Main risks: MSAA memory on a 1440p+ window at high (mitigation: `samples = min(4, maxSamples)`; if the Mac shows
pressure, drop to 2 samples, not to SMAA); the depth-resolve blit on unusual drivers (mitigation: `__isoAaForce`
fallback and the format rules above); tufts shimmering at zoom 0.75-1.0 where they are 1-2 px (mitigation: if the art
review shows it, gate emission on a second near LOD tier rather than shrinking tufts).
