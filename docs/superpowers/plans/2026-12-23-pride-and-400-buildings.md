# Pride venues, a naturist campground and 400 more buildings (2026-12-23)

**Asked for:** gay bars, a gay pride parade, a naked campground, about 400 more buildings built by five agents, and art
direction and cultural-sensitivity review.

## How the 400 are counted

A "building" here is a new, separately modelled **look** with its own name in the Living Inspector and the Architecture
Catalog. The nine catalog files below hold exactly 400 of them (`catalog700.test.ts` checks the sum and that no two in a
file are the same shape). They are looks for building types the game already has, so they add no costs, jobs or save data.
On top of the 400 come two new placeable types (the Gay Bar, with eight looks, and the Naturist Campground) and the
Pride parade.

| Agent | Files (`src/render3d/buildings/catalog/`) | Designs |
|---|---|---|
| 1 homes | `homes2.ts` 43 (house 22, townhouse 21), `homes3.ts` 42 (villa 21, apartment 21) | 85 |
| 2 commerce | `comVenues2.ts` 43, `comOffices2.ts` 42 | 85 |
| 3 industry | `indWorks2.ts` 40, `indDepots2.ts` 40 | 80 |
| 4 civic | `civicLearning2.ts` 43, `civicTown2.ts` 42 | 85 |
| 5 nightlife and Pride | `nightVenues2.ts` 65, plus `prideVenues.ts` (gay bar x8, campground) | 65 + 9 |

## Phases

1. **Shared contract (lead).** The two types wired through every list their siblings (`jazz_club`, `campsite`) are in; the
   parade theme; empty catalog files registered in the pools; per-file counts in the test. Agents then never share a file.
2. **Build.** Five agents at once, each owning its files, checked with `tools/catalog700/check.sh`.
3. **Review.** Separate AI reviewers who did not build: art directors on day and night contact sheets, and cultural
   reviewers for the Pride and naturist work and for designs that borrow from a real culture. They are AI reviewers,
   not community members; their notes are a first check and no substitute for asking real people.
4. **Fix, test, look.** Fix the findings, run the full suite once on the final tree, look at it in the game.
5. **Draft PR.** Merge only when Kevin says so.

## Rules for the new places

- **Gay bars** are ordinary, well-kept neighbourhood venues of several kinds (corner pub, dance bar, women's bar, piano
  bar, drag cabaret, bookshop café, leafy patio, rooftop). Never a joke. The rainbow is an accent, not the whole building.
- **Pride parade** is celebratory: rainbow bunting, floats, dancers in everyday clothes. Six-stripe flag in the right
  order (red on top, then orange, yellow, green, blue, violet), with the Progress chevron where there is room.
- **Naturist campground** is a quiet holiday site: tents, cabins, sauna, sun lawn, tall hedges, towels on
  a line and a "clothing optional" gate. Adults only, non-sexual, and no people are drawn inside the fence at all.

## Effects on the economy

- Gay Bar: nightlife gold (2.6, between the jazz club and the karaoke tower), 6 jobs plus its level, tourism appeal, land
  value, "fun" for homes in reach, evening traffic, and it counts toward neon districts. It grows by itself on low and
  medium commercial land and in nightlife quarters.
- Naturist Campground: works like the campground (lodging, nature tourism, cleaner air, health), hand-placed only.
- Pride parade: 180 gold to host; +18% tourism, +6 mood, +5 mayor approval, then an afterglow. A city with a gay bar holds
  one by itself each Summer, free, at the reduced effect every automatic parade has.
- Running costs come from the economy thread's rule (a share of each type's build price); no field is needed here.

## Beyond the brief, for the reviewer

- Save format: two entries appended to the end of `PACKED_STRUCTURES`. Older saves load unchanged; a save holding the new
  buildings does not open in an older build. A parade is not saved, as before.
- Existing cities: more looks in a pool move the picks, so some buildings change appearance on load. Stats do not change.
- High schools, academies, universities, seven nightlife venues, lofts and craft markets had one look and now vary.
