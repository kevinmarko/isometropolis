# AD8: Military Units

Scope: the instanced unit models in `src/render3d/dynamic/militaryModels.ts`. These are soldier, archer, mage, cavalry, siege, warship, dragon, behemoth and kraken. Civilians and `addHumanoidBase` belong to the people art director.

## Style target: chunky, heroic tabletop miniatures
- Think painted 28 mm wargame miniatures seen from the iso camera. Heads, hands, weapons and shields are a little oversized. Shoulders are broad and stances are planted. Every part is a clean faceted block, never fiddly.
- Military units are **about 1.45x** raw scale (cavalry 1.4x), against 1.18x for civilians. A soldier should stand slightly taller than a commuter and read as "someone important" in a crowd.
- **Silhouette first.** At gameplay zoom (about 1.0–1.6), each type has to be recognisable from its outline alone, before colour:

  | Unit | Silhouette hook |
  |------|-----------------|
  | Soldier | Round shield on the left, upright spear with a pennant on the right, crested helm |
  | Archer | Hooded cloak, tall bow arc held out to the side, arrow fletchings over the shoulder |
  | Mage | Long flared robe, tall crooked pointed hat, staff topped by a glowing crystal |
  | Cavalry | Horse plus rider: long horse body, raised head, lance angled forward |
  | Siege | Wheeled trebuchet: A-frame, long raised throwing arm and hanging counterweight |
  | Warship | Square sails on two masts, a row of oars, shields along the gunwale, a long pennant |
  | Dragon | Bat wings with finger bones, S-curved neck, horned head, spade tail |
  | Behemoth | Hunched stone golem with boulder shoulders, knuckle-dragging arms, magma chest |
  | Kraken | Dome mantle with huge eyes and tentacles that rise and curl out of the water |

## Realm colour
- The instance colour (`emitVehicle` `tintHex`) is the owner's realm colour; `getUnitTint` in `pedestrians.ts` picks it. It multiplies only vertices with `aTint > 0`.
- Put realm colour on the **largest surfaces the iso camera sees from above**:
  - tabards, shield faces and helmet crests;
  - cloaks and hoods, robes and hats;
  - the horse caparison;
  - sails and banners.
- A darker realm shade comes from tinting a grey base (`shade(WHITE, 0.6)`, `t: 1`). Use it for trim, so one tint gives two tones.
- Steel, leather, wood, skin and gold stay untinted. That keeps materials readable and stops a unit turning into one flat colour blob.
- Every land unit carries **one small realm flag or pennant**: on the spear, the lance, the trebuchet or the mast.
- Monsters (dragon, behemoth, kraken) are never tinted, in any era. They are neutral threats with their own palettes per era (see Era). A test asserts every monster variant has `aTint = 0`.

## Palette (untinted parts)
- Steel: `#c9d2dc` light, `#8a96a3` mid, `#4b5563` dark.
- Leather: `#7a4b2a`. Dark leather: `#4a2f1f`. Wood: `#8b5a2b`. Dark wood: `#5a3a22`.
- Gold trim: `#e0a82e`. Cream cloth: `#efe6d2`. Skin: `#efc39c`.
- Arcane glow: violet `#9b4dff` for the mage crystal, amber `#ffd23f` for dragon eyes, magma `#ff7a1a` for the behemoth, teal `#3ff0d0` for kraken eyes.

## Glow
- `aEmis` bands in `materials.ts`:
  - 0.01–1.05: amber window glow, night only. **Not** for magic.
  - 1.05–2.85: self-coloured glow, night only (lanterns). Age IV's cyan visors and light strips use this band.
  - Above 2.85 (up to 4.5): blinking strobes, self-coloured, day and night. Emergency vehicles use it, and so do Age IV's beacons (`STROBE = 3.2`).
- This pass adds an **arcane band** (`aEmis > 4.5`). It is a self-coloured, slowly breathing glow that also shows **in daylight** and gets stronger at night. Use it only for magic: the mage crystal, monster eyes, the magma core, the paladin's cross and the Age V astral kit (halos, crystals, light weapons).
- Use the 1.05–2.85 band for things that should light up only at night, such as the warship stern lantern.

## Era
Five roles change kit with the unit's era (`UnitAgent.era`). The table is `ERA_KIT` in `pedestrians.ts`, read by `resolveUnitArch()`.

| Role | I Dawn Tribes | II Classical Antiquity | III Medieval Kingdom | IV Modern Metropolis | V Astral Pantheon |
|------|---------------|------------------------|----------------------|----------------------|-------------------|
| soldier | tribesman | hoplite | soldier (knight) | vanguard | celestial |
| archer | hunter | bowman | archer (longbow) | marksman | starbow |
| cavalry | tribal_rider | chariot | cavalry (lancer) | interceptor | pegasus |
| siege | ram | ballista | siege (trebuchet) | pulse_artillery | solar_cannon |
| warship | canoe | trireme | warship (galley) | aegis_cruiser | dreadnought |
| mage | shaman | oracle | mage (wizard) | technomancer | astral_sage |

- **Age I, materials before metal:** skin and war paint, hide, fur, flint, bone and feathers. Silhouette hooks:
  - tribesman: tall oval shield and feathers;
  - hunter: wolf-pelt hood with ears;
  - tribal rider: one bareback rider on a dun pony. The **horse itself is painted** with realm zig-zags on shoulder and haunch, under a long realm hide blanket. One horse and one rider read differently from Age II's two-horse chariot.
  - ram: steep gabled shed roof;
  - canoe: outrigger and crab-claw sail.
- **Age II, bronze and linen:**
  - hoplite: Corinthian helm, tall front-to-back crest, big round aspis with a Λ;
  - bowman: Phrygian cap that curls forward;
  - chariot: two horses and a car;
  - ballista: torsion springs and arms;
  - trireme: three banks of oars, painted bow eyes, aphlaston stern.
- **Where realm colour goes in early eras:**
  - war paint and headbands; dyed tunics and hide cloaks; shield faces; crests and caps;
  - saddle-cloths and plumes; the ram's hide roof; the ballista platform;
  - sails and paddler tunics.
- **Age IV, Modern Metropolis (near-future):** the game's names are the brief: "Aegis Vanguard", "Pulse Artillery", "Aegis Cruiser". The materials are gunmetal and slate, after the era's steel towers (`#94a3b8` walls, `#0284c7` roofs).
  - Silhouette hooks:
    - vanguard: a tall rectangular **aegis shield** with a glowing panel;
    - marksman: a very long rail rifle and an antenna;
    - interceptor: a **hover bike**;
    - pulse artillery: a tracked tank shape with a long emitter-ringed barrel;
    - aegis cruiser: a grey stealth hull with a helipad "H" and a radar dome.
  - **Light language:**
    - Age IV technology glows in cyan only at night (the lantern band), plus small **blinking beacons** (the strobe band). That echoes the era's "illuminated steel towers".
    - Age V magic glows day and night (the arcane band).
    - The two eras read differently in the dark: a city of lights versus a field of halos.
  - **Realm colour:**
    - chest plates and pauldrons, the aegis shield frame, tactical cloaks;
    - the bike's cowl and tail fins, the artillery's track skirts and turret band;
    - on the cruiser, the **superstructure roof**, the stack band and the bow racing stripe.
  - A modern warship has no sails, so its roof carries the realm colour. A first pass with only a hull stripe was unreadable from above.
  - Replaced the round-2 musket kit (musketeer, rifleman, cannon, steamship) and the round-4 hussar, which did not match the game's Age IV names.
- **Age V, Astral Pantheon:** marble, gold and violet crystal, taken from the era's own city palette (violet `#8b5cf6` roofs, marble walls, golden aqueducts).
  - The game's names are the brief: "Celestial Paladin", "Solar Cannon", "Star Dreadnought".
  - Silhouette hooks:
    - celestial: a **glowing halo** floating above the helm;
    - starbow: a bow made of light;
    - pegasus: spread feathered wings;
    - solar cannon: a sky-facing gold dish;
    - dreadnought: two realm solar fins and a crystal spire.
  - Glow: halos, visors, crystals, the bow of light, hover pads and the keel line use the arcane band, so the army reads by day and turns into a field of lights at night. The dreadnought's citadel windows use the night-only lantern band.
  - Realm colour sits on tabards, cloaks, the helm fin, shield fields, caparisons, the sled's side panels, solar fins and pennants. Marble and gold stay untinted.
- **Monsters** change skin with the era too: one body per monster, a palette and a few add-ons per era.
  - Ages I–II, **primal**:
    - wyrm: moss green, with a feathered ruff and feathered wing tips;
    - earth titan: brown rock with a green life-glow and a **tree on its back**;
    - leviathan: deep green and barnacled, with kelp.
  - Age III: the base dragon, behemoth and kraken.
  - Age IV, **machine age**, in Age IV's light language (cyan night glow, red strobe beacons):
    - sky drake: gunmetal armour, reactor core, tail thrusters;
    - iron colossus: slate and gunmetal, with **twin smokestacks**;
    - abyssal kraken: near-black, with cyan bioluminescence and a salvaged hull plate.
  - Age V, **astral**, in Age V's light language (violet and gold glow, day and night):
    - star wyrm: indigo, with violet crystal wings, a gold halo crown and star spots;
    - crystal titan: marble and violet crystal, with a gold halo;
    - void kraken: an indigo starfield skin with a ring of light.
  - The game's own names guide this: the Age IV+ siege boss is the "Dread Sky-Drake", the behemoth boss is the "Colossus Titan".
- A monster's era is the attacked city's era for siege bosses. For god-power summons it is the summoning civ's era. The summons used to be hardcoded to Age IV; that was fixed in round 7. It is display-only.
- **Mage** keeps one grammar in every era: a long robe, a free swinging arm, and a staff whose glowing head is the unit's signature, by day and at night.
  - shaman (I): antlers, a green spirit flame;
  - oracle (II): a laurel wreath, a realm himation, a gold sun disc;
  - wizard (III): the pointed hat, the violet crystal;
  - technomancer (IV): goggles, a coil rod and energy orb, a drone;
  - astral sage (V): a crown of stars, a realm stole, an orrery staff.
  - The staff head always uses the **arcane band**, including in Age IV: the technomancer's power is still magic, while its goggles and drone follow Age IV's night-only lights.
- Sapper, ranger, paladin and raider are the same in every era.

## Role variants
- **Sapper:** pick, powder keg and lamp helmet (engineer).
- **Ranger:** tattered cape, recurve bow and a hawk on the shoulder (scout).
- **Paladin:** white horse, winged helm, glowing cross and holy standard (holy knight).
- **Raider:** horns, fur, axe and a painted shield (barbarian warband). Raiders are always warband red, so they never get confused with a red realm's line troops, whose silhouettes are disciplined.

## Animation
- `aSwing` (−1..1, per instance) drives the limbs. Units only swing while moving, except winged units.
  - Infantry: full leg stride, but **shield and weapon arms are held almost still** (small amplitude). That gives a disciplined march and reads differently from civilians' loose arm swing.
  - Cavalry: diagonal-pair trot on all four legs, plus a small head nod and a tail flick.
  - Siege: the counterweight swings like a pendulum while the engine rolls.
  - Warship: sails billow, the oars sweep and the pennant flaps.
  - Dragon: wings flap all the time. Behemoth: stomps with counter-swinging arms. Kraken: tentacles wave.
- The marching bob (vertical bounce) already comes from `pedestrians.ts`.

## Budget
- Humanoid infantry: at most about 400 triangles. Cavalry: at most about 550. The two-horse chariot: at most about 680.
  - To fit, the chariot horses drop their ears (`addHorse(..., ears = false)`); the realm plume stands in their place.
- Siege and warship: at most about 650 each. Monsters: at most about 700 each (pool caps are 12).
- Everything stays in the single instanced draw per archetype, with no new materials or textures.
