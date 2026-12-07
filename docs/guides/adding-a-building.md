# Adding a building

This guide follows one structure from the simulation to the screen. Read it before you add a building type or a new look for an existing one. The steps are:

1. **Sim:** declare the `StructureType` and its `STRUCTURE_DEFS` entry.
2. **Registry:** route the type to a builder (`buildings/registry.ts`).
3. **Builder:** write `build<Name>(lot)` in the family file.
4. **Kit helpers:** compose it from `kit.ts`, not raw boxes.
5. **LOD:** mark fine detail with `detail()`, and add `farOnly()` substitutes where needed.
6. **Tests and capture:** update the coverage counts, then check it visually.

There is no 2D sprite to draw: the city is drawn only in 3D (`src/render3d`). The 2D canvas on top carries overlays (zoning pads, previews, labels) and the underground view, none of which is per building.

File paths are under `src/` unless stated. Several sessions edit the building files at once, so keep your change to the family file you own plus the registry line.

---

## 0. How a building gets drawn

```
Tile.structure ──► buildings3d.ts buildBuildingsChunk()     one call per 16x16 chunk
                     │  skips 'empty' / 'transport' layers and non-primary tiles of multi-tile lots
                     │  builds a Lot (frame, size, era, lit, weather flags, deterministic random)
                     │  buildProgress < 100 ──► constructionSite() + crane, done
                     ▼
                   registry.ts BUILDING_BUILDERS[structure](lot)
                     │  (district variants may swap the builder: districtStyle.ts)
                     ▼
                   your builder ──► kit.ts helpers ──► Frame ──► GeoBatch (s / e / g / m)
                     ▼
                   renderer3d.ts merges each batch into ONE mesh per chunk (no per-building meshes)
```

Key consequences:

- **There is no building object.** A builder appends triangles to the chunk's merged, vertex-coloured batches and returns. Colour is per vertex, and there are no textures. Do not create `THREE.Mesh`es; HANDOFF.md forbids per-object meshes.
- **Rebuilds are whole-chunk.** A chunk is rebuilt when its tile signature changes (`computeChunkSignature`). Builders must be **pure and deterministic**: the same tiles must give the same triangles. Use `lot.r(salt)` for randomness, never `Math.random()`.
- **Four batches**, reached as `f.b.s / f.b.e / f.b.g / f.b.m`:

  | Batch | Material | Use it for |
  |---|---|---|
  | `s` (solid) | standard lit | walls, roofs, ground, props |
  | `e` (emissive) | lit and glowing at night | windows, lamps, signs. Glow is per vertex (`e` argument). |
  | `g` (glass) | glassy, reflective | curtain walls, domes |
  | `m` (metal) | metallic | masts, rails, finials, cranes |

## 1. Sim side: the structure type

If you only want a new **look** for an existing type, skip to step 3. A district variant is the usual route; see `districtVariant()` in `registry.ts`.

For a genuinely new type:

1. Add it to the `StructureType` union in `types.ts`.
2. Add its `STRUCTURE_DEFS` entry in `sim/constants.ts`: label, costs, `maxHp`, `minEra`, `summary` and so on. Copy a similar entry. `maxHp` matters to the renderer, because `lot.damaged` is `hp < 0.45 * maxHp`.
3. Multi-tile? The footprint comes from `getMultiTileSize()` and the sim's multi-tile placement. Only the **primary** tile (its `multiTileOrigin`) calls your builder, and the lot covers `w x h` tiles.

## 2. Registry: route the type to a builder

`render3d/buildings/registry.ts` holds two tables, and both must know about the type:

- `STRUCTURE_COVERAGE[type]` is the render layer: `'building'`, `'park'`, `'transport'` (drawn by `roads3d.ts`) or `'empty'`. **Every** `StructureType` must appear here, or TypeScript fails.
- `BUILDING_BUILDERS` is assembled from the family tables `MODULAR_BUILDERS`, `INDUSTRIAL_BUILDERS`, `CIVIC_BUILDERS`, `LANDMARK_BUILDERS` and `WONDER_BUILDERS`. Add your type to the family's `...StructureType` union and its `*_BUILDERS` record. The registry spreads those records in for you.

`assertStructureCoverage()` throws at test time if a `'building'` type has no builder function.

Pick the family file by what the building is:

| File | Holds |
|---|---|
| `modular.ts` | RCI zone buildings (houses, apartments, shops, offices) |
| `industrial.ts` | industry, utilities, infrastructure |
| `businesses.ts` | diverse supply-chain commercial & industrial park businesses, companies, factories, warehouses |
| `commercialIndustrialVariants.ts` | commercial/industrial park, company, factory & warehouse 3D variants |
| `civic.ts` / `civicExpansion.ts` | civic, transit, defence, culture |
| `nightlife.ts` / `venues.ts` | nightlife venues, casinos, arenas & cultural venues |
| `parksAndAttractions.ts` / `parkStyles.ts` | spruced-up parks, coastal resorts, zoos & theme parks |
| `landmarks.ts` / `heroKit.ts` | hand-made hero landmarks |
| `wonders.ts` | mega-wonders |
| `archetypes.ts` / `*Variants.ts` | alternative looks used by district & era variants |
| `realWorld/` | looks modelled on real-world buildings (with Living Inspector credits) |
| `world/` / `worldStyles.ts` / `worldSkyscrapers.ts` | all 8 world architectural styles & skyscraper catalogs |
| `spatialVariety.ts` | deterministic 2D lattice anti-clustering picker (`stratifiedIndex` / `stratifiedPick`) |

## 3. The builder

A builder has the signature `(lot: Lot) => void`. Here are the `Lot` fields you will use most (see `interface Lot` in `kit.ts`):

| Field | Meaning |
|---|---|
| `f` | `Frame`: local coordinates centred on the lot, already rotated to face the street |
| `hu`, `hv` | half extents of the footprint along local `u` and `v`, in tiles (0.5 for a 1x1 lot) |
| `y0` | world Y of the lot base. Frame calls add it for you, so local `y = 0` is ground. |
| `era`, `level`, `density`, `style`, `theme`, `district` | what to build and in which architectural language |
| `lit` | night-light probability: 0 when unpowered, abandoned or road-cut, about 0.2 when damaged, about 0.65–0.78 when healthy |
| `abandoned`, `damaged`, `scorched` | weathering states. Pass colours through `weatherCol(lot, c)`. |
| `waterSides`, `railSides` | which local sides face water or rail (piers, quays, platforms) |
| `r(salt)` | deterministic 0..1 random per lot. Use a different salt for each decision. |
| `civCol` | the owning civilisation's accent colour (flags, banners) |

**Frame coordinates.** `+v` is the street front, `+u` is to its right, and `y` is up. Everything is in tile units, so one floor is `FLOOR_H`. Keep geometry inside `[-hu, hu] x [-hv, hv]`, minus `MARGIN` (0.06) if you want a pavement gap. Frame primitives include `box`, `rbox` (rectangle from corners), `cyl`, `dome`, `gable`, `hip`, `prismU`, `flat`, `face`, `quad` and `tri`. The first argument is always the batch.

A minimal but complete example, a two-floor kiosk with a hipped roof:

```ts
// in civic.ts (for example)
function buildKiosk(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);           // grime / scorch / abandonment tint
  const seed = lot.tx * 89 + lot.ty;                        // stable per-lot seed for helpers

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  const wall = wc(era <= 2 ? P.stucco[0] : P.limestone[1]);
  const trim = wc(P.limestone[2]);
  const roof = wc(P.slateDark);

  // Walls with windows on every side. Returns the Y of the block top.
  const topY = windowedBlock(f, u0, v0, u1, v1, 0, 2, { wall, trim, roof, lit, boarded, parapet: false }, seed);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.09, roof, { kind: 'hip', overhang: 0.015, lit: boarded ? 0 : lit, seed, trim });

  detail(f, () => {                                         // near-only props (step 5)
    if (!boarded) {
      lampPost(f, u1 - 0.04, hv - 0.04, 0, 0.08, lit > 0);
      bench(f, 0, hv - 0.05, true);
    }
  });
}

export const CIVIC_BUILDERS: Record<CivicStructureType, (lot: Lot) => void> = {
  // ...
  kiosk: buildKiosk,
};
```

`buildSchool` in `civic.ts` is a good, real model at about 60 lines: plaza, windowed block, gabled roof with dormers, cupola, clock, then props.

Rules the tests enforce, so build them in from the start:

- **Lights follow `lit`.** When `lit === 0` (an unpowered or abandoned lot) nothing may be emissive. Pass `lit` into every window or lamp helper. Never hard-code a glow, and never use the `e` batch with a fixed `e > 0`. This is checked by `graphicsMeshAndCache.test.ts` ("dark-lot lit=0 zero-emissive invariant across all buildings") and by the emissive tests in `render3d_e2e_matrix` and `render3d_tier5_adversarial`.
- **Finite geometry only.** Guard divisions by footprint sizes (multi-tile lots can be `1 x N`). The matrix tests check every buffer for NaN.
- **Stay on the lot.** Spilling onto the neighbouring tile overlaps the next building or road, and chunk-border lots get cut at the chunk edge.

## 4. Kit helpers (`render3d/buildings/kit.ts`)

Compose from helpers instead of raw boxes. They carry the art direction: palettes, window rhythm, night schedules, weathering and LOD splits. Useful ones:

| Need | Helper |
|---|---|
| Walls with window rows, cornice and shopfront | `windowedBlock(f, u0, v0, u1, v1, y, floors, style, seed)` → top Y |
| Glass or office tower with setbacks | `curtainTower(lot, ...)`, `chamferedBlock`, `chamferedPodium` |
| Plan shapes | `lShapeBlock`, `uShapeCourtyardBlock`, `hShapeBlock` |
| Roofs | `pitchedRoof` (gable, hip, dormers, chimney), `mansard`, `decoCrown`, `octRoofCrown`, `variedFlatRoof`, `roofClutter`, `roofGarden` |
| Facade detail | `band`, `parapet`, `cornice`, `plinth`, `awning`, `portico`, `clockFace` |
| Domes and civic accents | `domeOnDrum`, `flagPole`, `beacon` |
| Ground | `groundPlaza` (paved forecourt, returns its top Y), `lawn`, `pad`, `fence`, `fountain` |
| Props | `lampPost`, `bench`, `car`, `container`, `hvac`, `waterTank`, `chimneyStack`, `brazier` |
| Waterfront | `pierPilings`, `timberPiling`, `seawallCoping`, `mooringBollard`, `cargoCrates`, `waterfrontGangway` |
| Colour | `P` (palette), `tintCol(lot, c)` (per-lot variation), `lotWalls(lot, kind)`, `lightRoof`, `weatherCol` |
| Decisions | `pick(arr, h)`, `glassAllowed(lot)`, `coreFactor(lot)` (how downtown the lot is) |

Before writing a new helper, search `kit.ts`. It is long (2,600+ lines) and most things exist. Put a genuinely reusable helper in `kit.ts`, and a one-off in your family file.

## 5. Level of detail: `detail()` and `farOnly()`

Buildings have a near and a far LOD packed into the **same** chunk meshes; the full design is in `docs/perf/building_lod.md`. Below `BLDG_LOD_ZOOM` (0.65) the renderer switches each chunk mesh's draw range, which costs no extra draw calls.

- `detail(f, () => { ... })`: everything drawn inside is **near-only**. Wrap things that are sub-pixel at city scale: lamps, benches, bollards, vents, sills, mullions, chimneys and door canopies.
- `farOnly(f, () => { ... })`: a cheap **far-only** stand-in. Use it when removing near detail would change how the building reads from afar, for example a flat colour patch where a roof garden was. (`roofClutter` does this.)
- **Never** put massing, roofs, cornices, fascias or awnings in `detail()`. They carry the silhouette and the palette, and the wide shot would look wrong.
- In tests and tools, batches have no LOD children. `detail()` then simply draws into the normal batches and `farOnly()` draws nothing, so geometry tests see the full-detail building.
- Scopes nest safely. Code that records vertex ranges must read them from `batch.sink ?? batch`.

`windowRows`, `roofClutter` and `windowedBlock` already split themselves, so using the helpers gets you most of the LOD for free. Check the triangle saving with the `wide` capture below (compare `stats3D`), and A/B it with `window.__bldgLod = false` in the browser console.

## 5b. No shared face planes (z-fighting)

Two different-coloured faces on the same plane flicker in the game. The tests catch it: T5-01 (whole showcase plus
every type) and T5-25 (strict, across themes, eras and rotations) in `render3d_tier5_adversarial.test.ts`, and the
`findCoplanarOverlaps` helper in `src/__tests__/helpers/render3dProbe.ts` for your own test.

- Stack layers at distinct heights. `pad()` has a minimum height of 0.006, so a decal "on" a pad at 0.006 collides
  with it; keep a millimetre or two between layers.
- Don't let a prop's side sit exactly on a wall or parapet plane: leave a small gap or overlap it clearly.
- **Anything built on top of a roof must cut the roof clutter it covers.** `roofClutter` fills the whole roof, so a
  tower, penthouse or crown added afterwards lands on top of items. `windowedBlock` and `chamferedBlock` call
  `cullBuriedClutter` for this; a new block helper that can stand on a roof must call it too. Otherwise give the
  roof call a `reserve` rect or use a smaller roof rect.

## 6. Tests and visual check

1. **Coverage counts.** Adding a `StructureType` changes the totals asserted in several tests. Search and update them deliberately, and don't loosen them:
   ```bash
   grep -rn "enforces exact [0-9]* StructureType\|all [0-9]* buildings\|builderKeys.length" src/__tests__
   ```
   The main ones are `render3d_e2e_matrix.test.ts` ("enforces exact N StructureType values"), the dark-lot test in `graphicsMeshAndCache.test.ts` ("all N buildings") and its `builderKeys.length` count. The numbers grow with every new type, so search rather than trusting a number written here.
2. **Fast loop while iterating** (about 12 s):
   ```bash
   npm run test:fast
   ```
   Then run the full suite before you hand off. The heavy E2E files build every structure through the 3D builders.
   ```bash
   npx tsc --noEmit && npm run build && npm test
   ```
3. **A focused test for your builder** (optional but encouraged). `buildingLod.test.ts` shows how to build a chunk of the showcase city with `buildBuildingsChunk` and inspect the batches. For a single lot, build a `ChunkBuildContext` as `render3d_core.test.ts` does (`makeChunkContext`). Assert finite positions, a sensible height, and zero emissive at `lit = 0`.
4. **Look at it.** Start the dev server (`npm run dev`), place the building, and capture:
   ```bash
   SHOTS="mine:120,120,2.2,0.40,0;mine_night:120,120,2.2,0.92,0;mine_far:120,120,0.55,0.38,0" node tools/capture.mjs captures/<your-task> before
   ```
   Check day, night (lights follow `lit`) and far zoom (LOD). Then confirm you didn't change anything else:
   ```bash
   node tools/visual-regress.mjs
   ```
   Run it after making references with `--update` on the commit before your change. See `docs/features/ux-tooling.md`.
5. In the browser, click the building with the Inspect tool. The 3D outline height comes from your actual geometry, which is a quick sanity check that nothing floats or sinks.

---

## Appendix: a new design for a building that already has themes (casino resorts)

Some types carry a per-tile design (`Tile.casinoTheme`). Adding one is a look, not a type: add the id to `CasinoTheme`, `CASINO_THEMES` / `CASINO_THEME_DEFS`, a `case` in `buildNeonCasino` and a picker button. Keep `CASINO_VARIANTS` (the random-roll pool) unchanged unless you are replacing a design in the same slot, because changing its length reshuffles every existing city's casinos; retire an id by migrating it in `engine.ts` deserialize. LED screens on any flat face reuse the Sphere's GPU picture through `lcdEmisTag(row, col)` (see `ledWall` in `nightlife.ts`). The step-by-step recipe, the pitfalls and the in-game placement trick live in the `add-building` and `playtest` skills.
