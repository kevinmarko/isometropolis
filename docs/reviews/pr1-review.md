# Post-merge review: PR #1 "AD8: redesigned military and monster units"

Merge commit `dac3d76`. Diff: +1078/-173 across 7 files. Reviewed against current `main` (`b607a23`).
Read-only review. Nothing under `src/` was touched. I ran no full test suite; the only tests run were single files (listed under Measurements).

## Verdict

The PR is sound and I found no blocking or should-fix issues.

- **Geometry:** all nine models build with finite positions and no degenerate triangles.
- **Realm colour:** it reaches the large surfaces correctly. Parts are tagged `aTint = 1` and multiplied by `instanceColor`, and `emitVehicle` writes the colour per instance for every tintable pool.
- **Emissive band:** the new `aEmis > 4.5` band partitions cleanly from the existing bands. Only mage, dragon, behemoth and kraken use it, and strobes (3.2) are untouched. The window-schedule thresholds in `materials3d.ts` belong to a different material and cannot clash.
- **Cost:** negligible.
  - Startup adds about 2 ms.
  - The minified module is about 6 kB gzipped.
  - There is no per-frame allocation, and the animation adds at most about 4 bytes per instance per frame of upload.
  - The worst-case triangle budget is high on paper, but real armies are small.
- **Compatibility:** birds and boats use their own Lambert material (`lifeGeo.ts`), so they cannot be affected. Civilian archetypes only use `aEmis` values up to 3.2. The picker does not depend on model size.
- **What's left:** six nice-to-haves. They are dead code left behind in `models.ts`, a duplicated builder interface, a kraken limb-mode mismatch, warship animation that is sub-pixel, missing test coverage for the newly animated siege and the emissive bands, and no zoom-based LOD for army triangles.

## Findings (most severe first)

None of these is blocking or should-fix.

### 1. Classic `addHumanoidBase` path is now dead production code
- Severity: nice-to-have. Category: improvement. Confidence: confirmed.
- Location: `src/render3d/dynamic/models.ts:676-785`. The stale comment is at `models.ts:686`.
- What: this PR deleted `buildSoldier`, `buildArcher` and `buildMage`, which were the only callers of the classic (no `looks`) path of `addHumanoidBase`. Every remaining production caller passes `looks` (`models.ts:1017,1040,1069,1096,1117`). The only caller of the classic path is `people_looks.test.ts:91`.
  - The classic body and the `helmet` / `prop` options (`steel`, `hood`, `wizard`, `spear_shield`, `bow_quiver`, `mage_staff` and others) are about 90 lines that are built by nothing in the game.
  - The `HumanoidOpts` comment still lists "soldier, archer, mage, militaryModels.ts" as existing callers, and none of them is.
  - `mage_staff` there uses a glow of `e: 1.6`, which silently disagrees with the new arcane band if anyone revives it.
- Fix: delete the classic path and the unused `helmet` / `prop` options. Re-point the `people_looks.test.ts:91` test to something that is actually shipped, or drop it. If it is kept deliberately, mark it `@deprecated` and fix the comment.

### 2. `MilitaryGeoBuilder` duplicates `VehicleGeoBuilder`'s signatures
- Severity: nice-to-have. Category: improvement. Confidence: confirmed.
- Location: `src/render3d/dynamic/militaryModels.ts:22-62`.
- What: a 40-line structural interface re-states `tri`, `quad`, `box`, `taperedBox`, `wheelX`, `shipHull` and `toGeometry`. The stated reason is to avoid an import cycle.
  - `VehicleGeoBuilder` is already exported from `models.ts`.
  - `import type { VehicleGeoBuilder } from './models.ts'` is erased at compile time, so it adds no runtime cycle.
  - Any new builder method that a unit kit needs must now be added in two places.
  - `tsc` does catch drift at the `createMilitaryGeometries(() => new VehicleGeoBuilder())` call site, so this is a maintenance cost, not a bug.
- Fix: replace the interface with a type-only import. Keep `newBuilder` as the injected factory if you want the runtime decoupling.

### 3. Kraken limbs all use the Z-roll mode, not pitch; comment and doc are wrong
- Severity: nice-to-have. Category: bug (cosmetic, low). Confidence: confirmed for the mechanism, plausible for the visual effect.
- Location: `src/render3d/dynamic/militaryModels.ts:847-848` and `:856`, read against `src/render3d/dynamic/materials.ts:92`.
- What: in the shader, `aLimb.y < 0` selects the mirrored Z roll, and `aLimb.z` is ignored in that mode.
  - Both tentacle groups are given a negative pivot Y (`[0.5, -0.01, cz*0.11]` and `[0.18, -0.01, cz*0.2]`), as are the side tentacles (`[0.55, -0.02, 0]`).
  - I counted the limb triangles by mode in the built geometry: 240 of 240 kraken limb triangles are roll mode. Nothing pitches.
  - The comment at `:847` ("others pitch") and `docs/features/military-units.md` ("the others pitch") are therefore wrong, and the `cz*0.11` and `cz*0.2` pivot values are dead.
  - The tentacles that lie along ±Z roll about a pivot at the model centre instead of pitching about their roots. The roots move about ±0.03 and the tips about ±0.05. Overall displacement is up to 0.070.
  - The animated minimum Y is -0.0596, versus the static -0.035. That is below the waterline, so it is hidden by water and harmless today.
  - I checked for tearing: no roll-mode triangle straddles x = 0 (minimum |x| is 0.017), so there is no `wingSide` flip.
- Fix: if pitch was intended for the ±Z tentacles and arches, use a pivot Y of `0.0` or more (pitch mode). Otherwise correct the comment and the doc and drop the unused Z pivots.

### 4. Warship oar, sail and pennant animation is effectively sub-pixel
- Severity: nice-to-have. Category: efficiency (wasted effort, not wasted cost). Confidence: confirmed (shader math replicated in a script).
- Location: `militaryModels.ts:633-668` (sails, oars). The swing comes from `pedestrians.ts:952-953`.
- What: the shader offers pitch about X and roll about Z. Oars lie along X, so a pitch about X only twists them about their own axis.
  - Peak vertex displacement over a full swing: oars 0.0100, main sail 0.0112, mizzen sail 0.0067, pennant 0.0218 world units. The hull is 0.76 long, so oars move about 1.3% of the hull length.
  - At `PX_PER_UNIT` = 33.9 px/unit and zoom 1.65 that is under 1 px for the oars. At zoom 2.75 it is about 1 px.
  - The whole swing runs at the walker cadence of 8.5 rad/s (about 1.35 Hz), which is fast for a ship.
  - The docs claim "oars sweep in sync" and "sails billow". Neither is visible. Runtime cost is trivial, so this is a nice-to-have, not a perf bug.
- Fix: either accept it and soften the docs, or add a yaw-pivot mode to the shader (touching both the vehicle and depth materials) if a visible oar stroke is wanted. A slower warship-specific swing rate in `pedestrians.ts` would also help.

### 5. No tests were added, and the newly animated siege is not covered by `animatedMinY`
- Severity: nice-to-have. Category: improvement (tests). Confidence: confirmed.
- Location: `src/__tests__/r2_people_miracles_render.test.ts:861-875` (`animatedLandIds`).
- What: the PR flipped `ARCHETYPE_ANIMATED.siege` and `.warship` to `true` and added no test. The land-archetype `animatedMinY` list does not include `siege`.
  - I replicated the shader math for siege over swing in [-1, 1]. The animated minimum Y is 0.00000, so there is no bug today. The counterweight crate's bottom stays at least 0.048 above the deck.
  - The emissive-band partition (arcane above 4.5, strobes 2.85 to 4.5) is guarded by nothing. The only existing check is the program-cache-key string.
  - There is no triangle-budget assertion against the `ad8_military.md` budget table (about 400 for infantry, 550 for cavalry, 650 for siege and warship, 700 for monsters).
- Fix: add `'siege'` to `animatedLandIds`. Add a short test that checks three things: every `aEmis` value across the archetypes is in the documented set, only mage, dragon, behemoth and kraken exceed 4.5, and the military triangle counts are within the budget table.

### 6. No unit LOD or budget at far zoom
- Severity: nice-to-have. Category: efficiency. Confidence: plausible. The numbers are measured; whether it matters on a real GPU is not.
- Location: `militaryModels.ts` models, with emission in `pedestrians.ts:888-958`.
- What: civilians got a per-frame budget and a trimmed cull radius in AD7. Military and monster units always draw at full detail at the full view radius.
  - At the wide bookmark (zoom 0.55) a 334-triangle soldier is about 3 px tall (0.154 units × 33.9 px/unit × 0.55, before iso foreshortening).
  - Fine detail (shield boss, belt buckle, fletchings) is only about 1 px across even at zoom 2.75, and smaller at gameplay zoom.
  - Cost against the old models: the cap-worst case rises from 88,960 to 151,832 triangles (+71%). An illustrative 150-unit army (60 soldiers, 40 archers, 20 cavalry, 10 mages, 6 siege, 8 warships, 3 dragons, 3 behemoths) rises from 31,684 to 51,972 (+20.3k, about 3% of the 682k wide scene).
  - The shadow pass re-draws the pools whenever the shadow map updates.
  - The effect is small, but it is the only scaling cost in the PR and nothing bounds it.
- Fix: if profiling shows it matters, skip emitting units below a zoom threshold, or collapse to a cheap shared proxy beyond it. Otherwise leave it.

## Measurements

All numbers were taken on the current `main` checkout. Scripts are in `/private/tmp/claude-501/-Users-kevinlee--gemini-antigravity-scratch-isometropolis/f2043cba-57ae-4820-b8fa-aed616f4bb07/scratchpad/rev-pr1/` (`audit.ts`, `anim.ts`, `emis.ts`, `roll.ts`).

Method: esbuild bundles each script, then `node` v26.4 runs it. It imports the real `createArchetypeGeometries`, `createMilitaryGeometries` and `VehicleGeoBuilder`.

**Startup (geometry build, one-off per `DynamicLayer3D`):**
- `createMilitaryGeometries`: 1.96 ms per call (warm average of 50 runs).
- `createArchetypeGeometries`, all 35 archetypes: 16.3 ms on the first call, 4.7 ms warm (average of 20).
- No effect on chunk mesh build time.

**Bundle:**
- `militaryModels.ts` minified: 16.3 kB raw, 6.2 kB gzipped (esbuild `--minify`, `three` external).
- The removed old builders were about 100 lines; net growth is roughly +13 kB raw.
- Current `npm run build`: 2,449.5 kB (741.0 kB gzipped) for the main chunk, built in 2.6 s.

**Triangle counts** (`position.count / 3`; they match the doc table):

| Archetype | Triangles | Pool cap | Cap × triangles |
|-----------|----------:|---------:|----------------:|
| soldier | 334 | 128 | 42,752 |
| archer | 288 | 96 | 27,648 |
| mage | 322 | 48 | 15,456 |
| cavalry | 446 | 64 | 28,544 |
| siege | 386 | 24 | 9,264 |
| warship | 452 | 32 | 14,464 |
| dragon | 476 | 12 | 5,712 |
| behemoth | 304 | 12 | 3,648 |
| kraken | 362 | 12 | 4,344 |
| **Sum** | | | **151,832** |

- The old models give 88,960 at the same caps. The doc's "about 170k" is slightly high; the real figure is 151.8k.
- 0 degenerate triangles and 0 non-finite positions in all nine models.
- Tinted vertex share: soldier 18%, archer 17%, mage 43%, cavalry 12%, siege 8%, warship 25%. Dragon, behemoth and kraken have none, by design.

**Per-frame GPU upload (military pools only, worst case):**
- When a pool has count above 0, the instance matrix, swing and colour buffers are re-uploaded at full capacity. Summed over all nine pools at cap that is about 33.8 KB per frame.
- Practical values are far smaller, because only pools with units on screen upload.
- There is no per-frame allocation. The emit path is unchanged and reuses scratch objects.

**Emissive-band audit** (all 35 archetypes):
- Distinct `aEmis` values: 0, 0.35, 0.4, 0.85, 0.9, 0.95, 1.2, 1.5, 1.7, 1.8, 1.9, 2, 2.2, 2.3, 2.4, 2.5, 2.6, 3.2 and 5.
- Window band (0.01 to 1.05): 17 archetypes.
- Night self-colour band (1.05 to 2.85): 19 archetypes.
- Strobe band (2.85 to 4.5): fire_engine and medic_cart only, at 3.2.
- Arcane band (above 4.5): mage, dragon, behemoth and kraken only, at 5.0.
- No value sits on or near a threshold, so interpolation noise cannot flip a band.

**Animation extents** (shader math replicated; swing swept over [-1, 1]):
- `animatedMinY` for soldier, archer, mage, cavalry, siege, dragon and behemoth: 0.00000.
- Warship: -0.012 (the static keel).
- Kraken: -0.0596 (tentacles below the waterline; see finding 3).
- Warship peak vertex displacement: oars 0.0100, main sail 0.0112, mizzen sail 0.0067, pennant 0.0218.
- Siege counterweight: 0.0095.

**Targeted tests on current `main`**, run one file at a time with `--maxWorkers=1 --testTimeout=120000`; all pass:
- `people_looks.test.ts` (4 tests) and `cityLife.test.ts` (4 tests).
- `r2_people_miracles_render.test.ts`, filtered to three tests: the 35-archetype geometry check, `animatedMinY` and the all-new-UnitRoles emission check.

I took no GPU or frame-time measurements. Shader and GPU cost is reasoned from vertex counts, not profiled.
