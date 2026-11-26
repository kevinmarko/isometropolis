# Post-merge review: CI and test-stability PRs (#9, #10, #12, #14)

Scope: PR #9 "CI: type-check, build and fast tests on every PR" (1196d10), PR #10 ".anchor/ ignore, test-stability fix superseded by main" (392ac23), PR #12 "Fix flaky npm test: yield between tests, 60 s timeout for whole-map builds" (339ff01), PR #14 "CI: run the full npm test suite in a parallel job" (b607a23). Reviewed against current main (b607a23). Read-only; the only things run were `gh` queries, two small timing scripts, `tsc` on a scratch tsconfig and one targeted vitest run of the orphaned `e2e/` suite (see finding 1).

## Verdict

The CI and test configuration are in good shape and do what they claim. Triggers (PR, push to main, manual), Node 22, npm caching (cache hit, `npm ci` takes about 2 s), read-only permissions, per-ref concurrency and job timeouts are all correct. A failing test really fails the job: run 45703667904 failed with exit 1 on the original RPC-timeout flake, and no step uses `continue-on-error` or `|| true`. `vitest.config.ts` has exactly one `setupFiles` key, and the fast/heavy split covers all 35 test files exactly once (25 fast + 10 heavy; CI log counts match `git ls-files`). The yield hook is correct and costs about 26 us per test (17 ms for the whole suite). Every CI run since the flake was fixed is green except one that was cancelled by a newer push. The real problems are around the edges. A 3,205-line E2E suite is silently excluded from both runs, and 39 of its 98 tests now fail. CI is advisory because main has no branch protection or ruleset. The full job re-runs the fast tests. Several comments and docs are stale.

Counts: blocking 0, should-fix 3, nice-to-have 8.

## Findings (most severe first)

### 1. `e2e/e2e_update_suite.e2e.ts` is run by nothing and has rotted (39 of 98 tests fail)
- Severity: should-fix. Category: improvement (coverage). Confidence: confirmed.
- Location: `e2e/vitest.config.ts:1-9`, `vitest.config.ts:40` (`ALL_TESTS = ['src/**/*.test.ts']`), `package.json:6-11` (no script), `.github/workflows/ci.yml`.
- What goes wrong: the file is named `*.e2e.ts` and lives outside `src/`, so neither the `fast` nor the `heavy` project picks it up. No npm script or CI step uses `e2e/vitest.config.ts`. It was added in c1e2f9a and has not run in CI since. I ran it once with `--config e2e/vitest.config.ts --maxWorkers=1`: 39 failed, 59 passed, 54 s. The failures are stale constants, for example "expected 256 to be 288" (`MAP_SIZE`, T1-F5-*, T1-F6-*) and "expected 81 to be 74" (building registry size, T1-F2-01/05). So 39 tests make claims about the game that are no longer true, and the other 59 are real coverage nobody runs.
- Fix: either delete the suite, or fix it and rename it to `src/__tests__/…test.ts` and add it to `HEAVY_TESTS` (it takes about 54 s locally, so it belongs in heavy). Rewriting the stale constants to import `MAP_SIZE` and so on would stop it rotting again.

### 2. No branch protection or ruleset on main, so CI is advisory
- Severity: should-fix. Category: improvement (process). Confidence: confirmed.
- Evidence: `gh api repos/kevinmarko/isometropolis/branches/main/protection` returns 404 "Branch not protected", and `rulesets` returns `[]`.
- What goes wrong: nothing forces the "Build and fast tests" or "Full test suite" jobs to pass before merging. PR #10 (392ac23) was merged while its main run was still going, and that run was cancelled (finding 3).
- Fix: add a ruleset requiring the two job names (`Build and fast tests`, `Full test suite`), at least on PRs. Skip this if you deliberately want advisory CI as a solo developer.

### 3. `cancel-in-progress: true` also cancels runs on main
- Severity: should-fix. Category: improvement. Confidence: confirmed.
- Location: `.github/workflows/ci.yml:19-21`.
- What goes wrong: the concurrency group is `ci-${{ github.ref }}`, so a second push to main cancels the first main run. Run 45712189786 (merge of #10, 392ac23) was cancelled in its "Fast tests" step when #7 was merged 2 minutes later. That commit therefore has no completed CI result. Now that the full job takes about 8 minutes, back-to-back merges will cancel the long job on main more often.
- Fix: `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`, so superseded PR runs are cancelled but every main commit gets a complete result.

### 4. The full job re-runs the whole fast project (about 17% of its CPU)
- Severity: nice-to-have. Category: efficiency. Confidence: confirmed (from the CI log).
- Location: `.github/workflows/ci.yml:52-66`, `package.json:10`.
- Measurements (run 45714671430, 2-vCPU runner): the full job takes 475 s of test wall time, with 894 s of summed test time (heavy 741 s, fast 153 s). The fast job already runs the fast project in 76 s. Changing the full job to `npx vitest run --project heavy` would save about 153 / 2 = about 75 s wall (7.9 min down to about 6.5 min). The floor for heavy alone is `e2e_expansion` at 224 s on one worker plus the rest on the other.
- Trade-off: `npm test` would then not be exercised as a command in CI, but the two jobs together cover all 35 files. Keep `TEST_TIMEOUT_MS` on the heavy job. A bigger gain needs splitting heavy across two jobs by explicit file groups (not `--shard`, which can't be balanced here because `e2e_expansion` alone is 30% of heavy time).

### 5. Single synchronous tests on CI are 35-55% of the 60 s RPC timeout, and the comments mislead about timeouts
- Severity: nice-to-have. Category: bug risk (future flake). Confidence: plausible.
- Location: `src/test/vitestSetup.ts` ("Limitation" paragraph), `vitest.config.ts:28-36`.
- Evidence: the yield hook cannot help inside one test. The longest single tests in the CI log were `buildingVariety` "new archetypes…" 32.3 s, Tier 4 "builds all 144 chunks" 23.9 s, T5-07 22.4 s and T4-10 21.4 s. A runner 2x slower than the current one would push the first past 60 s and bring back the `Timeout calling "onTaskUpdate"` failure with no obvious cause.
- Related inaccuracy: the config comment says the timeout "only catches hangs". I checked `node_modules/@vitest/runner` `withTimeout`: a synchronous test that takes longer than the timeout is failed after it finishes (`now() - startTime >= timeout`). So the timeout is also a hard per-test ceiling, which is why 15 s flaked on slow machines.
- Fix: in the 3-4 whole-map tests, loop over chunk rows and `await new Promise(r => setImmediate(r))` between rows. Correct the comment.

### 6. Timeout knobs are only partly centralised
- Severity: nice-to-have. Category: improvement. Confidence: confirmed (static read); no failure observed.
- Location: `src/__tests__/support/timeouts.ts`; literals at `e2e_expansion.test.ts:106,1279,1537,1958,2957,3199,3381,3604,4476,4662,4715,4761,5163`, `bughunt.test.ts:125,199`, `buildingVariety.test.ts:216,234,277,309`, `civicWaterfront.test.ts:93,164`, `r2_people_miracles_render.test.ts:394`, plus `beforeAll` timeouts of 30_000 in `render3d_*`.
- What goes wrong: `TEST_TIMEOUT_MS` scales only the default test timeout. Explicit per-test literals and `hookTimeout` (default 10 s; not set anywhere) do not scale, so a slower runner needs a code change per test. Today the margins are fine: the slowest test observed against an explicit limit is T4-10 at 21.4 s against 35 s, and no test with an explicit 15 s limit appeared in the list of tests slower than 6.5 s. `timeouts.ts` holds one constant while other files each hard-code 30/60/90 s (the PR #12 consolidation was only partial).
- Fix: put `HEAVY_TEST_TIMEOUT_MS`, `BEFORE_ALL_WORLD_MS` and so on in `timeouts.ts` and use them everywhere. Optionally set `hookTimeout` from the same env variable.

### 7. Stale comments and docs left behind by the PR #12 / #14 consolidation
- Severity: nice-to-have. Category: improvement. Confidence: confirmed.
- `src/test/vitestSetup.ts:2` says "wired up through `test.setupFiles` in vite.config.ts"; it is `vitest.config.ts`.
- `docs/HANDOFF.md:28` says `test:fast` "is what CI runs" (CI now runs both) and `--testTimeout=15000` (now `TEST_TIMEOUT_MS`). `:29` says perfBudget uses `it(..., 90_000)` (now `WHOLE_MAP_BUILD_TIMEOUT_MS` = 60 s). `:95` says the CI takes about 1 minute. `:98` still describes the deleted `support/yieldBetweenTests.ts` as the fix.
- `docs/features/ux-tooling.md:17` says "nine" heavy files (now 10). `HANDOVER_M8_3D.md:19` quotes the old `vitest run --maxWorkers=4 --testTimeout=15000` script.
- Fix: update the lines, or append "superseded" to the old HANDOFF entries.

### 8. `vitest.config.ts` is outside tsc, so config mistakes are invisible
- Severity: nice-to-have. Category: improvement. Confidence: confirmed.
- Location: `tsconfig.json:17` (`"include": ["src"]`).
- What goes wrong: this is how the duplicate `setupFiles` key from the PR #10/#12 merge slipped through (the second key silently won). Including the file in a scratch tsconfig gives only `Cannot find module 'node:os'` and `Cannot find name 'process'`, because there is no `@types/node` (the setup file declares `setImmediate` by hand for the same reason).
- Fix: add `@types/node` as a devDependency, then include `vitest.config.ts` and `vite.config.ts` in tsc. With object literals in a typed `defineConfig`, a repeated key is a compile error.

### 9. Nothing guards the file-matching rules
- Severity: nice-to-have. Category: improvement. Confidence: plausible.
- Location: `vitest.config.ts:40-41,67-77`.
- What goes wrong: `ALL_TESTS` is `src/**/*.test.ts`, so a new `foo.test.tsx`, `foo.spec.ts` or a test outside `src/` would be skipped everywhere with no warning (the `e2e/` suite in finding 1 is exactly this). A renamed or typo'd `HEAVY_TESTS` entry is silently ignored; the file then just runs in `fast`, making the fast job slow.
- Fix: a 10-line test that globs `**/*.{test,spec}.*` outside `node_modules` and asserts each is matched by `ALL_TESTS`, and that every `HEAVY_TESTS` path exists.

### 10. Action and runtime versions
- Severity: nice-to-have. Category: improvement. Confidence: confirmed.
- Evidence: every run annotates "Node.js 20 is deprecated … `actions/checkout@v4`, `actions/setup-node@v4` … forced to run on Node.js 24". CI uses Node 22 while the local machine runs Node 26.4.0; there is no `.nvmrc` or `engines` field.
- Fix: bump the two actions to their current majors; add `.nvmrc` (and use `node-version-file`) so local and CI versions are one decision.

### 11. A failed build hides the test results in the fast job
- Severity: nice-to-have. Category: improvement. Confidence: confirmed (by the step order).
- Location: `.github/workflows/ci.yml:36-43`.
- What goes wrong: `npm run build` runs before `test:fast` with no `if: ${{ !cancelled() }}`, so a type error means no test results from that job (the full job still reports them).
- Fix: either add `if: ${{ !cancelled() }}` to the fast-test step, or leave it, since the fast job is only about 110 s.

### 12. Per-test world restore in `e2e_expansion` is a modest fixed cost
- Severity: nice-to-have. Category: efficiency. Confidence: confirmed (measured), low value.
- Location: `src/__tests__/e2e_expansion.test.ts:84-100`; 195 call sites of `createIsolatedWorld`.
- Measurement: `new WorldState(…, true)` plus `restoreFromSnapshot` takes 75-92 ms locally (full generation 100 ms, `toSnapshot` 34 ms), so about 190 ms on the CI runner, times about 195 uses = roughly 18 s local (about 40 s on CI) out of the file's roughly 100 s local (224 s on CI). The snapshot cache is already doing its job; further savings need read-only tests to share a world per `describe`, which risks cross-test coupling. Not recommended unless CI time matters more.

## What I checked and found correct
- `ci.yml`: triggers; `concurrency.group` per ref; `permissions: contents: read`; `timeout-minutes` 15 / 30 against real durations (2-3 min / 8 min); `cache: npm` hits; `npm test` and `npm run build` return non-zero on failure and fail the job; the two jobs are independent so a slow full job does not delay the fast one.
- `vitest.config.ts`: single `setupFiles` key, inherited by both projects through `extends: true`; `TEST_TIMEOUT_MS` falls back to 15 s on an unset, empty, zero or non-numeric value; `MAX_WORKERS` is 2 on the runner and at most 4 locally; project include/exclude are consistent (verified 25 + 10 = 35 = files on disk, in the CI log).
- `src/test/vitestSetup.ts`: the double `setImmediate` hop forces a poll phase between tests; the native `setImmediate` is captured at load, so `vi.useFakeTimers()` cannot hang it. Measured cost is 25.7 us per hop (5,000 hops in Node), so 678 tests add about 17 ms in total.
- `src/__tests__/support/timeouts.ts`: 60 s for whole-map builds against 24 s observed on CI, so 2.5x headroom.
- PR #10 `.gitignore` entry `.anchor/` is harmless and correct.

## CI runs (gh run list, 2026-11-25)

On main:

| Run | Commit | Result | Duration |
|---|---|---|---|
| 45715398394 | b607a23 (PR #14 merge) | success | build+fast 1 m 50 s; full 7 m 29 s |
| 45712547409 | PR #7 merge | success | 2 m 11 s (fast only) |
| 45712189786 | PR #10 merge (392ac23) | cancelled by the next push | n/a |
| 45710289699 | PR #8 merge | success | 2 m 00 s |
| 45709260314 | PR #12 merge (339ff01) | success | 1 m 32 s |
| 45705875054 | PR #5 merge | success | 2 m 03 s |
| 45705325042 | PR #9 merge (1196d10) | success | 1 m 41 s |

On PRs, run 45714671430 (the PR #14 branch) took 1 m 43 s for build+fast and 8 m 08 s for the full job, both green.

The only failure in the last 20 runs is 45703667904, PR #9's first attempt: all 133 tests passed but the job exited 1 on `Timeout calling "onTaskUpdate"`. This is the flake that #10 and #12 fixed, and nothing has failed since (about 15 later runs).

Fast job step breakdown (run 45714671430): install 2 s, `tsc` + `vite build` 18 s, fast tests 76 s (25 files, 190 tests; vitest reports 128 s of summed test time across 2 workers).

## Slowest test files on the 2-vCPU runner (full-job log, summed per-file durations)

| File | Project | Time | Tests |
|---|---|---|---|
| e2e_expansion | heavy | 224.5 s | 214 |
| simulation | heavy | 180.8 s | 71 |
| render3d_e2e_matrix | heavy | 98.7 s | 123 |
| render3d_tier5_adversarial | heavy | 77.7 s | 22 |
| buildingVariety | heavy | 55.6 s | 5 |
| r1_r3_r5_regressions | heavy | 28.2 s | 14 |
| simulation_expansion | heavy | 24.5 s | 10 |
| pr8Review | fast | 20.4 s | 20 |
| expansionFeatures | heavy | 19.7 s | 8 |
| tier5_adversarial | heavy | 17.8 s | 20 |
| r2_people_miracles_render | fast | 15.6 s | 9 |
| factionsCouncil | fast | 14.9 s | 5 |
| perfBudget | heavy | 13.2 s | 1 |

The five largest account for 637 s of the 894 s total. The HEAVY_TESTS comments in `vitest.config.ts` (about 100 s, 85 s, 45 s, 35 s, 25 s) are local 4-core numbers, roughly 2.2x lower, which matches the CI log. The slowest individual tests are one-offs that already carry explicit timeouts (`buildingVariety` 32 s, Tier 4 whole-map 24 s, T5-07 22 s, T4-10 21 s).

Cheap speed-ups, in order of value: (a) finding 4 (drop the duplicated fast run from the full job, about 75 s wall); (b) move `pr8Review`, `r2_people_miracles_render` and `factionsCouncil` (50 s together on CI) only if the fast job gets too slow, since they currently fit; (c) finding 12.

## Measurements and how they were taken
- CI durations and per-file times: `gh run view <id> --json jobs` and `--log` (ANSI stripped) for runs 45714671430 and 45715398394.
- Yield hook cost: a Node script doing 5,000 awaits of a double `setImmediate` hop, 25.7 us each.
- World restore cost: a throwaway vitest file in the scratch directory timing `new WorldState`, `toSnapshot` and `restoreFromSnapshot` locally.
- Orphaned e2e suite: `npx vitest run --config e2e/vitest.config.ts --maxWorkers=1` once (39 failed, 59 passed, 53.7 s); `tsc` on a scratch tsconfig showed the file itself type-checks.
- The full `npm test` was not run locally.

## Resolution (should-fix findings 1, 3 and the guard from 9; finding 4 and the timeout comment from 5)

- Finding 1 fixed: `e2e/e2e_update_suite.e2e.ts` moved to `src/__tests__/e2e_update_suite.test.ts` and added to `HEAVY_TESTS`; `e2e/vitest.config.ts` and the empty `e2e/` folder deleted. The real constants are the opposite of what the review's message suggested: MAP_SIZE is 256 (older 288 saves are cropped), not 288. All 98 tests now pass (about 54-90 s, run alone with `--maxWorkers=1`). Stale expectations now derive from MAP_SIZE, LEGACY_MAX_MAP_SIZE, CHUNK, CHUNKS_PER_SIDE, SHOWCASE_OFFSET, the legacy-migration centring offset and `STRUCTURE_COVERAGE`. Far-edge probe coordinates are written `<old coordinate> + SHIFT` (`SHIFT = MAP_SIZE - LEGACY_MAX_MAP_SIZE`). No tests were deleted; the meaningless `expect(MAP_SIZE).toBe(288)` lines were removed.
- Finding 2 not changed, as instructed (no repo settings touched). Recommendation for the user: add a ruleset or branch protection on main requiring the `Build and fast tests` and `Full test suite` jobs. The job names were kept so such a rule keeps working.
- Finding 3 fixed: `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`.
- Finding 4 fixed: the full job runs `npx vitest run --project heavy`; the fast project runs only in the fast job. `npm test` locally still runs both.
- Finding 5 (comment only) fixed: the config comment now says the timeout is a hard per-test ceiling. The whole-map test chunking was not done.
- Finding 9 (guard) fixed: `vitest.config.ts` throws at load time if a HEAVY_TESTS entry is duplicated, missing, or outside `src/**/*.test.ts`, or if any `*.test|spec|e2e.*` file exists outside what the glob covers. Verified by dropping a `src/foo.spec.ts`, which failed the config load. Also fixed the stale `vite.config.ts` reference in `src/test/vitestSetup.ts`.
