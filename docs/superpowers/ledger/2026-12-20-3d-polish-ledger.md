# 3D polish pass: ruling ledger

Judgment calls made without a check-in, newest last. Plan: `docs/superpowers/plans/2026-12-20-3d-polish.md`.

1. **Scope.** Five items only (AA, road wear, ground cover, floodlights, water). No colour grading, no tilt-shift. HUD files are off limits (PR #168).
2. **AA finding.** The composer's targets are single-sample, so canvas `antialias: true` does not smooth the medium and high tiers. Design chose MSAA scene pass on high, SMAA on medium. This VM (SwiftShader) can check mode selection, errors and edge pixels, but not GPU cost or driver behaviour; those need `npm run perf:bench` on a real GPU.
3. **Models.** Opus wrote the shader/LOD design only. Everything else is Sonnet.
4. **Parallelism.** Five implementer agents on disjoint files (tasks 1-5); the lead owns `perfFlags.ts`, commits, the full suite, captures and the PR.
5. **Floodlight bands.** Lamps move off the neon band (e 1) to the steady band; wall washes use the sub-0.12 facade band already used by the real-world looks.
