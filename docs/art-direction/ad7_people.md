# AD7 — People (civilians)

Owner: people art director. Scope: civilian figures (`pedestrian`, `commuter`, `worker`, `scholar`, `priest`, `avatar`) in `src/render3d/dynamic/models.ts`, and ambient crowds in `src/render3d/dynamic/pedestrians.ts`. Soldiers and other military units belong to the military art director.

## Style target

**Charming low-poly miniatures**, like painted figures on a model railway or in a tilt-shift photo of a real street.

- **Readable silhouette first.** At the closest zoom (camera clamps near 1.4; the "people" bookmark asks for 2.75) a person is about **8–10 px tall**. At that size four shapes carry the read:
  - a head (with hair or a hat);
  - a top;
  - legs;
  - a prop that breaks the outline (umbrella, stroller, dog, backpack).

  Faces, fingers and buttons are invisible, so they cost triangles for nothing.
- **Value contrast top vs bottom.** Mid-to-light, warm, saturated tops over darker trousers. A dark-navy figure on dark asphalt disappears; a mustard coat over charcoal trousers pops.
- **Warm, varied clothing palette.** Terracotta, mustard, sage, teal, coral, cream, rose and sky. Commuters stay smarter (navy, charcoal, camel and cream trench coats, burgundy) but not all dark.
- **Skin-tone variety.** Eight tones from very light to deep brown, spread evenly through the crowd.
- **Hair variety.** Eight colours (black, browns, blondes, auburn, grey) and two styles (short; long or bun), plus caps and hats.
- **Proportions.** A slightly large head (about 1:4.5) for miniature charm. Shoulders wider than hips (an inverted taper), arms that hang from the shoulders, and visible shoes.
- **Life, not traffic.** Crowds should *do* things: walk in pairs and threes, sit on park benches, sit on the quay edge with legs dangling over the water, chat outside shops, walk dogs, push strollers, and put umbrellas up when it rains. Children are about 0.7× scale.

## What is wrong today (before, commit 195a678)

Capture: `captures/ad7_people/before_people.png` (not committed).

1. **Uniform crowd.** Every `pedestrian` is the same mesh with one tint on the coat. Skin (`#f2caa0`), hair and trousers are identical on everyone.
2. **Pear-shaped torso.** The torso tapers *in* toward the shoulders (0.032 at the bottom, 0.029 at the top), so figures read as bowling pins.
3. **Hair reads as a hat.** It is one flat box on top of a cube head; there's no long hair, no back-of-head mass, so no front/back cue.
4. **Dark palette.** 45% of sidewalk walkers are commuters in navy or charcoal, which sink into the asphalt and shadows.
5. **Nobody stops.** Everyone ping-pongs along a line at a fixed cadence. There are no groups, no sitters, no idle people, no dogs, strollers or umbrellas, and no children.
6. **Gait.** Swing frequency is fixed (8.2 rad/s) whatever the walking speed, so fast walkers moonwalk and slow ones march.
7. **Shadows are static.** Dynamic meshes cast shadows through three's default depth material, so limbs don't animate in the shadow.

## Plan (constraints: no new archetypes, no new draw calls)

The R2 test pins `ARCHETYPE_IDS.length === 35`, and new pools add draw calls. So variety lives **inside** each civilian mesh:

- **One mesh, eight looks.** Each civilian mesh holds up to 8 *looks*, for example casual, shoulder bag, cap, umbrella, backpack, dog walker, stroller and seated. Every optional part carries a *hide mask* in its `aTint` vertex code. The vertex shader collapses the hidden parts to a point (zero-area triangles are never rasterised). It does the same in a new custom shadow depth material, so hidden props cast no phantom shadows.
- **Per-person data packed into the instance tint.** The low 3 bits of each tint channel carry skin index (R), hair index (G) and look (B). The high 5 bits remain the coat colour (an error of 7/255 or less, which is invisible). The shader converts `instanceColor` back to sRGB bytes exactly, then picks skin, hair, trouser, accessory and dog colours from palettes. `pedestrians.ts` packs the tint with `packPersonTint()`.
- **Legacy figure untouched.** `addHumanoidBase()` without `looks` builds the old figure, vertex for vertex, so soldier, archer and mage builders (and the military AD's `militaryModels.ts`) don't shift.
- **Crowds.**
  - Companions walk beside the leader.
  - Bench sitters sit on the real park bench positions.
  - Quay sitters sit on the water edge.
  - Shopfront chatters stand at commercial frontages.
  - Dog walkers and stroller pushers use the park loop path.
  - Children play at the playground.
  - Umbrellas follow the sim's rain cells.
  - Cadence follows speed.
  - Far zoom thins the crowd to keep the triangle budget.
