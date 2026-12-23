# Pride venues, a naturist campground and 400 more building looks

Why: the player asked for gay bars, a gay pride parade, a naked campground and about 400 more buildings, built by five
agents and checked by art directors and cultural reviewers. Plan: `docs/superpowers/plans/2026-12-23-pride-and-400-buildings.md`.

## What the player sees

- **Gay Bar** (`gay_bar`, Nightlife group, 1x1, from Age II): eight looks, from a corner pub to a drag cabaret, a women's
  bar, a bookshop café and a rooftop terrace. It earns like the other night venues (between the jazz club and the karaoke
  tower), gives jobs, lifts tourism, land value and the "fun" of homes in reach, counts toward neon districts, and grows
  by itself on low and medium commercial zones and in nightlife quarters.
- **Naturist Campground** (`naturist_camp`, Resorts group, 1x1 to 4x4, from Age I): hedges, a gate with a sun sign, tents,
  cabins, a sauna, a sun lawn, and a pool from 2x2 up. Works like the campground (lodging, nature tourism, health). Only
  the player places it.
- **Pride parade**: "Host" in City Hall's events panel, 180 gold. Rainbow bunting along the route, floats with a rainbow
  arch, people in everyday clothes walking three abreast with small flags. Pays +18% tourism, +6 mood and +5 approval,
  then an afterglow. It sets off beside a gay bar when the city has one near a street; any town can host it. A city with
  a gay bar also gets one free each Summer in place of that year's first automatic parade.
- **400 looks** for 42 existing building types, chosen by position like every other look.

## How the 400 are counted

| File in `src/render3d/buildings/catalog/` | Looks | Types |
|---|---|---|
| `homes2.ts`, `homes3.ts` | 43 + 42 | house, townhouse; villa, apartment |
| `comVenues2.ts`, `comOffices2.ts` | 43 + 42 | bars, food shops, markets; stores, banks, offices, data centers |
| `indWorks2.ts`, `indDepots2.ts` | 40 + 40 | factories, breweries, labs; depots, granaries, workshops |
| `civicLearning2.ts`, `civicTown2.ts` | 43 + 42 | libraries and schools; courts, post, fire, police, hospitals, stations |
| `nightVenues2.ts` | 65 | seven night venues, lofts, galleries, craft markets |

Seven of the eight gay bar looks (`prideVenues.ts`) and the campground come on top. `catalog700.test.ts` checks the sum
and that no two looks in a file are the same shape. Files 2 and 3 of a pair import small drawing helpers from the first
(`homes3` from `homes2`, `comOffices2` from `comVenues2`, `indDepots2` from `indWorks2`, `nightVenues2` from `prideVenues`).

## Rules worth knowing before changing this

- **A Pride parade is `kind: 'parade'` with `theme: 'pride'`.** Traffic, policing, crowds and the crisis switches treat it
  as any parade. Price, cooldown, payoff, refund and name go by `spectacleIdOf(ev)`; icon and label by `eventInfoOf(ev)`.
  Use those two rather than `ev.kind` in anything new that shows or prices an event.
- **The rainbow is six stripes in order**: red on top (or outside, on an arch), orange, yellow, green, blue, violet. It is
  an accent on a building, never the whole building.
- **No people are drawn inside the naturist campground**, on purpose: it is private and adults only. It is left out of
  `pedestrians.ts` and must stay out.
- **Library, school, high school, academy, university, lofts and seven night venues** now have pools in
  `civicStyleCatalog.ts` (`BASE_SLOTS` is the number of slots the original look keeps). A test that builds one of these
  and expects a detail of the original has to look for a lot that has it.
- The building looks are fixed by position, so a bigger pool moves the picks: existing cities change some faces on load.

## Save format

`gay_bar` and `naturist_camp` are appended to the end of `PACKED_STRUCTURES`; never move them. Older saves load
unchanged. A save holding either building needs this version or later. Parades are not saved; a hosted one cut short by a
reload is refunded at its own price. The yearly parade's "done this year" mark is not saved, so a reload in Summer can
bring a second free one.

## Review

Every look was checked on day and night contact sheets by AI art directors, and the Pride, naturist and culture-derived
designs by AI cultural reviewers with web sources. They are AI reviewers, not members of the communities shown.
<!-- REVIEW-NOTES -->

Tests: `pride.test.ts`, `catalog700.test.ts`, `nightlife.test.ts`, `spectacles.test.ts`.
Sheets: `tools/catalog400/sheets.sh day|night [group...]`.
