# Military Units (AD8)

This pass redesigns the instanced military and monster models: soldier, archer, mage, cavalry, siege, warship, dragon, behemoth and kraken.
- Goals: distinct silhouettes at gameplay zoom, the owning realm's colour on large camera-facing surfaces, and light animation polish.
- Art direction: `docs/art-direction/ad8_military.md`.

## Files
- **`src/render3d/dynamic/militaryModels.ts` (new, owned by AD8)**
  - Holds all nine builders, plus a military-only humanoid base (`addTrooper`) and small oriented primitives built on the shared builder's public `tri`/`quad`: `beam`, `cyl`, `disc`, `octa`, `dtri` and `pennant`.
  - Does not use `addHumanoidBase` (the people art director owns it).
  - Exports `createMilitaryGeometries(newBuilder)` and `MilitaryArchetypeId`.
  - The builder comes in through a structural `MilitaryGeoBuilder` interface, so this module never imports `models.ts` at runtime. There is no import cycle.
- **`src/render3d/dynamic/models.ts`**
  - The nine old builders were removed.
  - Only two lines were added: the import, and `...createMilitaryGeometries(() => new VehicleGeoBuilder())` inside `createRawGeometries()`.
  - Civilian builders, `addHumanoidBase` and `VehicleGeoBuilder` are untouched.
- **`src/render3d/dynamic/types.ts`:** `ARCHETYPE_ANIMATED.siege` and `.warship` are now `true`. Without this, the per-instance `aSwing` buffer was never uploaded for them.
- **`src/render3d/dynamic/materials.ts`:** new **arcane emissive band**, `aEmis > 4.5`.
  - It is a self-coloured, slowly breathing glow that also shows in daylight (x0.6) and is strongest at night (x1.5).
  - Strobes are now the 2.85–4.5 band; existing strobes use 3.2, so they are unaffected.
  - Used for the mage crystal, dragon and behemoth eyes, magma, and kraken eyes.
  - The program cache key is unchanged (`iso-dyn-veh-v3`, which a test asserts).

## Models

| Unit | Scale | Look | Realm colour on |
|------|-------|------|-----------------|
| Soldier | 1.45 | Nasal helm, mail, pauldrons, round shield with boss, spear | Surcoat, hem, crest, shield face, spear pennant |
| Archer | 1.45 | Leather jerkin, peaked hood, quiver with fletchings, 4-segment longbow and string | Cloak mantle and back panel, hood |
| Mage | 1.45 | Flared robe with gold hem, bell sleeves, white beard, crooked two-segment hat, staff with gold prongs and a **glowing violet crystal** | Robe, sleeves, sash, hat |
| Cavalry | 1.4 | Proportioned horse (tapered legs, hooves, chest, neck, head, ears, mane, tail), great-helmed knight, kite shield, couched lance | Caparison, surcoat, plume, kite shield, lance pennant |
| Siege | 1.25 | Wheeled trebuchet: rails, A-frames, iron axle, raised arm with sling and pouch, hanging counterweight crate, stone ammunition | Counterweight cloth (front and back), banner pennant |
| Warship | 1.0 | Oared war galley: stern castle with lit gallery windows and a lantern, forecastle, bronze ram, bowsprit, two masts with yards, 10 oars | Banded square sails, masthead pennant, stern ensign, gunwale shields |
| Dragon | 1.0 | S-curved neck, horned head, jaw, ember maw, glowing eyes, dorsal spines, tail spade, tucked legs, bat wings (finger bones, scalloped two-tone membrane) | Not tinted (monster) |
| Behemoth | 1.0 | Hunched stone golem: chamfered feet, magma core and cracks, mossy boulder shoulders, brow, glowing eyes, tusks, knuckle-dragging fists, back crystals | Not tinted |
| Kraken | 1.0 | Leaning dome mantle with warts, huge glowing eyes with angry brows, beak, 4 rising curled tentacles and 4 arching loops | Not tinted |

- Pedestrians are 1.18x, so the troops stand a head taller than civilians.
- Scale is applied inside `militaryModels.ts`, which scales `aLimb` pivots too. `ARCHETYPE_SCALE` in models.ts is not used for these units.

## Animation
All animation comes from geometry `aLimb` only. `pedestrians.ts` (which emits units and computes swing and bob) is unchanged.
- **Infantry:** full leg stride, but the weapon and shield arms swing only about 0.15–0.2 (civilians swing about 0.85). The result is a disciplined march. The bob already comes from `pedestrians.ts`.
- **Cavalry:** diagonal-pair trot (front-left with back-right), a head and neck nod (0.12) and a tail flick (0.35).
- **Siege:** the counterweight swings like a pendulum about its hinge (0.28) while moving.
- **Warship:** each sail billows about its top yard (0.12), the oars sweep in sync (0.35) and the masthead pennant flaps (0.3).
- **Dragon:** wing roll flap (unchanged mechanism, with new wings).
- **Behemoth:** counter-swinging arms and legs.
- **Kraken:** side tentacles wave with the mirrored wing roll, the others pitch, and the arches sway gently.

### Swing clearance rule (learned the hard way)
- In pitch mode the shader adds an **unscaled** lift of `|sin(angle)| * 0.010`. A model scaled by `k` must keep every ground-touching vertex of a swinging limb within `0.010 / k` of the pivot in Z (raw units).
- Otherwise small swing angles dip the toe below y = 0, and the `animatedMinY` test fails at about −5e-5. This is why:
  - boots are 0.013 long and centred on the hip pivot;
  - hooves are centred under the leg pivot;
  - the behemoth has chamfered soles.

## Triangle counts (from `geometry.position.count / 3`)

| Model | Before | After |
|-------|-------:|------:|
| soldier | 246 | 334 |
| archer | 192 | 288 |
| mage | 216 | 322 |
| cavalry | 186 | 446 |
| siege | 272 | 386 |
| warship | 134 | 452 |
| dragon | 112 | 476 |
| behemoth | 108 | 304 |
| kraken | 276 | 362 |

- The pedestrian (reference) is 156.
- Draw calls are unchanged: one instanced mesh per archetype, with no new materials or textures.
- Worst case with every pool full (pool caps x triangles) is about 170k triangles. Real scenes have only a few dozen units.

## Not done / follow-ups
- **Era variants.** `UnitAgent.era` exists, but the archetype is picked by `UNIT_ARCH_MAP` in `pedestrians.ts`, which AD8 does not own. Musketeers, cannon or steam warships for era 4 and later need new `ArchetypeId`s plus an era-aware lookup there.
- **Ranger, sapper and paladin.** They reuse the archer, soldier and cavalry models and differ only by tint (green, orange and gold). Dedicated tweaks such as a sapper pick or a paladin halo would also need a mapping change in `pedestrians.ts`.
- **Raiders** are tinted red (`0xb8382f`), the same as a red realm. A raider-specific look (for example a black banner) would also need the mapping change.

## Verification
- `npx tsc --noEmit && npm run build && npm test`: 24 files, 574 tests pass, including `animatedMinY`, unit and warfare tests.
- Visual check:
  - A throwaway lab page in `captures/military-units/` (git-ignored) renders every model with the real `getDynamicVehicleMaterial()`, in 4 realm colours, at game zoom (2.8) and close up.
  - It compares against `main` in a second worktree.
  - Captures: `compare_z28.png`, `after_infantry.png`, `after_cav_siege.png`, `after_monsters.png` and `after_night.png`.
