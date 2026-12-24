# The city mix: which look a building gets, and which homes a city builds

Added 2026-12-24, after the request that every building actually show up and that different buildings stand next to each
other and grow.

## What was wrong

Each set of designs had its own share of lots and was asked in turn: real-world looks first (up to 35%), then the
district's hand-made designs (about 30%), then each catalog, then the city styles. A set with two designs got the same
kind of share as a set with two hundred. In a grown city one hand-made apartment block stood on about 5 to 7 lots in 100
while each of the catalog apartments stood on far less than 1, and many never appeared. Half of the city-style designs
(the newer nine themes) only showed in a painted district.

On top of that, once a city reached its late stage the builder put up nothing but apartments, so about 60% of a grown city
was one kind of building.

## The rule now (`src/render3d/buildings/cityMix.ts`)

`pickVariant` asks, in this order:

1. **Painted district theme.** Unchanged: the theme's own designs.
2. **The district's identity.** Old town restyles its buildings, the financial district keeps its glass and stone office
   towers, the waterfront keeps dock sheds and loft conversions.
3. **The catalog draw.** Every catalog design that fits the lot (real-world, shops and works, homes, civic and night
   venues, all seventeen city styles) goes in one pool, and one lattice draw picks. Every design holds one share. The
   plain base design and the hand-made ones hold a few shares between them (`PLAIN_SLOTS`).
4. **Hand-made variants**, on the lots the draw left, then the base design. They choose on their own dice there
   (`scatteredLattice`): choosing by position again could never reach some of them from the positions the draw leaves.

Lots of one size standing side by side almost never share a catalog design (about one pair in a thousand on tall lots).

- **Height.** A city-style design comes as a mid-rise or a tower. A lot that draws the wrong one for its height redraws
  from everything that suits it, so no design takes more than its share. A building that reaches level 3 keeps its look
  unless it was a mid-rise city style (or had drawn a tower), in which case it changes.
- **Tower spacing.** Round and stepped city-style towers stand on sparse single lots only, on one lattice for the whole
  map, so two never touch.
- **Reroll / Pick** walk every design the lot can take, the base design included, so each click changes the look. Pick
  lists up to 96 of them; homes and office towers have more than that.
- **The inspector and animated details** ask `describeCatalogLook`, which runs the same draw.
- **Painted Art Deco** top-level towers now rotate through the theme's towers as well as the plain one.
- **City styles and lot type.** An unpainted lot takes only the city-style designs made for its building type. Before, a
  house could wear a few apartment designs; those still appear on apartments.

Adding a design to any catalog needs no share or order change: it joins the pool.

## Late-stage homes (`LATE_HOME_CYCLE`, `src/sim/civAi.ts`)

Late-stage cities build homes in a fixed turn of ten: seven apartments, one townhouse, one villa, one cottage. This goes
for computer-run cities and for the player's auto-build. It does not touch anything already built.

City size is limited by buildable land, so smaller homes mean smaller cities. Measured with four seeds at 750 ticks, the
population of all civs ended 30%, 31% and 25% smaller in three and 7% bigger in one: about 20% smaller on average. The
player chose this trade for the variety (2026-12-24).

## In a grown city

One test city (seed 2026) after 1,200 ticks, before and after this change:

| | before | after |
|---|---|---|
| buildings | 2,702 | 2,732 |
| different looks on screen | 430 | 822 |
| most repeated apartment block | 120 lots | under 30 lots |
| apartments | 1,733 | 1,208 |
| neighbouring lots of the same type | 50% | 26% |
| neighbouring lots that look identical | 2.5% | 1.2% |
| population of the player's civ | 5,717 | 4,031 |

## Effects on existing cities

Looks are fixed by position, so a saved city shows a new mix of faces when it loads. A lot that had been rerolled keeps a
saved roll, but that roll now names a different design. No save format change.

## Graphics cost

Catalog designs carry much more window glass than the base buildings. On the showcase city glass went from 16.9k to
42.8k triangles near (7.8k to 15.1k far) while the whole scene stayed at about 3.8M, so the glass budget in
`perfBudget.test.ts` was raised. Glass is see-through, and frame time was not measured on a real graphics card.

## Tests

`setBaseDesignsOnly(true)` (`buildings/designSeed.ts`) draws every lot with its base design, for suites that measure one
base building's geometry.
