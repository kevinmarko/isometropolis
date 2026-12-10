---
name: add-save-field
description: Add new persisted game state to Isometropolis so old saves still load and a restored game behaves the same as the live one. Use whenever a new field on a Tile, a Civilization, WorldState or WorldSnapshot must "survive save/load" or "be remembered across saves", whenever a save needs a migration or a schemaRevision bump, whenever something works in a live game but resets or double-fires after loading (compact / browser save, undo, load), or when a restored game does not match the original (determinism after restore). Also use before touching serialize(), deserialize(), toSnapshot() or restoreFromSnapshot() in src/sim/engine.ts.
---

# Add a saved field

Worked examples in git history: `Tile.vacantSince` (33d3d8f, "Saved games can now remember a closed-down building": 5 files), `Civilization.powerBilledTick` (26efe9d, a billing guard so the first pass after load does not bill twice), `worldSeed` (5da8ce2), rival news in the compact save (8831ef3), the era migration (`migrateLegacyEra`, `ERA_SCHEMA_REVISION` in `src/sim/constants.ts`), the map-size migration (`expandLegacySnapshot` in `engine.ts`).

## 1. Decide: saved or transient?

- **Transient** (rebuilt every pass or every frame): derived coverage flags, `incidents`, `events`, `playerClearedUntil`, traffic volumes, anything the renderer can recompute. Mark the doc comment `(not saved)` and stop here. `restoreFromSnapshot` clears transient runtime on purpose (`resetIncidentRuntime`, `resetEventsRuntime`, `roadVolumeVeh = undefined`).
- **Saved** if losing it changes what the player sees or what the sim decides next: stamps (`vacantSince`), cooldowns, "already announced" bookkeeping (`rivalNews`), billing guards, player choices (`parkStyle`, `casinoTheme`). Write `(saved)` in the doc comment, as the neighbouring fields do.
- A saved *guard* (do-once-per-tick, announced, billed) must be saved, or the first pass after load repeats it.

## 2. Pick the compatibility strategy

| Case | What to do |
|---|---|
| New optional field, an old save without it means "off / none / start fresh" | **Default on load, no version bump.** Type it optional (`?`), read it with `??` or a `typeof` guard. This is almost always right. |
| Missing field needs a non-trivial default (phase-in, copy from another field) | Default in `restoreFromSnapshot`, see `serviceCapacityRules` (marker present = new rules, absent = phase in from `totalTicks`) and `paceYear ?? year`. |
| Stored values change **meaning** (ids, scale, enum), so old values would be wrong | **Bump `schemaRevision`**: raise `ERA_SCHEMA_REVISION` in `src/sim/constants.ts` (it is the only revision constant; reuse it, do not add a second), branch on `(snap.schemaRevision ?? 0) < N` in `restoreFromSnapshot`, put the converter next to `migrateLegacyEra`, and update the test that pins `schemaRevision` (`snapshotV7Migration.test.ts` asserts 8). Apply the converter everywhere the old value is stored (tiles, civs, `rivalNews.eraSeen`). |
| Map size or coordinates change | Extend `expandLegacySnapshot` (shifts every coordinate in civs, units, districts, lines). |
| A structure or enum value is renamed or retired | Map the old id when loading (`cas: volcano` becomes `resorts_world` in deserialize). Never reorder `PACKED_STRUCTURES`; append only. |

Never remove or repurpose a saved key without a migration. A bump makes old saves one-way: say so in the summary.

## 3. Wire it in (in this order)

1. **Type.** `Tile` or `Civilization` or `WorldSnapshot` in `src/types.ts` (optional, with a doc comment saying `(saved)` and what undefined means). For a `WorldState` field also add it to `WorldContext` if the sim reads it through `ctx`.
2. **Compact save, the browser save (`serialize()` in `src/sim/engine.ts`), which is what `main.ts` writes to storage.**
   - Tile field: `if (t.x !== undefined) setExtra('key', t.x)` in the tile loop, and `if (ex.key !== undefined) t.x = ex.key as T` in `decodePackedTiles`. Pick an unused short key (grep `setExtra('` first). Use `!== undefined`, not truthiness, when 0 or false is a valid value (`vacantSince = 0` is a test case). Validate enums on read (`ex.pks in PARK_STYLE_DEFS`).
   - Civilization field: `civs: this.civs` is written whole, so it saves itself; check `restoreFromSnapshot`'s `snap.civs.map` for fields it normalises, and add a `typeof` clamp for anything numeric.
   - WorldState field: add it to the `JSON.stringify` object in `serialize()`. **This is the step that gets forgotten**: rival news was in `toSnapshot()` and `restoreFromSnapshot()` but missing here, so every browser save lost it.
3. **Snapshot path (`toSnapshot()` / `restoreFromSnapshot()`)**, used by undo/redo (`restoreHistorySnapshot`), tests and the legacy path. Tiles are copied with `{ ...t }`, so a flat tile field is automatic, but a nested object or array needs an explicit clone (see `elevatedDeck`, `curveGeom`). A WorldState field needs a line in `toSnapshot()` (deep copy) and in `restoreFromSnapshot()` (validate, default). A player *setting* that undo must not roll back is re-preserved in `restoreHistorySnapshot` (as `crisisSettings` is).
4. **Tile shape.** A new `Tile` field must be declared in `withCanonicalTileShape` in `src/sim/tileShape.ts` (keeps tiles on one hidden class; restored tiles pass through it).
5. **Render signature**, only if it changes how a tile looks: add it to the chunk signature (`tileSig` in `src/render3d/renderer3d.ts`), or a loaded map will not redraw.
6. **Clear it where the thing goes away** (bulldoze, rebuild): `t.vacantSince = undefined` in the demolish path, so it cannot leak onto the next building.

## 4. Determinism after restore

- The random stream (`randFn`, a `mulberry32` seeded from the constructor) is **not saved**. Do not rely on it matching across a load. Anything that must match after load is saved state or a pure function of saved state (`worldSeed`, tile coordinates), never `Math.random`.
- Count time in `ctx.totalTicks`. A year-based rule reads `paceYear`, not `ctx.year` / `.month` (the slow season clock); `calendarClockGuard.test.ts` fails on a new `.year` / `.month` read under `src/sim`, so fix the clock rather than extending its allowlist unless it is a seasonal visual.
- Guards keyed on a tick (`powerBilledTick === ctx.totalTicks`) must be saved, and the code after load must tolerate the guard being missing (old save): treat undefined as "not done yet" only if repeating is harmless.
- Do not do work on load that was already done live (re-applying a bonus, re-announcing, re-billing). `deserialize` runs `evaluateCitySystems` once and then restores a few saved civ fields over it (`savedCivState`, `savedRoadCondition`): if your field is recomputed by the city pass but should be preserved, it needs the same save-then-reapply treatment.

## 5. Tests (a `src/__tests__/<name>.test.ts`, fast)

1. **Round trip, compact:** set the field, `WorldState.deserialize(w.serialize())`, assert equal. Include the edge values (0, false, the empty case). Models: `vacantSave.test.ts`, `utilPower.test.ts` ("the billing guard is saved").
2. **Round trip, snapshot:** `new WorldState(); w.restoreFromSnapshot(w.toSnapshot())` (or `JSON.parse(JSON.stringify(...))` to prove it is plain JSON), assert equal and that nested data is a copy, not shared.
3. **Old save loads with the default:** take `JSON.parse(w.serialize())`, `delete` the new key, deserialize, assert the default and no throw. Models: `rivalNews.test.ts` ("loads a compact save written without rival news"), `snapshotV7Migration.test.ts` (deleted `schemaRevision`).
4. **Migration (only if you bumped):** hand-build an old-format snapshot and assert the converted value; also assert a current-format save is not converted a second time.
5. **Determinism after restore:** run N ticks, save, load, run M more ticks on both the original and the loaded world, and compare the saved field and a few headline numbers. Give both worlds the same stream first (see `e2e_wave4_tier4.test.ts`, which assigns `randFn = mulberry32(0x5eed)` to every restored branch), or random events make them differ for reasons that are not about what you saved.
6. A file over ~8 s goes in `HEAVY_TESTS` in `vitest.config.ts`. Run `npx vitest run --maxWorkers=1 <file>` plus `snapshotV7Migration`, `saveSlots` and `calendarClockGuard`, then `npx tsc --noEmit`.

## Common mistakes

- Added to `toSnapshot` / `restoreFromSnapshot` but not `serialize()` (browser saves lose it), or the reverse.
- Tile field written with `if (t.x)` so a saved 0 or false vanishes.
- Reusing a compact `setExtra` key already taken (grep first), or inserting into `PACKED_STRUCTURES` instead of appending.
- Bumping `schemaRevision` for a plain optional field (needless, and old builds then cannot read new saves), or not bumping when old values change meaning.
- Reading `ctx.year` for an elapsed-time rule; using `Math.random` in anything that must replay.
- A restored value that is not validated (NaN, wrong enum, out-of-range index) from a hand-edited or old save.
- Forgetting `tileShape.ts`, or the render signature for a visual field, so a loaded city looks stale until something redraws it.

## Summary for the user

Say whether the field is saved or transient, which compatibility strategy you used (default on load or revision bump), that old saves load, and which tests pin it.
