# Post-merge review: PR #20 "AD8 round 7: monster era variants (primal, machine age, astral)"

Merge commit `35d1d7f`. Diff: +560/-65 across 9 files (`git diff 35d1d7f^1 35d1d7f`). Reviewed at `35d1d7f`. Current `main` (`70ce991`) already contains it, and none of the reviewed files has changed since (`git diff 35d1d7f main` over `src/render3d/dynamic`, `src/sim/elements.ts` and the two test files shows only a new `lighthouseBeams.ts`).
Read-only review. Nothing under `src/` was touched. I ran no full suite; the targeted runs are listed under Measurements.

## Verdict

The PR is sound. I found no blocking or should-fix issues, and six nice-to-haves, one of which is the PR #1 kraken pattern repeated.

- **Geometry:** the nine new models build with finite positions and no degenerate triangles. The 59 earlier archetypes are byte-identical (sha1 over every vertex attribute: 59 of 59 match the parent commit).
- **Era mapping:** every era from 1 to 5 maps to a model. Missing, zero, out-of-range or NaN eras fall back to the base monster (tested).
- **Sim change:** `era: chosenCiv.era` instead of the hardcoded `4` has no gameplay effect. Only the 3D model changes.
- **Crowd fix:** the PR's `pedestrians.ts` edits are kit tables only and merged cleanly on top of `45771c5`. Monsters and armies are not thinned and do not count against the civilian budget.
- **Cost:** negligible.
  - Startup adds about 2 ms and 0.65 MB of CPU-side vertex data.
  - The bundle grows by 4.7 kB (1.6 kB gzipped).
  - There is no new shader program, no per-frame allocation, and all nine models are at or under 588 triangles (budget 700).
- **Cosmetic misses:**
  - one kelp ribbon floats free of the leviathan;
  - two machine-age decorations (the sky drake's chest reactor and the iron colossus's brow beacon) are fully buried inside the body;
  - the kraken tentacles still all use the roll mode, now in four models.

## Findings (most severe first)

None of these is blocking or should-fix.

### 1. Leviathan kelp ribbons float off the dome
- Severity: nice-to-have. Category: bug (cosmetic). Confidence: confirmed (distances measured); visual impact plausible.
- Location: `src/render3d/dynamic/militaryModels.ts:1353-1356` (`buildLeviathan`).
- What: the three kelp triangles use hardcoded vertices that were not fitted to the mantle. I measured each vertex's distance to the nearest surface of the rest of the body:
  - ribbon 1: 0.011 / 0.006 / 0.001;
  - ribbon 2: 0.023 / 0.010 / 0.006;
  - ribbon 3 (x = 0, z about -0.14): 0.037 / 0.031 / 0.015, so it is a free-standing flat triangle behind the dome, never touching it.
  - At `PX_PER_UNIT` 33.94 and max zoom 2.8, 0.037 is about 3.5 px of visible gap. At zoom 1 it is about 1.2 px.
- Fix: anchor the top vertices on the dome surface (the cone is radius 0.075 at y = 0.14, tilted toward -Z, tapering to a point at y = 0.225). Move ribbon 3 onto the back of the dome, or derive the three anchors from the mantle axis instead of hardcoding x/z.

### 2. Two machine-age decorations are completely buried, and "glowing vents" are not emissive
- Severity: nice-to-have. Category: bug (cosmetic) and improvement (docs). Confidence: confirmed (ray casts, plus emissive histogram).
- Location: `militaryModels.ts:1077` (sky drake chest reactor), `:1244` (iron colossus brow beacon), `:1080` and `:1241` (vents). Claims in `docs/features/military-units.md` (round 7 table) and the comment at `:1239`.
- What:
  - **Sky drake reactor core.** `octa(b, [0, 0.088, 0.072], 0.014, 0.014, CYAN, { e: LANTERN }, 0.006)` sits at the junction where the neck beam leaves the chest. I cast rays from 240 outward-offset sample points across the octa towards 16 camera directions (8 azimuths at 35° and 50° elevation). **0 of 240 were unoccluded.** The 8 triangles and the night glow are never seen. Moving it to (0, 0.070, 0.082) makes about 30% of its surface visible.
  - **Iron colossus brow beacon.** `octa(b, [0, 0.214, 0.082], 0.004, ...)` is inside the brow ridge (y 0.205-0.217) and the head box (top 0.218). **0 of 256 samples were unoccluded.** The "red strobe on the brow" never shows. At y = 0.224 it is 100% visible.
  - **Vents.** The docs and the comment at `:1239` say the colossus stacks have "glowing vents", and the sky drake's thrusters have "cyan exhausts". The caps are only coloured CYAN (`cyl(..., { cap1: CYAN })` passes no `e`). The emissive histogram shows nothing but the core and eyes glowing: iron_colossus has 180 vertices at 1.8 (core and eyes), sky_drake has 132. By night the vents are plain cyan, not lit.
  - The other new add-ons are visible: the tail beacon, the dome beacon, the hull plate front face (250 of 250 grid samples), the halos and the wing stars (100%), and the earth titan's tree (51% for the trunk and 99% for the leaves).
- Fix: raise the colossus beacon above the head (y >= 0.222) and move the drake core lower and forward. Give the vent caps `e: LANTERN` (the `cap1` paint takes it) or drop the "glowing" wording.

### 3. Kraken tentacles all use the roll mode, now in four models (PR #1 finding 3 repeated)
- Severity: nice-to-have. Category: bug (cosmetic, low) and improvement. Confidence: confirmed (mechanism and counts); visual effect plausible.
- Location: `militaryModels.ts:1312-1313` and `:1326` (`addKraken`).
- What: all three limb vectors have a negative pivot Y (`[0.55, -0.02, 0]`, `[0.5, -0.01, cz * 0.11]`, `[0.18, -0.01, cz * 0.2]`). In the shader `aLimb.y < 0` selects the mirrored Z roll and ignores `aLimb.z`.
  - I counted limb triangles by mode in the built geometry. For kraken, leviathan, abyssal_kraken and void_kraken: **240 roll, 0 pitch** (of 362 to 410 triangles).
  - The comment "others pitch" is wrong, and the `cz * 0.11` and `cz * 0.2` pivots are dead. The refactor into `addKraken` copied both into all four models.
  - The effect: tentacles slide about 0.07 units (2.4 px at zoom 1) rather than bending about their roots.
  - There is no tearing: no roll-mode triangle straddles x = 0 (`mixed` = 0).
  - Animated minimum Y is -0.0596 (static -0.035), the same as the base kraken. It is below the waterline and harmless.
- Fix: as in PR #1: use a pivot Y of 0 or more for the ±Z tentacles and arches (pitch mode), or correct the comment and drop the unused Z pivots. The fix now lands once, in `addKraken`, for all four models.
- Compared with the PR #1 warship finding: **not repeated.** This PR adds no new oar or sail animation. The dragon wings (0.138-0.155 units, about 5 px at zoom 1) and the titan limbs (0.053, about 1.8 px) are visible; only the kraken motion is in the wrong mode.

### 4. Sub-pixel detail: beacons and star spots
- Severity: nice-to-have. Category: efficiency (wasted triangles, not a speed problem). Confidence: confirmed (sizes), plausible (visibility).
- Location: `militaryModels.ts:1082`, `:1244`, `:1375` (red beacons, STROBE band); `:1102-1109` (star spots).
- What: the three beacons are octahedra 0.008 to 0.010 across. That is 0.27 to 0.34 px at zoom 1 and at most 0.95 px at max zoom 2.8, so the strobe is sub-pixel at every zoom. Nine star octahedra (3 on the body, 6 on the wings) are 0.008 across and use 72 of the star wyrm's 588 triangles (12%). It is the repeat of PR #1's "work with no visible payoff" in a different place (detail, not animation). The star wyrm is also the costliest new model.
- Fix: leave as is (cost is trivial). If trimming, replace the star octahedra with 2-triangle quads or drop them, and make beacons 0.012 or more across so the strobe reads at gameplay zoom.

### 5. Stale comments and player-facing names after the variants
- Severity: nice-to-have. Category: improvement. Confidence: confirmed.
- Location:
  - `src/render3d/dynamic/pedestrians.ts:69-70` has the "Age I (Dawn Tribes)" doc comment stacked above `PRIMAL_MONSTERS`. TypeScript attaches only the last JSDoc, so `TRIBAL_KIT` lost its comment.
  - `pedestrians.ts:112-113` still says roles a kit leaves out include "monsters". They are now in every kit except Age III.
  - Player-facing text is unchanged: `src/sim/advisors.ts:114` ("Elder Fire Drake" / "Stone Behemoth"), `src/sim/elements.ts:792` and `:820`, `src/sim/units.ts:3327`, `src/ui/modals.ts:2039-2040`. An Age I summon is drawn as a moss-green wyrm and an Age V one as a star wyrm, but the log and the Marshal both say "Elder Fire Drake".
- Fix: move the Age I comment onto `TRIBAL_KIT` and update the comment at `:112`. Optionally pick the display name from the archetype (a small role-and-era name table that also feeds `resolveUnitArch`'s tests).

### 6. Test gaps
- Severity: nice-to-have. Category: improvement. Confidence: confirmed.
- Location: `src/__tests__/militaryUnitArch.test.ts:77-125`, `src/__tests__/r2_people_miracles_render.test.ts:861-905`.
- What:
  - `MONSTER_KITS` re-states the table the code already holds, so it is a change detector. It does not test fallback eras.
  - The sim test covers `spawn_dragon` and `spawn_behemoth` only. The third changed line (`spawn_kraken`, `elements.ts:874`) and the `titan_siege` boss era (`warfare.ts:1310`) are untested.
  - The new water models (leviathan, abyssal kraken, void kraken) are added to the grounded-minimum list but not to an animated sweep. The emissive-band partition and the triangle budget are still unguarded (PR #1 finding 5).
- Fix: add a kraken summon assertion and a fallback-era assertion (both pass today; I ran them as a throwaway). Add a small test that checks every `aEmis` value is in the documented set and that no archetype exceeds 700 triangles.

## Focus-area answers

### Era variants
| Era | Dragon | Behemoth | Kraken |
|-----|--------|----------|--------|
| I, II | wyrm | earth_titan | leviathan |
| III | dragon | behemoth | kraken |
| IV | sky_drake | iron_colossus | abyssal_kraken |
| V | star_wyrm | crystal_titan | void_kraken |

- **How it is picked:** `resolveUnitArch` (`pedestrians.ts:121`) returns `ERA_KIT[u.era]?.[u.role] ?? UNIT_ARCH_MAP[u.role]`. Age III is `{}`, so it takes the base model. `PRIMAL_MONSTERS` is spread into the Age I and Age II kits, and the modern and astral kits name theirs.
- **Fallbacks:** I tested `era` undefined, 0, 6, NaN, -1 and 3.5 for all three roles. All return the base monster. The raider flag cannot capture a monster (`RAIDER_INFANTRY` is soldier, sapper, archer, ranger).
- **Mid-game era change:** a monster has `civId: null`, so `civAi.ts:1271` (era-up propagation to `u.civId === civ.id`) and `units.ts:808` (`getCiv(null)` is `undefined`) never touch it. Its era stays at the summon age. I summoned a dragon in Age 2, advanced the civ through the real `checkAndAdvanceEra` to Age 3, stepped 2 s of sim, and the dragon stayed `era: 2` and `wyrm`. It lives as a primal wyrm in a later city; this is by design (display-only).
- **Save and load:** `serialize` stores `units` whole, so `era` round-trips (verified: the loaded dragon is `era: 2` and `wyrm`). Old saves hold the old hardcoded `era: 4`, so any god-summoned monster in an existing save now draws as the machine-age variant. This is harmless and transient.
- **Per-variant pools:** each variant has its own pool (cap 12), so one era's monsters can no longer exhaust another's.

### Sim change (`src/sim/elements.ts`)
- **What changed:** the three god-power spawns (`spawn_dragon`, `spawn_behemoth`, `spawn_kraken`) store `era: chosenCiv.era` instead of `4`.
- **Gameplay effect: none.** I traced every read of a unit's `era` in `src/sim`.
  - `units.ts:808` assigns it from the unit's civ; monsters have no civ.
  - `civAi.ts:1271` propagates era-ups to the civ's own units only.
  - `units.ts:1589`, `1670-1673` and `1792` are tram, train and freight speeds only.
  - The 2D sprites read `u.era` only in the soldier, siege and paladin blocks, which come after the kraken, dragon and behemoth blocks.
  - Monster HP and attack are literals at the spawn call (520 / 36, 720 / 44, 640 / 40).
  - So the only visible effect is which 3D model draws, plus the `era` field in saves.
- **Invasion bosses were already consistent:** `warfare.ts:1244` and `:1310` use the chosen civ's era (dragon from Age IV up, behemoth below), so a Dawn Tribes world gets an earth titan and Age V gets a star wyrm.

### Crowd fix interaction (`45771c5`)
- The PR's `pedestrians.ts` diff against its first parent is 26 lines, all kit tables. `git diff 45771c5 35d1d7f -- pedestrians.ts` is those same 26 lines, so no crowd-budget hunk was lost.
- The unit loop (step 1, `pedestrians.ts:1009-1086`, with the cull choice at `:1068`) runs before the ambient pass (`:1089`). Only civilian roles use the trimmed `viewR2`; armies, ships and monsters use the full `cullR2`. The keep-hash histogram, the sitter thinning and the budget only see `this.ambient`.
- Throwaway test, wide zoom (cullR 73.5, budget 80): 60 soldiers plus 24 monsters of mixed eras all in view. All 84 drew (60 soldiers, 24 monsters across six variant pools), and the civilian crowd was **exactly the same with and without the army** (80 of 80). So monsters and military are neither thinned nor counted against the budget.

### Cost and shaders
- **Triangles per new model:** see the table below; the doc table matches the built geometry exactly. The worst is star_wyrm at 588 (budget 700).
- **Arcane band:** no shader change. The program cache key is still `iso-dyn-veh-v3`, so there is no recompile and no new program. Arcane triangles per model: wyrm 36, star_wyrm 148, earth_titan 60, crystal_titan 120, leviathan 16, void_kraken 136 (25% to 34% of the Age V models). The fragment branch costs the same whatever it covers.
- **Band partition:** the new values are 1.8 (lantern, night only), 3.2 (strobe) and 5.0 (arcane), all existing and well clear of the thresholds. `STONE_BEHEMOTH.crystalE` keeps 1.7.
- **Animation modes:** dragon wings use the mirrored roll, which is correct for a flap. Titan limbs use pitch (120 triangles). Krakens use roll only (finding 3, repeated).

## Measurements

Method: esbuild bundles each script and `node` v26.4 runs it, importing the real `createArchetypeGeometries`, `createMilitaryGeometries` and `VehicleGeoBuilder`. "Before" is `49598fd` (the PR's first parent) in one throwaway worktree; "after" is `35d1d7f` in another; both removed afterwards. The machine had a load average of about 8.7 from other review agents, so absolute times are inflated. Scripts: `/private/tmp/claude-501/-Users-kevinlee--gemini-antigravity-scratch-isometropolis/f2043cba-57ae-4820-b8fa-aed616f4bb07/scratchpad/rev-pr20/` (`audit.ts`, `probe.ts`, bundled `audit_*.mjs` and `probe_wt.mjs`; the throwaway vitest is `zz_review_pr20.test.ts.txt`).

**Startup (one-off per `DynamicLayer3D`):**
- `createMilitaryGeometries`: 4.9 ms before, 6.8 ms after (+1.9 ms). Minimum of three process runs of 50 warm iterations each.
- Geometry data: 59 archetypes / 62,352 vertices / 3.49 MB before, 68 / 73,950 / 4.14 MB after (+0.65 MB, +18.6%). The pools are `visible = false` until used, so GPU upload waits for first use.
- No effect on chunk mesh build time.

**Bundle:**
- `vite build` main chunk: 2,525.03 kB (765.98 kB gzipped) before, 2,529.73 kB (767.62 kB gzipped) after: +4.7 kB raw, +1.64 kB gzipped.
- `militaryModels.ts` minified on its own: 43,876 B to 47,738 B raw, 14,208 B to 15,559 B gzipped.

**Triangle counts** (`position.count / 3`; 0 degenerate, 0 non-finite, every variant has `aTint` = 0 and is non-tintable):

| Archetype | Triangles | Arcane tris | Night / strobe tris | Limb tris and mode | Max limb displacement |
|-----------|----------:|------------:|--------------------:|--------------------|----------------------:|
| dragon (base) | 476 | 36 | 0 | 168 roll | 0.138 |
| wyrm | 490 | 36 | 0 | 176 roll | 0.155 |
| sky_drake | 552 | 0 | 44 / 8 | 168 roll | 0.138 |
| star_wyrm | 588 | 148 | 0 | 216 roll | 0.138 |
| behemoth (base) | 304 | 60 | 12 (1.7) | 120 pitch | 0.053 |
| earth_titan | 340 | 60 | 0 | 120 pitch | 0.053 |
| iron_colossus | 372 | 0 | 60 / 8 | 120 pitch | 0.053 |
| crystal_titan | 352 | 120 | 0 | 120 pitch | 0.053 |
| kraken (base) | 362 | 16 | 0 | 240 roll | 0.070 |
| leviathan | 368 | 16 | 0 | 240 roll | 0.070 |
| abyssal_kraken | 394 | 0 | 88 / 8 | 240 roll | 0.070 |
| void_kraken | 410 | 136 | 0 | 240 roll | 0.070 |

- Animated minimum Y is 0.0000 for every land variant. It is -0.0596 for the four krakens (under water, same as the base).
- New variants total 3,866 triangles. At pool cap 12 each that is 46,392 on paper; all twelve monster models at cap total 60,096 (the old three: 13,704). Real counts are small, because one monster costs 50 mana or more.
- Per frame: no new allocations. Only pools with a unit in view upload their buffers (at most 12 matrices and swings per pool).

**Geometry identity:** sha1 over every vertex attribute of all 68 geometries: the 59 earlier archetypes are identical to `49598fd`, confirming the "byte-identical" claim in the doc.

**Occlusion tests** (finding 2): Moller-Trumbore rays against every other triangle, from 8 azimuths at 35° and 50° elevation, samples offset 2e-4 along the outward normal. Sky drake core 0 of 240 visible; iron colossus brow beacon 0 of 256; sky drake tail beacon 256 of 256; abyssal dome beacon 256 of 256; hull plate front face (5x5 grid) 250 of 250.

**Targeted tests at `35d1d7f`**, one file at a time with `--maxWorkers=1`, all passing:
- `militaryUnitArch.test.ts` (8 tests), `ambient_crowd_budget.test.ts` (4), `people_looks.test.ts` (4).
- `r2_people_miracles_render.test.ts` filtered to three tests: the 68-archetype geometry check, the all-roles emission check and the `animatedMinY` sweep (3 passed).
- `npx tsc --noEmit`: clean.
- Throwaway `zz_review_pr20.test.ts.txt` (4 tests, run inside my worktree): era fallbacks, a monster's era surviving an era-up and a save/load round trip, a kraken summon in Age 5 giving `void_kraken`, and the 60-soldier plus 24-monster crowd check.

I took no GPU or frame-time measurements. Shader and GPU cost is reasoned from triangle and fragment-branch counts, not profiled.
