# The city mix: which look a building gets, and which homes a city builds

Added 2026-12-24, after the request that every building actually show up and that different buildings stand next to each
other and grow.

## What was wrong

Each set of designs had its own share of lots and was asked in turn: real-world looks first (up to 35%), then the
district's hand-made designs (about 30%), then each catalog, then the city styles. A set with two designs got the same
kind of share as a set with two hundred. In a grown city one hand-made apartment block stood on about 5 to 7 lots in 100
while each of the catalog apartments stood on far less than 1, and many never appeared. Half of the city-style designs
(the newer nine themes) only showed in a painted district.

On top of that, once a city reached its late stage the builder put up nothing but apartments, so 60% of a grown city was
one kind of building.

## The rule now (`src/render3d/buildings/cityMix.ts`)

`pickVariant` asks, in this order:

1. **Painted district theme.** Unchanged: the theme's own designs.
2. **The district's identity.** Old town restyles its buildings, the financial district keeps its glass and stone office
   towers, the waterfront keeps dock sheds and loft conversions.
3. **The catalog draw.** Every catalog design that fits the lot (real-world, shops and works, homes, civic and night
   venues, all seventeen city styles) goes in one pool, and one lattice draw picks. Every design holds one share. The
   plain base design and the hand-made ones hold a few shares between them (`PLAIN_SLOTS`).
4. **Hand-made variants**, on the lots the draw left, then the base design.

Because it is one lattice over one pool, lots of one size standing side by side never repeat a catalog design.

- **Growing.** A city-style design is matched to the building's height: below level 3 a lot draws the mid-rise designs,
  and at level 3 (or on a large lot) the same lot becomes one of the tall ones. Other catalog designs keep their look
  through level-ups.
- **Tower spacing.** Round and stepped city-style towers still stand on their sparse lots only.
- **The inspector and animated details** ask `describeCatalogLook`, which runs the same draw.
- **Painted Art Deco** top-level towers now rotate through the theme's towers as well as the plain one.

Adding a design to any catalog needs no share or order change: it joins the pool.

## Late-stage homes (`LATE_HOME_CYCLE`, `src/sim/civAi.ts`)

Late-stage cities build homes in a fixed turn of ten: seven apartments, one townhouse, one villa, one cottage. This goes
for computer-run cities and for the player's auto-build. It does not touch anything already built.

Smaller homes hold fewer people, so late growth is somewhat slower. Measured with four seeds at 750 ticks (all civs'
population added up): see the table in the pull request that added this file.

## Effects on existing cities

Looks are fixed by position, so a saved city shows a new mix of faces when it loads. No save format change.
