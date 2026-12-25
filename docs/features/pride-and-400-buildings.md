# Pride venues, a naturist campground and 400 more building looks

Why: the player asked for gay bars, a gay pride parade, a naturist campground and about 400 more buildings, built by five
agents and checked by art directors and cultural reviewers. Plan: `docs/superpowers/plans/2026-12-23-pride-and-400-buildings.md`.

## What the player sees

- **Gay Bar** (`gay_bar`, Nightlife group, 1x1, from Age II): eight looks, from a corner pub to a drag cabaret, a lesbian
  bar, a bookshop café and a rooftop terrace. It earns like the other night venues (between the jazz club and the karaoke
  tower), gives jobs, lifts tourism, land value and the "fun" of homes in reach, counts toward neon districts, and grows
  by itself on low and medium commercial zones and in nightlife quarters.
- **Naturist Campground** (`naturist_camp`, Resorts group, 1x1 to 4x4, from Age I): hedges, a gate with a sun sign, tents,
  cabins, a sauna, a sun lawn, and a pool from 2x2 up. Works like the campground (lodging, nature tourism, health). Only
  the player places it.
- **Pride parade**: "Host" in City Hall's events panel, 180 gold. Rainbow bunting along the route, a long rainbow
  flag carried flat by six people, floats with dancers (a rainbow arch with a Progress flag, or the trans flag's colours),
  and people in everyday clothes walking three abreast, about one in three with a small rainbow or trans flag. Pays +18% tourism, +6 mood and +5 approval,
  then an afterglow. It sets off beside a gay bar when the city has one near a street; any town can host it. A city with
  a gay bar also opens each Summer with a free one, in place of that season's first automatic parade.
- **400 looks** for 42 existing building types, chosen by position like every other look.

## How the 400 are counted

| File in `src/render3d/buildings/catalog/` | Looks | Types |
|---|---|---|
| `homes2.ts`, `homes3.ts` | 43 + 42 | house, townhouse; villa, apartment |
| `comVenues2.ts`, `comOffices3.ts` | 43 + 42 | bars, food shops, markets; stores, banks, offices, data centers |
| `indWorks2.ts`, `indDepots2.ts` | 40 + 40 | factories, breweries, labs; depots, granaries, workshops |
| `civicLearning2.ts`, `civicTown2.ts` | 43 + 42 | libraries and schools; courts, post, fire, police, hospitals, stations |
| `nightVenues2.ts` | 65 | seven night venues, lofts, galleries, craft markets |

Seven of the eight gay bar looks (`prideVenues.ts`) and the campground come on top. `catalog700.test.ts` checks the sum
and that no two looks in a file are the same shape. Files 2 and 3 of a pair import small drawing helpers from the first
(`homes3` from `homes2`, `comOffices3` from `comVenues2`, `indDepots2` from `indWorks2`, `nightVenues2` from `prideVenues`).

**Not the same 400 as PR #211.** A separate wave of 400 looks (`catalog-700-designs.md`, ten files, 40 each) reached main
first. Both are in the game. No id, label or file is shared, but about 25 ideas are (a Samoan fale, a Musgum house, a
giant-bookshelf library, a cloverleaf hospital), each drawn twice by different agents. Labels must stay different across
the waves: the building inspector is tested by label. That wave's looks go through `mottled()`; these do not.

## Rules worth knowing before changing this

- **A Pride parade is `kind: 'parade'` with `theme: 'pride'`.** Traffic, policing, crowds and the crisis switches treat it
  as any parade. Price, cooldown, payoff, refund and name go by `spectacleIdOf(ev)`; icon and label by `eventInfoOf(ev)`.
  Use those two rather than `ev.kind` in anything new that shows or prices an event.
- **The rainbow is six stripes in order**: red on top (or outside, on an arch), orange, yellow, green, blue, violet. It is
  an accent on a building, never the whole building.
- **No people are drawn inside the naturist campground**, on purpose: it is private and, in this game, adults only.
  That is the game's own choice: most real naturist sites welcome families, and naturism is not sexual. It is left out of
  `pedestrians.ts` and must stay out.
- **Library, school, high school, academy, university, lofts and seven night venues** now have pools in
  `civicStyleCatalog.ts` (`BASE_SLOTS` is the number of slots the original look keeps). A test that builds one of these
  and expects a detail of the original has to look for a lot that has it.
- The building looks are fixed by position, so a bigger pool moves the picks: existing cities change some faces on load.

## Save format

`gay_bar` and `naturist_camp` are appended to the end of `PACKED_STRUCTURES`; never move them. Older saves load
unchanged. A save holding either building needs this version or later. Parades are not saved; a hosted one cut short by a
reload is refunded at its own price, less the visitor gold it has already added. The "this Summer's Pride is done" mark is not saved, so a reload in Summer can
bring a second free one.

## Review

Every look was checked on day and night contact sheets by AI art directors, and the Pride, naturist and culture-derived
designs by AI cultural reviewers with web sources. They are AI reviewers, not members of the communities shown.
About 100 designs were
changed afterwards. What the reviews taught, for the next wave:

- **A flag has to be a flag.** Marchers first carried single-colour triangles, point down. They hid faces and echoed the
  badges prisoners wore in Nazi camps. They are now six-stripe flags on a stick, held beside the head
  (`EVENT_FX_KIND.handFlag` / `transFlag`), and Pride bunting is square.
- **Glow keeps hue, not darkness.** The own-colour glow (3.0-4.0) turned the Progress flag's black stripe white and its brown
  orange, so those two stay unlit cloth. The warm steady glow (2.5+) turns red to orange and violet to pink.
- **Words count.** The parade's safety card said "Pickpockets work the parade crowd"; on a Pride parade, which remembers a
  rising against a police raid, it now only says that the route has little safety cover. The rule is the same.
- **Nothing sacred as decoration.** A nightclub lost a blue church dome, a carpet shop lost its twin domes.
- **Deep porches hide the walls** from the game's camera, by day and by night. Green roofs vanish into the lawn without a
  pale rim. Bays that share glow value, colour and map cell switch on and off as one slab: give each a small offset.

Still worth asking real people about: the Pride flags and safety wording, the lesbian bar, the juke joint's bottle tree,
and the Batammariba, Musgum, Samoan, Amazigh and tea-estate houses.

Tests: `pride.test.ts`, `catalog700.test.ts`, `nightlife.test.ts`, `spectacles.test.ts`.
Sheets: `tools/catalog400/sheets.sh day|night [group...]`. The seven nightclubs are wrapped by `longSide`, so the sheet tool
lists them under another file: render them with `--filter nightclub_...` and no `--files`.
