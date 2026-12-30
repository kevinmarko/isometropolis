/**
 * Vitest setup: two projects so the quick subset can run on its own.
 *
 *   npm test           -> both projects (the full suite, unchanged coverage)
 *   npm run test:fast  -> only `fast` (everything except HEAVY_TESTS), ~90 s on 4 cores (2026-11-29;
 *                        ~40 s of that is module loading). Keep files that take >= ~8 s in HEAVY_TESTS
 *
 * A test file is "heavy" when it builds whole worlds, runs long simulations or meshes the full map. New test files
 * land in `fast` automatically; if one takes more than a few seconds, add it to HEAVY_TESTS.
 * Timings below are summed per-test durations from a full run (4 workers) on 2026-11-25.
 *
 * Every test is followed by one real event-loop turn (src/test/vitestSetup.ts). Without it, long files of
 * synchronous tests starve the worker's RPC and the run ends with "Timeout calling onTaskUpdate" (exit 1) even when
 * every test passes.
 */
import { existsSync, readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

/**
 * At most 4 workers, and never more than the CPUs this process may use. Many tests are long synchronous loops; with
 * more workers than cores each one runs several times slower. On GitHub's 2-vCPU runner, 4 workers made one file block
 * its worker for over 60 s, which trips vitest's worker RPC timeout ("Timeout calling onTaskUpdate") even though every
 * test passed. (The setImmediate yield in src/test/vitestSetup.ts is the actual fix for that error; the cap keeps
 * tests fast.) Set here rather than as a --maxWorkers flag so the scripts and CI share one value (vitest rejects a
 * repeated --maxWorkers, so a flag in package.json could not be overridden).
 */
const MAX_WORKERS = Math.max(1, Math.min(4, availableParallelism()));

/**
 * Default per-test timeout: a hang detector with room to spare, not a performance budget. It was 15 s until 2026-12-23,
 * when sim ticks had slowed enough that dozens of ordinary tests sat near it, and a test's time swings 1.4x between
 * full runs on 4 cores (2.4x worst). Only tests that need LONGER than this pass their own limit
 * (src/__tests__/support/timeouts.ts). Speed budgets are checked by their own tests.
 * Set TEST_TIMEOUT_MS to raise it on a slower machine: CI uses 135 s because GitHub's 2-vCPU runner runs each test
 * ~2.2x slower. It is a hard ceiling: vitest also fails a synchronous test that overruns it, after the test finishes.
 * Kept here rather than as a --testTimeout flag in package.json because a repeated CLI flag could not override it
 * (see MAX_WORKERS).
 */
const TEST_TIMEOUT_MS = Number(process.env.TEST_TIMEOUT_MS) || 60_000;

export const HEAVY_TESTS = [
  'src/__tests__/aerialLineEditing.test.ts', // ~17 s
  'src/__tests__/simWorker.test.ts', // ~17 s: whole ticks through the worker engine and the game loop
  'src/__tests__/toolCost.test.ts', // ~30 s: every build tool placed, then dragged, against its price badge
  'src/__tests__/ruinLoss.test.ts', // ~50 s: every tool tried on the same unexplored ruin, single clicks and drags
  'src/__tests__/ruinSweep.test.ts', // ~70 s: a ruin on every tile each tool writes, to prove the preview warned
  'src/__tests__/designReroll.test.ts', // ~38 s: lot designs, each case on a fresh world
  'src/__tests__/miracleCooldown.test.ts', // ~13 s: the Solar Inspiration wait, on fresh worlds
  'src/__tests__/rideLine.test.ts', // ~8 s: riding every kind of line, frame by frame
  'src/__tests__/spectacles.test.ts', // ~90 s: show and parade world runs, plus two pace years compared to prove hosting earns nothing
  'src/__tests__/spectacleReloadMoney.test.ts', // ~15 s: towns hosting a show, saved and loaded part way through
  'src/__tests__/warEconomyIntegration.test.ts', // ~15 s: war economy over 50 world ticks and a siege
  'src/__tests__/warConscription.test.ts', // ~8 s: two worlds compared tick by tick
  'src/__tests__/waterfrontBuildings3d.test.ts', // ~7 s: every waterfront piece through the 3D builders
  'src/__tests__/bridgeZFight.test.ts', // ~15 s: coplanar probe over many bridge spans
  'src/__tests__/e2e_expansion.test.ts', // ~100 s, 214 tests: tiered end-to-end workloads
  'src/__tests__/simulation.test.ts', // ~85 s: full civ simulation runs
  'src/__tests__/render3d_e2e_matrix.test.ts', // ~45 s: every structure through the 3D builders
  'src/__tests__/render3d_tier5_adversarial.test.ts', // ~35 s
  'src/__tests__/cleanTechScenarios.test.ts', // ~15 s: two challenge scenarios run through setup and idle ticks
  'src/__tests__/r1_r3_r5_regressions.test.ts', // ~14 s
  'src/__tests__/simIndexesHash.test.ts', // ~9 s: showcase city stepped twice (index and census opt-ins on / off)
  'src/__tests__/vacancyTurnover.test.ts', // ~60 s: multi-year seeded vacancy runs
  'src/__tests__/industrialNeedsZoning.test.ts', // ~11 s: seeded zoning runs
  'src/__tests__/roadStability.test.ts', // ~60 s: two long tick loops on the player's roads
  'src/__tests__/draftStageFidelity.test.ts', // ~30 s: builds and compares two worlds per case
  'src/__tests__/draftToBlueprint.test.ts', // ~12 s: sketch, save, stamp and compare worlds
  'src/__tests__/draftPlanOverlap.test.ts', // ~70 s: commits every pair of overlapping pieces, with undo
  'src/__tests__/simulation_expansion.test.ts', // ~11 s
  'src/__tests__/territoryRecalcEquivalence.test.ts', // ~13 s: showcase city stepped twice (old / new territory recalc)
  'src/__tests__/expansionFeatures.test.ts', // ~11 s (after scenario sweep split out)
  'src/__tests__/scenarioLaunchSweep.showcase.test.ts', // ~15 s: launches all 13 curated scenarios with event-loop yields
  'src/__tests__/faithMilestones.test.ts', // ~24 s: dynamic maxFaith, soft overflow, and 10k-resident Age III growth verification
  'src/__tests__/perfBudget.test.ts', // ~10 s: meshes the whole showcase map
  'src/__tests__/utilPowerAiSim.test.ts', // ~15 s: long computer-civ sim (utilities overhaul, workstream A)
  'src/__tests__/aiGrowth.test.ts', // ~40 s: 150-tick whole-world AI sim (the town-count check waits 50 more ticks)
  'src/__tests__/densityDemand.test.ts', // ~28 s: eight 20-60 tick zoned-strip sims (MULTI_TICK_SIM_TIMEOUT_MS + event-loop yields)
  'src/__tests__/utilWaste.test.ts', // ~35 s: ~100 stepCivilizationsTick calls on whole worlds
  'src/__tests__/tier5_adversarial.test.ts', // ~9 s
  'src/__tests__/e2e_update_suite.test.ts', // ~54 s: update-suite E2E (render, camera, miracles, whole-map chunks)
  'src/__tests__/buildingVariety.test.ts', // ~70 s: sweeps every AD5 building / civic variant for z-fighting and bounds
  'src/__tests__/realWorldBuildings.test.ts', // ~90 s, 871 tests: every real-world landmark at three lot sizes, lit and dark
  'src/__tests__/catalog700.test.ts', // ~35 s: all 700 catalog designs, strict shared-face check at 1x1, 2x2 and 3x3
  'src/__tests__/nycSubwayBridgesStyles.test.ts', // ~30 s (2026-12-20; was over 420 s before its per-vertex expect() calls became plain loops): all 578 world-style buildings through the 3D builders
  'src/__tests__/commercialIndustrialAndVariety.test.ts', // ~4 s alone, up to ~15 s on a busy machine (2026-12-20, after its per-vertex expect() calls became plain loops): commercial and industrial look reachability sweep
  'src/__tests__/waterAndCivicVariety.test.ts', // ~11 s: civic look sweep
  'src/__tests__/sc3kZoningAndVariety.test.ts', // ~20 s: meshes all 16 SC3K archetypes and checks z-fighting
  'src/__tests__/spatialSupplyChainOracle.test.ts', // ~40 s: showcase + organic sims checked call-by-call vs an oracle
  'src/__tests__/cityEvents.test.ts', // ~13 s: a dozen small towns ticked through whole games, concerts and parades
  'src/__tests__/paradeSaveAndRivalEvents.test.ts', // ~12 s: mid-parade save/load determinism and rival festival lifecycle
  'src/__tests__/crisisToggles.test.ts', // ~40 s: 120-tick + 2x 60-tick showcase runs with crisis switches
  'src/__tests__/tickSlicing.test.ts', // ~15 s: sliced vs synchronous macro tick, showcase city stepped twice
  'src/__tests__/neighbourhoodSig.test.ts', // ~9 s: 300+ far-ring edits, each rebuilding a showcase chunk's buildings
  'src/__tests__/reviewFixS2Sim.test.ts', // ~10 s: showcase busy city 260+ units transit sim
  // whole-showcase sim runs split out of their fast files (each passes SHOWCASE_SIM_TIMEOUT_MS)
  'src/__tests__/showcasePacing.showcase.test.ts', // one shared 120-tick showcase run: no war on the player + raid pacing
  'src/__tests__/gridCrisesScale.showcase.test.ts', // ~31 s: 60-84 showcase ticks of grid / water load
  'src/__tests__/worldTensionPacing.showcase.test.ts', // ~20 s: 60 ticks of a new world in peaceful_builder
  'src/__tests__/followUpsPr5.showcase.test.ts', // ~12 s: vegetation of every showcase chunk x4 vs the stream bed (~26 s on CI)
  'src/__tests__/wave3Balance.showcase.test.ts', // 60 showcase ticks: blight stays low, plague contagion stays contained (PR #29)
  'src/__tests__/calendarDefault.showcase.test.ts', // 200 showcase ticks + 680 new-world ticks on the production calendar defaults
  'src/__tests__/paceYearConstruction.test.ts', // 2x 192-tick new-world sims: construction speed on a 12- vs 96-tick pace year
  'src/__tests__/viaductPlacement.test.ts', // ~16 s: every build tool against a viaduct, plus a short zone-growth sim
  // moved from fast on 2026-11-29: each took >= 8 s (summed per-test time, 4 cores) and made test:fast ~4 min
  'src/__tests__/calendarPacing.test.ts', // ~58 s
  'src/__tests__/e2e_wave4_tier5_adversarial.test.ts', // ~39 s
  'src/__tests__/e2e_wave4_tier3.test.ts', // ~29 s
  'src/__tests__/roadBugs_uiAndAi.test.ts', // ~29 s
  'src/__tests__/e2e_wave4_tier2.test.ts', // ~28 s
  'src/__tests__/tourismArchaeology.test.ts', // ~17 s
  'src/__tests__/ruinsAndRelics.test.ts', // ~12 s: whole worlds for ruin growth, relic swaps and an exhibition
  'src/__tests__/campusPhaseB.test.ts', // ~24 s: campus buildings at every level and lot size through the 3D builders
  'src/__tests__/e2e_wave4_tier1.test.ts', // ~22 s
  'src/__tests__/e2e_wave4_tier4.test.ts', // ~22 s
  'src/__tests__/pr8Review.test.ts', // ~17 s
  'src/__tests__/highwayJunctions.test.ts', // ~17 s
  'src/__tests__/roadBugs_removal.test.ts', // ~17 s
  'src/__tests__/elRailRamps.test.ts', // ~16 s
  'src/__tests__/roadPlanner.test.ts', // ~13 s
  'src/__tests__/gridCrises.test.ts', // ~12 s
  'src/__tests__/civicLandmarksHighways.test.ts', // ~12 s
  'src/__tests__/utilitiesScaffold.test.ts', // ~11 s (12 fresh worlds)
  'src/__tests__/utilWater.test.ts', // ~16 s (2026-11-30: 14 tests, ~25 fresh worlds)
  'src/__tests__/utilWaterSim.test.ts', // ~65 s: 300-tick whole-world AI sim
  'src/__tests__/r2_people_miracles_render.test.ts', // ~12 s
  'src/__tests__/renderDirtyList.test.ts', // ~11 s
  'src/__tests__/tramAlignment.test.ts', // ~11 s
  'src/__tests__/bridgeDemolish.test.ts', // ~11 s
  'src/__tests__/roadHierarchy.test.ts', // ~10 s
  'src/__tests__/roadBugs_planner_apply.test.ts', // ~10 s
  'src/__tests__/workforceDemographics.test.ts', // ~10 s
  'src/__tests__/highwayRampAlign.test.ts', // ~10 s
  'src/__tests__/tunnelDemolish.test.ts', // ~9 s
  'src/__tests__/factionsCouncil.test.ts', // ~9 s
  'src/__tests__/mayorCoalitionPolitics.test.ts', // ~11 s (estimated on a busy machine): pledges, mandate perks, challengers
  'src/__tests__/wave4UiIntegration.test.ts', // ~9 s
  'src/__tests__/transitSplineCache.test.ts', // ~9 s
  'src/__tests__/streamChunkInvalidation.test.ts', // ~8 s
  'src/__tests__/editUndo.test.ts', // ~8 s
  'src/__tests__/constructionRender.test.ts', // ~4 s: strict coplanar sweeps across 10 structures x 4 stages x 4 rots x 5 themes
  // [review-fix] X: measured by W1 on the worldgen / terraform work
  'src/__tests__/mapPresets.test.ts', // ~25-36 s: builds every map preset
  'src/__tests__/terraformBrushes.test.ts', // ~10 s
  'src/__tests__/stoneGuarantee.test.ts', // ~12 s: thirty whole worlds (ten presets at three seeds)
  'src/__tests__/coalGeneration.test.ts', // ~15 s: builds every map preset twice, plus twenty whole worlds (ten presets at two seeds)
  'src/__tests__/mineDeposits.test.ts', // ~11-14 s: builds every map preset once, plus small worlds and a few macro ticks
  'src/__tests__/coalMine.test.ts', // ~17 s: 27 small worlds, a few macro ticks each
  'src/__tests__/coalSeamProtection.test.ts', // ~20 s: AI zoning and site picks over seeded worlds
  'src/__tests__/coalSave.test.ts', // ~7 s: close to the limit under full-suite load
  'src/__tests__/oilSave.test.ts', // ~6 s alone (same shape as coalSave): close to the limit under full-suite load
  'src/__tests__/oilDerrick.test.ts', // ~30 s: a dozen small worlds, a seeded rival run and a 120-tick zoning run
  'src/__tests__/oilGeneration.test.ts', // ~20 s: builds every map preset, plus twenty whole worlds (same shape as coalGeneration) [feat-resource-deposits-oil]
  'src/__tests__/coalSales.test.ts', // ~9-11 s: a dozen small worlds, about 35 income steps at ~150 ms each
  'src/__tests__/oilSales.test.ts', // ~11 s: a dozen small worlds, about 50 income steps at ~150 ms each [feat-resource-deposits-oil]
  'src/__tests__/oilHud.test.ts', // ~8 s: drives the real HudView over several worlds, as coalHud does [feat-resource-deposits-oil]
  'src/__tests__/oilRefinery.test.ts', // ~14 s: a dozen small worlds, income steps at ~150 ms each and a 12-tick rival run [feat-resource-deposits-oil]
  'src/__tests__/fishSave.test.ts', // ~9 s: six saves and loads (~1 s each) plus a shared terraform world [feat-resource-deposits-fish-game]
  'src/__tests__/fishGeneration.test.ts', // ~22 s: builds every map preset at two seeds, plus a rerun of each and a few hand-made maps [feat-resource-deposits-fish-game]
  'src/__tests__/huntingLodge.test.ts', // ~17 s: a dozen small worlds, saves and a 60-tick rival run (~10 s of it) [feat-resource-deposits-fish-game]
  'src/__tests__/fishing.test.ts', // ~13 s: three worlds, ~6000 boat realtime steps and a short world-tick run [feat-resource-deposits-fish-game]
  'src/__tests__/huntingHerd.test.ts', // ~30 s: ~23 s of it is two worlds stepped 100 world ticks (the rng twin), the rest small woodlands [feat-resource-deposits-fish-game]
  'src/__tests__/hunterUnit.test.ts', // ~22 s: four spawner runs over real world ticks, plus a 400-tick hunting rate run and small woodlands [feat-resource-deposits-fish-game]
  'src/__tests__/seaLevelPace.test.ts', // ~10 s: a dozen and a half small worlds, saves and a scenario start
  'src/__tests__/oilReserveFeed.test.ts', // ~8 s on a busy container: small worlds stepped whole world ticks, plus saves
  'src/__tests__/exportContractsPort.test.ts', // ~8 s on a busy container: small port worlds stepped whole world ticks, plus saves
  'src/__tests__/climateDiplomacyAi.test.ts', // ~7-11 s: 21 tests, each on a fresh world
];

const ALL_TESTS = ['src/**/*.test.ts'];

/**
 * Guard against silently skipped test files, checked every time this config loads (so every vitest run, both
 * projects, and CI). A test file is "fast" when it matches ALL_TESTS and is not in HEAVY_TESTS, and "heavy" when it is
 * in HEAVY_TESTS, so these checks are what make each file belong to exactly one project:
 *   - every HEAVY_TESTS entry exists and is listed once (a typo'd entry would otherwise be ignored and the file
 *     would quietly run in `fast` instead);
 *   - every HEAVY_TESTS entry matches ALL_TESTS (one that doesn't would run in no project at all);
 *   - no test-looking file (`*.test.*`, `*.spec.*`, `*.e2e.*`) sits anywhere the `src/**\/*.test.ts` glob can't see
 *     it (a `.tsx`, a `.spec.ts` or a file outside src/ would be skipped by both projects and rot unnoticed).
 */
const IGNORED_DIRS = new Set(['node_modules', 'dist', '.git', '.claude', '.anchor']);

function assertEveryTestFileRuns(): void {
  const dupes = HEAVY_TESTS.filter((f, i) => HEAVY_TESTS.indexOf(f) !== i);
  if (dupes.length > 0) throw new Error(`vitest.config.ts: duplicate HEAVY_TESTS entries: ${dupes.join(', ')}`);
  const isRunnable = (f: string): boolean => f.startsWith('src/') && f.endsWith('.test.ts');
  for (const f of HEAVY_TESTS) {
    if (!existsSync(f)) throw new Error(`vitest.config.ts: HEAVY_TESTS entry does not exist: ${f}`);
    if (!isRunnable(f)) throw new Error(`vitest.config.ts: HEAVY_TESTS entry would not match ${ALL_TESTS[0]}: ${f}`);
  }
  const skipped: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = dir === '.' ? e.name : `${dir}/${e.name}`;
      if (e.isDirectory()) {
        if (!IGNORED_DIRS.has(e.name)) walk(path); // skip, never descend into, node_modules etc.
      } else if (/\.(test|spec|e2e)\.[cm]?[jt]sx?$/.test(e.name) && !isRunnable(path)) {
        skipped.push(path);
      }
    }
  };
  walk('.');
  if (skipped.length > 0) {
    throw new Error(
      `vitest.config.ts: test file(s) that no vitest project would run (move to src/, name *.test.ts): ${skipped.join(', ')}`
    );
  }
}
assertEveryTestFileRuns();

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      maxWorkers: MAX_WORKERS,
      testTimeout: TEST_TIMEOUT_MS,
      // Gives each worker's event loop a turn between tests, so vitest's fixed 60 s worker RPC timeout cannot fire
      // during long runs of synchronous tests, whatever the worker count. See src/test/vitestSetup.ts.
      // Both projects inherit it through `extends: true`.
      setupFiles: ['src/test/vitestSetup.ts'],
      projects: [
        {
          extends: true,
          test: { name: 'fast', include: ALL_TESTS, exclude: ['**/node_modules/**', ...HEAVY_TESTS] },
        },
        {
          extends: true,
          test: { name: 'heavy', include: HEAVY_TESTS },
        },
      ],
    },
  })
);
