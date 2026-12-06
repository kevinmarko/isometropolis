# Happiness and wants: what citizens ask for

There was no happiness in the sim. Now each city has a **mood** (0..100, with a face) built from nine needs, and City
Hall lists the top three unmet wants with what to build and where.

Code: `src/sim/happiness.ts` (`computeHappiness`, `stepHappinessTick`), `src/ui/happinessView.ts`, the City Hall
section in `src/ui/modals.ts`, tests in `src/__tests__/happiness.test.ts`. Nothing is saved: the report is derived each
tick and cached per tick (and re-derived when the live events change).

## The nine needs

| Need | Weight | Comes from |
| --- | --- | --- |
| Safety | 1.2 | average crime and service coverage of the city report |
| Health | 1.2 | citizen health and the share of homes near a hospital |
| Jobs | 1.3 | workers against jobs: unemployment hurts a lot, unfilled jobs only a little |
| Homes & rent | 1.2 | population against housing, plus high average land value |
| Commute & traffic | 1.0 | average road load, jammed roads, transit coverage |
| Clean air & quiet | 1.0 | smog and trash |
| Green space | 0.8 | share of homes near a park |
| Culture | 0.7 | museums, art museum, natural history museum, opera house, library, cathedral, university |
| Entertainment & sport | 0.8 | stadium, arena, amphitheater, nightlife, live events |

The mood is the weighted mean. Faces: 85+ delighted, 70+ happy, 55+ getting by, 40+ uneasy, 25+ unhappy, below that furious.
The top wants are the three needs below 70 with the biggest weighted gap; a need at 70 or more is "going well".

## Venues: capacity and distance

A venue serves `capacity x (1 + 0.25 x (level - 1))` people (stadium 4000, arena 3000, opera house 1800, natural history
museum 1700, museum / art museum 1500, library 1100, amphitheater 900, neon casino 900, casino 700, night market 600, cabaret 500, nightclub 450, karaoke 450, izakaya 400, jazz club 350, rooftop bar 300, card room 300, pool hall 250; cathedral 1000, university 1200), but only
the households inside its reach count: full strength within half its radius, half strength out to the radius (12-22
tiles by venue). Households come from the housing summed-area grid, scaled by occupancy. Coverage is the served people
over the population; 60% coverage is a full score. A very small town (under about 140 people) gets a baseline so it is
not nagged for a museum. Venues are looked up by structure name (`venueTypes.ts` plus a table in `happiness.ts`), so
new venues count as soon as they exist.

## Live events

`ctx.events` (src/sim/events.ts) feeds temporary effects for households within `EVENT_REACH` (12) tiles of the venue,
scaled by the share of the city's homes that are that close:

- an `arriving` or `live` event adds up to +40 to Entertainment (scaled by how full the venue is, and 40% of that if the
  event is in serious trouble);
- its issues cost up to -40 each: traffic / transit hit Commute, noise / litter hit Clean air & quiet, crime / medical /
  fire risk hit Safety, while the phase lasts (`egress` keeps the penalties);
- `announced` and `done` events do nothing, and events of another civ are ignored.

## Effects on the sim (small on purpose)

- Residential demand in `computeDetailedRciDemand`: `clamp((mood - 50) x 0.16, -8, 8)` points (`MOOD_DEMAND_SWING`).
- Residential lot desirability: `clamp((mood - 50) x 0.1, -5, 5)` points, as a "City mood" factor.
- Tier III is pushed away when the city is unhappy (density demand, `-10 x gloom`).

The mood used by the zoning code is the one from the previous world tick (the hook runs after the civ pass), kept in
`desirability.ts` next to the demand memo.

## UI

City Hall: **What citizens want** section (face, mood, one-line summary, event notes, three want cards each with
"What to do" and a **Show on map** button that reuses `data-supply-jump`, and a "Going well" list). The top-bar appeal
label also shows the face and mood score.
