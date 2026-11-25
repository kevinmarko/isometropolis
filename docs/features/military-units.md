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

## Round 2: role variants and era IV+ gear
> **Retired in round 5.** The musketeer, rifleman, cannon and steamship below were replaced by the near-future Age IV kit, to match the game's Age IV names. Their builders are in git history: commits `bf21956` (round 2) and `e60ac09` (the hussar, round 4). The sapper, ranger, raider and paladin from this round are unchanged.

Every unit now resolves its model through `resolveUnitArch(u)` in `src/render3d/dynamic/pedestrians.ts`. It replaces the plain `UNIT_ARCH_MAP[u.role]` lookup and applies these rules in order:
1. **Raiders.** Raiding infantry (soldier, sapper, archer, ranger) render as `raider`. Raiding cavalry, mages and siege keep their own models. Raiders are always tinted warband red (`0xb8382f`); that check now runs before the ranger, sapper and paladin role tints.
2. **Era IV and later** ("Age IV: Modern Metropolis", which also covers Age V; since round 3 this is the `GUNPOWDER_KIT` entry of `ERA_KIT`):
   - soldier becomes `musketeer`;
   - archer becomes `rifleman`;
   - siege becomes `cannon`;
   - warship becomes `steamship`.
3. **Otherwise** the role map applies. Sapper, ranger and paladin now map to their own models in every era.

| Archetype | Replaces | Tris | Look | Realm colour on |
|-----------|----------|-----:|------|-----------------|
| musketeer | soldier, era IV+ | 278 | Black shako with gold plate, realm coat with skirts, white breeches, white crossbelts, cartridge box, musket with bayonet at "shoulder arms" | Coat, skirts, shako pompom |
| rifleman | archer, era IV+ | 278 | Wide slouch hat, rifle held across the body at the ready, pack with bedroll, powder horn | Jacket (mid realm), hat band |
| sapper | soldier look for sappers | 324 | Kettle helmet with a night-lit miner's lamp, leather apron and pouches, pickaxe over the shoulder, iron-hooped powder keg | Tunic |
| ranger | archer look for rangers | 336 | Peaked hood, tattered zig-zag cape, recurve bow, hip quiver, **hawk on the shoulder** | Mantle, cape, hood |
| raider | raiding infantry | 308 | Iron cap with curved horns, braided red beard, fur mantle and ragged cloak, bare arms, bearded axe | Painted round shield (warband red) |
| paladin | cavalry look for paladins | 516 | Off-white horse with steel chamfron, gold-crowned winged great helm, **glowing cross** on the shield, raised holy standard with a gold finial | Caparison, surcoat, banner, shield |
| cannon | siege, era IV+ | 246 | 12-segment spoked wheels, trail to the ground, bronze barrel with muzzle swell and dark bore, ramrod, guidon | Carriage cheeks, guidon |
| steamship | warship, era IV+ | 398 | Iron hull, sloped casemate with 6 gun muzzles, fore turret with twin guns, lit pilot house, bronze ram, twin funnels, signal mast | Funnel bands, mast pennant, stern ensign |

- The new infantry share `addTrooper` and scale (1.45). The paladin is 1.4 and the cannon 1.25.
- `buildCavalry` is now `buildMountedKnight(b, { paladin })`, so cavalry and paladin share the horse. Cavalry's caparison hem changed from gold to dark realm, so the gold hem is the paladin's signature.
- Animation:
  - Musketeers and sappers swing their free arm but keep the weapon arm still.
  - Riflemen hold the rifle in both hands (small swing on both arms).
  - The steamship's smoke puffs sway and its pennant flaps.
  - The cannon is static (`ARCHETYPE_ANIMATED.cannon = false`).
- Pool caps: musketeer 128, rifleman 96, raider 96, sapper 64, ranger 64, paladin 32, steamship 32, cannon 24.
  - An empty pool is invisible and costs no draw call. Each new archetype that appears adds one draw call.
- Tests:
  - `src/__tests__/militaryUnitArch.test.ts` covers the era, role and raider rules, the realm-tinted parts and a 700-triangle budget.
  - `r2_people_miracles_render.test.ts` now expects the era-4 meshes (its units spawn at era 4), checks 43 archetypes and adds the six new animated land models to the `animatedMinY` sweep.

## Round 3: Ages I and II
`resolveUnitArch` now reads a per-era kit table, `ERA_KIT` in `pedestrians.ts`, instead of an `era >= 4` branch.
- Raiding infantry is still checked first.
- Then `ERA_KIT[u.era][u.role]`, then the role's base model.
- Age III's kit is empty, so it uses the base (medieval) models.
- A unit with no era (an older save) falls back to the base model.

| Archetype | Replaces (era) | Scale | Tris | Look | Realm colour on |
|-----------|----------------|------:|-----:|------|-----------------|
| tribesman | soldier (I) | 1.45 | 357 | Bare chest, hide kilt, fur sash, bone necklace, topknot, two feathers, tall oval hide shield with a bone stripe, flint-headed spear with a feather tassel | War-paint chest stripes and eye mask, headband, feather, shield face, tassel |
| hunter | archer (I) | 1.45 | 324 | Wolf pelt worn as a hood (snout and ears), wolf mantle, bare arms, bark quiver, short self bow | Dyed tunic, hide cloak and hem |
| hoplite | soldier (II) | 1.45 | 386 | Corinthian helm with a T opening, fanned crest and tail, linen cuirass and pteruges, bronze greaves that stride with the legs, bronze-rimmed aspis with a cream Λ, dory with a bronze head and butt spike | Crest, aspis face, chlamys, skirt hem |
| bowman | archer (II) | 1.45 | 366 | Forward-curling Phrygian cap with lappets, beard, gorytos with a gold plaque, double-curved Scythian bow | Tunic, sleeves, skirt, cap |
| chariot | cavalry (II; I until round 6) | 1.3 | 660 | Two trotting horses (no ears) with plumes, yoke and pole, two-wheeled car, warrior in a bronze helm with a shield on his back and a raised spear | Saddle-cloths, plumes, breastwork and side panels, crest, back shield, pennant |
| ram | siege (I) | 1.25 | 456 | Wheeled shed, steep gabled hide roof with seams and a ridge pole, log on chains with a bronze ram's head that **swings fore and aft** while moving | Roof (the biggest top-down realm surface of any unit), seams, pennant |
| ballista | siege (II) | 1.25 | 454 | Wheeled platform, stock, torsion frame with sinew springs and bronze washers, arms, bowstring, bolt, winch. Static. | Platform, front board, pennant |
| canoe | warship (I) | 1.0 | 386 | Dugout hull, carved prow and stern posts, outrigger float on booms, crab-claw sail that **sways**, four paddlers whose paddles **sweep** | Sheer band, prow head, sail (two tones), paddler tunics |
| trireme | warship (II) | 1.0 | 418 | Dark hull, outrigger oar boxes, **three staggered banks of 5 oars a side** (flat blades, so 30 oars cost 120 tris), painted bow eyes, bronze ram, aphlaston stern, steering oars, sail with a cream sun disc that **billows**, marines' shields | Sail and hem, aphlaston tips, masthead pennant, alternate shields |

- **New helpers in `militaryModels.ts`:**
  - `ovalShield`: front fan, back fan and rim;
  - `stripe`: a painted bar on any plane (the Λ and the bow eyes);
  - `flatOar`: a 4-tri double-sided oar;
  - `hullHalfTop`: the warship's hull-width function, now shared.
- **`addHorse()`:** the horse was extracted from `buildMountedKnight` so the chariot can harness two.
  - It takes an offset and an `ears` flag.
  - A geometry hash of all 43 earlier archetypes was identical before and after the refactor.
- **Registered in `types.ts`:** 52 archetypes now.
  - Pool caps: tribesman and hoplite 128, hunter and bowman 96, chariot 48, canoe and trireme 32, ram and ballista 24.
  - All nine are tinted. All are animated except the ballista.
- **Tests:**
  - `militaryUnitArch.test.ts` checks the full 5-era by 5-role table, the missing-era fallback and raiding chariots, and puts all 17 era and role models under the 700-triangle budget with tinted parts.
  - `r2_people_miracles_render.test.ts`:
    - now expects 52 archetypes;
    - treats canoe and trireme as water models;
    - adds tribesman, hunter, hoplite, bowman, chariot and ram to the `animatedMinY` sweep.
- **Why the chariot is over the cavalry budget:** two horses cost about 190 tris each. The first draft was 822. Hidden detail was cut to reach 660: crew legs behind the breastwork, the axle and hubs under the floor, saddle-cloth hems, reins, and the horses' ears (the plume replaces them).

## Round 4: Age IV cavalry and the Age V kit
> The hussar from this round was retired in round 5, along with the rest of the musket kit. The Age V kit is unchanged.

- `GUNPOWDER_KIT` now also maps cavalry to **hussar**.
- Age V gets its own `ASTRAL_KIT` instead of reusing the gunpowder kit. Its looks follow the game's own Age V names in `sim/constants.ts`: "Celestial Paladin", "Solar Cannon", "Star Dreadnought".

| Archetype | Replaces (era) | Scale | Tris | Look | Realm colour on |
|-----------|----------------|------:|-----:|------|-----------------|
| hussar | cavalry (IV) | 1.4 | 544 | Black horse (`addHorse`), pointed shabraque with a cream edge, sheepskin, white breeches, black boots, gold frogging, pelisse with fur trim, moustache, busby with a bag and a plume, curved sabre raised | Shabraque, dolman, pelisse (dark), raised sleeve, busby bag |
| celestial | soldier (V) | 1.45 | 366 | Marble plate, flared gold-rimmed pauldrons, smooth helm with a **glowing visor** and gold crest fin, **glowing halo**, glaive with a violet crystal blade, hexagonal shield with a glowing six-point star | Tabard, shield field |
| starbow | archer (V) | 1.45 | 296 | Marble helm with a glowing visor and a swept realm fin, marble shoulder plate, gold-hemmed cloak, a crystal floating over the shoulder, **bow and string of violet light** with a gold grip | Tunic (mid realm), cloak, fin |
| pegasus | cavalry (V) | 1.4 | 522 | White horse with a gold mane and hooves and a forehead gem, **feathered wings with gold leading edges that flap (wing roll) while moving**, celestial rider with a halo, lance of light | Caparison, rider's surcoat, pennant |
| solar_cannon | siege (V) | 1.25 | 266 | Marble hover sled on four **glowing anti-grav pads** (they touch the ground), gold mounts, marble barrel with three gold rings, violet crystal focus lens, **sky-facing gold solar dish** with a glowing core. Static. | Sled side panels, guidon |
| dreadnought | warship (V) | 1.0 | 314 | Marble hull, **glowing violet keel line**, stepped marble citadel with gold tiers and night-lit windows, crystal spire, twin-gun turret, gold ram blade | Two big **solar fins** on gold spars (they flex under way), stern ensign |

- **New helper:** `halo()`, a flat double-sided ring (4 tris per segment).
- **Registered in `types.ts`:** 58 archetypes.
  - Pool caps: celestial 128, starbow 96, hussar 64, pegasus 48, dreadnought 32, solar cannon 24.
  - All six are tinted. All are animated except the solar cannon.
- **Existing models unchanged:** a geometry hash of all 52 earlier archetypes is identical before and after.
- **Tests:**
  - `militaryUnitArch.test.ts`: Age IV cavalry → hussar, the full Age V kit, raiding pegasi, and the six new models in the budget and tint check.
  - `r2_people_miracles_render.test.ts`:
    - expects 58 archetypes;
    - its era-4 cavalry now spawns `dynamic-hussar`;
    - treats the dreadnought as a water model;
    - adds hussar, celestial, starbow and pegasus to the `animatedMinY` sweep. The pegasus wings use the wing-roll branch of that check.
- **Lab captures:** `v4_era4_close.png`, `v4_era5_close.png`, `v4_era5_detail.png`, `v4_dreadnought.png` and `v4_era5_night.png`. At night the Age V army reads as halos, crystals and bows of light.

## Round 5: Age IV redesigned as near-future
- The game names its Age IV units "Aegis Vanguard", "Pulse Artillery" and "Aegis Cruiser", but rounds 2 and 4 had given it a 19th-century musket kit. The models now follow the names.
- `ERA_KIT[4]` is `MODERN_KIT`. The five musket-era archetypes were **retired** (removed from the code and the registry, not left unused), and five new ones take their slots. The registry is still 58 archetypes.

| Archetype | Replaces (era) | Scale | Tris | Look | Realm colour on |
|-----------|----------------|------:|-----:|------|-----------------|
| vanguard | soldier (IV) | 1.45 | 386 | Gunmetal power armour, knee pads that stride with the legs, backpack power cell, full helm with a **cyan visor**, **tall rectangular aegis shield** with a glowing panel and a view slit, pulse carbine with a cyan muzzle ring | Chest plate, pauldrons, shield frame |
| marksman | archer (IV) | 1.45 | 344 | Slate fatigues, helm with a **glowing scope lens** and an antenna tipped by a blinking red light, **long rail rifle** with three cyan coils held across the body | Tactical cloak (mantle, back panel, hem) |
| interceptor | cavalry (IV) | 1.4 | 316 | **Hover bike** on two glowing pads, gunmetal hull, engine nacelles with cyan exhausts, windscreen, headlight, **blinking red tail light**, crouched rider with a visor helm, antenna pennant that **flicks** | Front cowl, tail fins, rider's jacket, pennant |
| pulse_artillery | siege (IV) | 1.25 | 350 | **Tracked** gun: treads with hubs, hull, turret, radiator fins, hatch, long barrel with **three cyan emitter rings**, **amber beacon** (strobe). Static. | Track skirts, turret band, pennant |
| aegis_cruiser | warship (IV) | 1.0 | 224 | Grey stealth hull, lit bridge band, lattice mast with a white **radar dome** and a **red strobe**, missile deck, gun turret, **stern helipad with a white H** | **Superstructure roof**, stack band, bow racing stripes, ensign (flaps) |

- **New helper:** `slab()`, a rectangular plate (the aegis shield).
  - New palette: gunmetal, slate, cyan and visor black, plus `STROBE = 3.2` for the strobe band.
- **Light language:** Age IV technology lights up at night (cyan, lantern band) and blinks (strobe band); Age V magic glows day and night. So the two late eras look different even in the dark.
- **Fixes from looking at the screenshots:**
  - The first cruiser carried its realm colour only on a narrow hull stripe, unreadable from above. It now has a realm superstructure roof, a deeper stack band and wider bow stripes.
  - The vanguard was trimmed from 434 to 386 tris (helmet ear modules and belt pouches, invisible at game zoom).
- **Existing models unchanged:** a geometry hash of all 48 kept archetypes is identical before and after. The 5 retired ones are gone.
- **Tests:**
  - Both test files name the new ids.
  - The era-4 spawn test now expects `dynamic-vanguard`, `-marksman`, `-interceptor`, `-pulse_artillery` and `-aegis_cruiser`.
  - The aegis cruiser is a water model, and vanguard, marksman and interceptor are in the `animatedMinY` sweep.
  - Because `ArchetypeId` is a union type, the type checker flagged every test still naming a retired id.
- **Lab captures:** `v5_era4_close.png`, `v5_era4_detail.png`, `v5_cruiser.png` and `v5_era4_night.png`.

## Round 6: a dedicated Age I cavalry
- `TRIBAL_KIT.cavalry` is now `tribal_rider`. The chariot stays as Age II's cavalry, so the two eras no longer share a model.

| Archetype | Replaces (era) | Scale | Tris | Look | Realm colour on |
|-----------|----------------|------:|-----:|------|-----------------|
| tribal_rider | cavalry (I) | 1.3 | 492 | Dun pony (`addHorse`, trots, nods), no saddle, feather braided into the mane, bare-chested rider with a hide wrap and fur over one shoulder, headband and two feathers, one hand in the mane, raised flint spear with a tassel | Long hide blanket down the flanks, **chevrons painted on the horse's shoulders and haunches**, chest war paint, eye band, headband, feather, tassel |

- **Painted on the horse:** realm colour sits on the horse's own coat as well as on the blanket. Painted war horses are a real tribal practice, and it gives a flank read even where the rider covers the blanket.
- The first blanket was a short pad and was mostly hidden by the rider's legs. It now hangs to the belly.
- **Existing models unchanged:** a geometry hash of all 58 earlier archetypes is identical before and after. 59 archetypes in total; pool cap 48, tinted and animated.
- **Tests:**
  - The kit table's Age I cavalry is `tribal_rider`.
  - Raiding cavalry resolves to the tribal rider in Age I and to the chariot in Age II.
  - The rider is in the budget and tint check and the `animatedMinY` sweep.
  - The render test expects 59 archetypes.
- **Process note:**
  - A byte-for-byte screenshot comparison once said "no change" after an edit. The reason: the "before" image had been saved *after* the edit.
  - Capture before-artifacts before changing anything, as the geometry-hash baseline always does.
- **Lab captures:** `v6_era1_close.png`, `v6_rider_detail.png` and `v6_rider_solo.png`.

## Round 7: monster era variants
Each monster now has one body builder that takes a palette: `addDragon`, `addBehemoth` and `addKraken`, with the palettes `RED_DRAGON`, `STONE_BEHEMOTH` and `PURPLE_KRAKEN`. A variant is a palette plus a few era add-ons.
- The base dragon, behemoth and kraken are **byte-identical** to before. A geometry hash was compared before and after the refactor, which proves the palette version reproduces them exactly.
- All 59 earlier archetypes are unchanged too. 68 archetypes in total.
- The mapping is in `ERA_KIT`:
  - `PRIMAL_MONSTERS` is spread into both the Age I and Age II kits;
  - the modern and astral kits name their monsters directly.

| Archetype | Era | Tris | Look |
|-----------|-----|-----:|------|
| wyrm | I–II | 490 | Moss-green scales, pale belly, brown and grey wings, amber maw and eyes, **feathered ruff** behind the head, feather tufts on the wing tips (they flap) |
| earth_titan | I–II | 340 | Brown rock, bright moss caps, **green life-glow** core and eyes, **a gnarled tree growing from its back** (no crystal shards) |
| leviathan | I–II | 368 | Deep green, pale tentacle tips, **barnacle** warts, amber eyes, kelp ribbons on the dome |
| sky_drake | IV | 552 | Gunmetal and slate, pale-cyan wing undersides, armoured head plate, **cyan reactor core** in the chest, **twin tail thrusters**, cyan plasma maw and eyes (night glow), **red strobe** on the tail tip |
| iron_colossus | IV | 372 | Slate and gunmetal, **cyan reactor core** and eyes, **twin exhaust stacks** with glowing vents and rivet bands, red strobe on the brow |
| abyssal_kraken | IV | 394 | Near-black, **cyan bioluminescent** tips, spots and eyes (night glow), a **salvaged hull plate** fused to the mantle with a trailing cable, its **red beacon still blinking** |
| star_wyrm | V | 588 | Indigo scales, **violet crystal wings**, gold horns and claws, a **gold halo crown**, glowing star spots on the body and wings |
| crystal_titan | V | 352 | Marble body, gold shoulder caps and tusks, violet crystal shards and core, **floating gold halo** |
| void_kraken | V | 410 | Indigo starfield skin, glowing violet tentacle tips, star-white spots, gold eyes, **a ring of violet light** over the dome |

- **Sim fix, display-only:** `castDivinePower` in `src/sim/elements.ts` spawned god-power dragons, behemoths and krakens with a hardcoded `era: 4`. They now take `chosenCiv.era`.
  - A monster's `era` drives no gameplay. The only era-dependent unit code is tram and train speed and civ trade, all checked.
  - Siege bosses already used the attacked city's era. So a Dawn Tribes world now gets a wyrm, not an Age IV sky drake.
- **Tests (`militaryUnitArch.test.ts`, new `AD8 monster era variants` block):**
  - the 5-era monster mapping;
  - every variant is non-tintable, with `aTint = 0` on every vertex, and within the 700-tri budget;
  - a sim test: a dragon summoned in Age II has `era 2` and renders as `wyrm`; a behemoth summoned in Age V is a `crystal_titan`.
- **`r2_people_miracles_render.test.ts`:**
  - Its era-4 spawn test now expects `dynamic-sky_drake`, `-iron_colossus` and `-abyssal_kraken`.
  - It counts 68 archetypes and treats the three kraken variants as water models.
  - The six flying and walking variants join the `animatedMinY` sweep, the wyrms' wings through the wing-roll branch.
- **Lab:** `lab2.html` gained a `?mon=dragon,behemoth,kraken` parameter. Captures:
  - `v7_monsters_grid.png` (all four tiers);
  - `v7_monsters_close.png` (land and sea close-ups);
  - `v7_titans.png` (the behemoths' back features).

## Round 8: mage era variants
`ERA_KIT` now maps the mage role too:
- Age I `shaman`, Age II `oracle`, Age III the base `mage`, Age IV `technomancer`, Age V `astral_sage`.
- Each is built on `addTrooper`'s robe option. The base wizard is untouched: all 68 earlier archetypes are byte-identical (geometry hash). 72 archetypes in total.

| Archetype | Era | Tris | Look | Realm colour on |
|-----------|-----|-----:|------|-----------------|
| shaman | I | 356 | Hide robe, fur mantle, bone necklace, white face paint, deer-skull cap with **branching antlers**, gnarled staff with an animal skull and a **green spirit flame** | Robe, feather on the staff |
| oracle | II | 308 | White linen robe with a gold hem, dark hair, **gold laurel wreath**, scroll, bronze staff with a **glowing sun disc** | **Himation** across the chest and down the back |
| technomancer | IV | 396 | Long coat with a slate collar, wild white hair, **goggles with cyan lenses**, power gauntlet, **tesla rod** with three coil rings and a caged energy orb, **hovering drone** with a cyan eye and a red strobe | Coat, sleeves |
| astral_sage | V | 360 | Marble robe with gold trim, long white beard, **crown of five glowing stars**, gold staff with an **orrery** (violet crystal, gold ring, orbiting star) | Tall mantle and collar, **front stole** |

- **Glow:** the staff head is arcane (day and night) in every era.
  - The technomancer's goggles, buckle and gauntlet use the lantern band (night only), and its drone light uses the strobe band, like the rest of Age IV.
  - At night every mage reads as its staff light: a green flame, a gold sun, a violet crystal, a cyan coil or a crown of stars.
- **Fixes from looking at the screenshots:**
  - The astral sage showed almost no realm colour from the front (its mantle hangs behind). It now has a realm stole down the front of the robe.
  - The technomancer was trimmed from 420 to 396 tris (two hair tufts).
- **Tests:**
  - `militaryUnitArch.test.ts` checks the 5-era mage mapping and puts the four variants in the budget and tint check.
  - `r2_people_miracles_render.test.ts`: its era-4 mage now spawns `dynamic-technomancer`, it counts 72 archetypes, and the four variants are in the `animatedMinY` sweep.
- **Lab captures:** `v8_mages_close.png`, `v8_mages_detail.png` and `v8_mages_night.png`.

## Not done / follow-ups
- None on the AD8 list. Every military role and monster has a look per era. Sapper, ranger, paladin and raider are deliberately era-less: they are role identities rather than era gear.

## Verification
- `npx tsc --noEmit && npm run build && npm test`: 24 files, 574 tests pass, including `animatedMinY`, unit and warfare tests (round 1). Round 2: 28 files, 613 tests pass on top of the merged `main`. Round 3: 30 files, 635 tests pass; `npm run test:fast` (what CI runs) 152. Round 4, on `main` after the gameplay overhaul: 36 files, 682 tests; `test:fast` 199. Round 5: 36 files, 683 tests; `test:fast` 195. Round 6: the same 683 and 195. Round 7, on the latest `main`: 43 files, 803 tests; `test:fast` 215. Round 8: 43 files, 804 tests; `test:fast` 216. Since PR #14, CI also runs the full suite, so `animatedMinY` is now checked on every push.
- Visual check:
  - A throwaway lab page in `captures/military-units/` (git-ignored) renders every model with the real `getDynamicVehicleMaterial()`, in 4 realm colours, at game zoom (2.8) and close up.
  - It compares against `main` in a second worktree.
  - Captures: `compare_z28.png`, `after_infantry.png`, `after_cav_siege.png`, `after_monsters.png` and `after_night.png`.
  - Round 2 uses `lab2.html` (with `?land=` and `?ship=` parameters): `v2_overview.png`, `v2_infantry.png` and `v2_heavy.png`.
  - Round 3, also `lab2.html`:
    - `v3_era1_close.png` and `v3_era2_close.png` (four realms each);
    - `v3_era1_detail.png` and `v3_era2_detail.png`;
    - `v3_canoe.png` and `v3_trireme.png`.
  - Fixes from looking at round 3:
    - In side view the trireme's three oar banks overlapped into five lines, so they are now staggered 0.02 along the hull.
    - The hoplite crest read as a hat brim, so it is now taller and fans out at the top.
