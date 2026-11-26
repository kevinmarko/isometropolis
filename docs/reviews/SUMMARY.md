# Post-merge review round: 2026-11-25

These are read-only reviews of the merged PRs, covering bugs, loading speed, efficiency and improvements. Each PR has a full report in `pr<N>-review.md`. PR #8 had its own earlier review (`pr8-review.md`), and its fixes are already merged.

**Status:** all 14 should-fix items were fixed on 2026-11-25 by 6 fix agents and merged to main. The last merge was 686baf4, with 800 tests passing. Each report ends with a **Resolution** section saying what was fixed and how. The nice-to-haves below are still open. Two of them are noted as attempted and deferred in the Resolution sections: the wider dirty halo for building variants (pr5/pr7), and the remaining sub-1e-3 coplanar overlaps on older houses (pr3).

| PR | Area | Blocking | Should-fix | Nice-to-have |
|---|---|---|---|---|
| #1 | Military units | 0 | 0 | 6 |
| #2 | UX tooling | 0 | 2 | 7 |
| #3 | Building variety + empty lots | 0 | 4 | 5 |
| #5 | Civic, marina, rip-rap, streams | 0 | 3 | 10 |
| #6 | People and crowds | 0 | 2 | 7 |
| #7 | Building rounds 2–3 | 0 | 0 | 9 |
| #9/#10/#12/#14 | CI and test stability | 0 | 3 | 9 |
| **Total** | | **0** | **14** | **53** |

## Should-fix list

1. ✅ **#3 Bay windows are inside-out.** `bayStack` in kit.ts:2763-2793 is wound backwards, so the bays are culled from the street on cross-gable houses, foursquare houses, mixed-use buildings and townhouses. Townhouses are a regression. The fix is to swap the quad order.
2. ✅ **#3 The density gate never fires in the showcase.** registry.ts:73 uses `zoneDensity`, and showcase lots are all density 3. As a result the Parisian, shop-house and ribbon-office styles never appear there.
3. ✅ **#3 3D empty lots lose the "no road" outline and the density pips** outside the zoning overlay (sprites.ts:8402). The flat pads also don't match the terrain on 41% of zoned tiles.
4. ✅ **#3 Small coplanar overlaps** slip under the test's threshold.
5. ✅ **#5 Streams go stale across chunks.** An edit on a stream tile re-traces the streams but rebuilds only the edited chunk.
6. ✅ **#5 A service plaza beside an elevated highway** ends up `missingUtility: road`. It shows as abandoned, worsens the road penalty, and still earns gold.
7. ✅ **#5 Service plaza income has no cap.** Neighbouring plazas double-count the same highway traffic, and drag placement makes this easy to exploit.
8. ✅ **#6 The pedestrian thinning stride pops.** `pedestrians.ts:970-984` can add or drop up to 71 people in a single 0.5-tile pan step.
9. ✅ **#6 The pedestrian budget isn't enforced.** Seated walkers are never thinned: the count reaches 215 at close zoom against a budget of 160, and 158 at wide zoom against 80.
10. ✅ **#2 The tour fights the follow camera.** After the car step, the remaining steps don't frame their focus, and Esc skips the whole tour.
11. ✅ **#2 The tour's time step does nothing.** `tourDayOverride` pins the sun and snaps the slider back.
12. ✅ **CI: `e2e/e2e_update_suite.e2e.ts` never runs.** If run, 39 of its 98 tests fail on stale constants. Fix it and move it into the suite, or delete it.
13. ✅ **CI: `cancel-in-progress` cancels runs on main.** The #10 merge never got a CI result. Fix: `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`. Also consider branch protection on main.
14. ✅ **CI: the full job re-runs the fast project.** Using `--project heavy` there saves about 75 s per run.

## Notable nice-to-haves

- **#7 Stale variant picks after edits.** Variant routing reads tiles up to 7 away, but the dirty halo is 1 tile.
- **#7 Missing era gate** on the Streamline and fin offices.
- **#5 Visual details:** the Sky Needle fins aren't radial (fix: `rotY: a`), the marina draws through bridges, and the rocks add 66k near triangles.
- **#6 Umbrellas:** they flip for the whole crowd in a single frame and cast no shadow. Sitters also appear in parks that are still under construction.
- **#1 Units:** the classic `addHumanoidBase` path is dead code, the kraken limbs all roll, and the warship oar animation is sub-pixel.
- **#2 Overlays and tooling:** a stale overlay tint shows for about 176 ms when re-enabled, and visual-regress uses a fixed 4.5 s sleep.

## Round 2: PRs #13, #18, #19, #20

| PR | Area | Blocking | Should-fix | Nice-to-have | Status |
|---|---|---|---|---|---|
| #13 | Competitive AI, AI highways/landmarks, lighthouse | 0 | 5 | 7 | Fixes in progress (see pr13-review.md Resolution) |
| #18 | Industrial and port variety | 0 | 1 | 6 | ✅ Fixed: LOD-aware test, 12.8 s to 0.5 s (c62b6d7) |
| #19 | UX review fixes (picking, tint cache) | 0 | 1 | 6 | ✅ Fixed: per-block cache invalidation, 77% hit rate in a running sim (c62b6d7) |
| #20 | Monster era variants | 0 | 0 | 6 | Nothing to fix |

#13 should-fix findings:
1. Player auto-build stalls on the shared landmark wishlist.
2. "One of each" landmarks get built 2–3 times.
3. A 30-Gold gift ends any AI-declared war.
4. The tick is 60–70% slower (AI site search).
5. The showcase is attacked about 60 s into a new game.
