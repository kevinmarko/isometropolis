# AD12 — The HUD (top bar, tool rail, right dock, ticker, flyouts, dialogs)

Scope: the 2D interface around the 3D map. One new stylesheet, `src/ui/hudArt.css`, loaded after `style.css` and `panel.css` by one added line in `src/main.ts` (`import './ui/hudArt.css';`). It only restates values. No class, id, data attribute or existing CSS variable is renamed, no markup or logic is touched, and `style.css`, `panel.css`, `hud.ts` and `modals.ts` have no diff. Captured on the showcase city (frozen, `shotMode`) from the production bundle through `vite preview`, at 1440x900 for every state and at 1280x720 and 1024x700 for the size checks. Before and after images are in `captures/art-review/hud/` (git-ignored) as `before_<state>.png` / `after_<state>.png`, with side-by-side crops in `captures/art-review/hud/compare/`.

## What was looked at, and the verdict

Contrast was never the problem: every text/background pair measured in the default, flyout, menu and layers states was already at 5.3:1 or better, and still is. What held the HUD back was **size, grouping and consistency**:

- Text under 11 px was everywhere: 62 of the rail's text nodes (labels at 9.5 px), 30 in the dock (9, 9.8, 10 and 10.5 px mixed), 15 in the top bar.
- Controls were small and unequal: 42 click targets under 24 px (Why 20 px, layer buttons 22 px, speed 23 to 24 px, Auto 20 to 22 px) and 80 under 28 px.
- Corner radii were 4, 5, 6, 7, 8, 10, 11.5 and 999 px with no rule, and there were three unrelated pill styles at top left (name grey, date saturated blue with a blue outline, era gold).
- Nine outlined resource chips in a row made noise; the Layers button wore gold fill plus a sky-blue ring; the City Hall tab selected state was sky blue while the dock tab selected state was gold.
- The charcoal panel colours (`#15171a`, `#1e2025`) sat under the navy cards and the navy dialogs, so no surface matched its neighbour.
- Problem cards used a flat brown or red fill that competed with the gold accent, and the Show and Fix buttons looked identical.

The identity (dark navy, gold accents, friendly rounded cards) was right and stays. The pass makes it one system.

## The system

| | before | after |
|---|---|---|
| surfaces | charcoal `#15171a / #1e2025 / #282b31` under navy cards | navy ramp `#0b111f / #131b2d / #1c2740` (`--bg-deep / --bg-panel / --bg-elevated`, same variables) |
| borders | `#3a3d45` / `#555963` | `#2b3858` / `#44547c` (same 1.5:1 and 2.3:1 against the panel as before) |
| muted text | `#9ca3af` | `#a8b3c8` (8.1:1 on panel) |
| spacing | ad hoc 2 to 14 px | 4 / 8 / 12 / 16 (`--hud-s1..s4`) |
| radius | 4, 5, 6, 7, 8, 10, 11.5, 999 | 4 tags, 6 controls, 8 cards and floating bars, 12 panels, flyouts, menus and dialogs, 999 pills |
| type | 9, 9.5, 10, 10.5, 11, 11.5, 12, 12.5, 13 | 10.5 captions, 11.5 secondary, 12.5 body and controls, 13.5 titles (the top-bar chip rates stay 10 at 1640 px and under) |
| control height | 20 to 26 | 28 in bars and cards, 34 for tool buttons in flyouts, 52 for rail buttons |
| accent | gold plus sky blue in places | gold only (blue stays for data: R/C/I, date tag) |

## Changes

1. **Tokens** (`:root`). The six old surface, border and muted-text variables are re-tinted in place; new `--hud-*` variables carry spacing, radius, type, control height and a few shared fills. Hover is a gold hairline, pointer devices only; colour and border transitions run only inside `prefers-reduced-motion: no-preference`.
2. **Top bar.** Name, date and era are one 28 px family at 6 px radius. The date tag drops the saturated blue pill for a soft navy-blue tag (`rgba(96,165,250,.12)` fill, `#dbeafe` text); the era stays gold. Speed (23 → 28 px), undo/redo and the three menus (→ 28 px) share one height. Resource chips become borderless soft tiles (`rgba(148,163,184,.1)`, 36 px tall): caption 10 → 10.5 px `#b4bfd3`, amount 11.5 → 12.5 px white, rate 10 → 10.5 px. Only Faith keeps a gold hairline, because it is the one you spend. Menus: radius 12, 32 px items, navy panel.
   - The bigger chips made the row too wide, so there are three width steps. 1730 px and under: chip padding 4 px, gap 2 px, Faith bar hidden (its 480/500 stays). 1640 px and under: chip padding 2 px, amount 12 px, rate 10 px, speed squares 26 px, the city name button 80 px, and the Quick Search button drops its "⌘K" hint (still in its tooltip and accessible name). 1360 px and under: the old compact sizes return. Measured with the sim paused (room for the strip is the window width minus about 895 px; the full-size chips need 822 px): the Pop chip fits at 1920, 1800, 1740, 1730, 1700, 1650, 1641, 1640, 1600, 1500 and 1440 px. Plain `main` (no HUD pass) fits down to 1500 and is cut off by 31 px at 1440, 71 at 1400, 105 at 1366 and 92 at 1280; this branch is cut off by 3 px at 1400, 37 at 1366 and 8 at 1280, where the strip scrolls as it was designed to.
3. **Left tool rail.** Buttons 52 px minimum, icon 19 px, label 9.5 px muted → 10.5 px `#c5cfe2` (label contrast on the button 5.6:1 → 9.5:1). The active tool is a gold wash with a 3 px gold bar on the inner edge instead of a faint outline only. Extra 4 px of air around Find and Pantheon, so they read as separate from the build categories.
4. **Flyouts, tool finder, disclosures.** Padding 12, radius 12, gold hairline border, title 13.5 px; tool buttons 34 px at 12.5 px; locked tools 0.45 → 0.62 opacity so they can still be read; finder input 36 px, results 34 px; disclosure summaries 32 px with the gold label kept.
5. **Right dock.**
   - Cards: radius 8, one shared fill (`rgba(31,44,72,.5)`) and border; health and R/C/I sub-lines 9 → 10.5 px, R/C/I track 6 px.
   - Tabs 30 px; the selected tab is a gold fill with a gold bottom bar (same language as the rail and the City Hall tabs).
   - Problems list: the extra box around the list is removed (it was a box in a box); rows get a 4 px left bar in the severity colour, a soft red wash for Fix now and a faint amber wash for Soon (was a flat brown or red fill); title 12 px white; cost and Why 11.5 px; the Why summary is 22 px tall with reach on both sides (was 20); group headings are tinted to their severity and 11.5 px.
   - Actions: one gold outlined button per card for the fix (`.advisor-act-btn`), a quiet outline for Show; both 26 px tall at 11.5 px with a shared 88 px minimum width so they align down the card. Layer and service buttons 22 → 28 px; the chosen layer is the same gold as the chosen speed (was gold with a sky-blue inner ring).
   - Dock rows at 900 px: heights 64, 64, 70, 70, 70, all five rows and "City details" fit; the first revision wrapped rows and pushed Layers and City details off screen, so padding and button sizes were tightened to hold that.
   - The leftover advisor chips and sub-heads that were 9.5 to 10.2 px are on the 10.5 / 11.5 steps.
6. **Ticker and key hints.** Gazette tag, Log, Pulse and the transport buttons 28 px, radius 6; ticker text 11.5 → 12.5 px; key hints 11.5 px `#b4bfd3`.
7. **Over the map.** Hint pill 12.5 px at radius 8; zoom and compass buttons 34 x 32; inspect card and tour card radius 8 and 12 with the gold hairline; `.ux-close` 24 px.
8. **Dialogs.** Radius 12, header, body and footer padding 12/16, buttons 32 px; City Hall tabs 30 px and the selected tab is gold (was sky blue).

## Numbers (before → after, from the in-page audit over the same states)

| measure | before | after |
|---|---|---|
| text nodes under 10.5 px (top bar, rail, dock, ticker, map) | 41 | 6 (the resource chip rates at 1640 px and under) |
| rail text nodes under 11 px | 62 | 57 (labels 9.5 → 10.5 px, the rest sit exactly at 10.5) |
| dock text nodes under 11 px | 30 | 11 |
| distinct font sizes in the HUD | 9 | 7 |
| click targets under 24 px (either side) | 42 | 15 |
| click targets under 28 px tall | 80 | 28 |
| distinct corner radii | 10 (4, 5, 6, 7, 8, 10, 11.5, 999, 50%, 0) | 8 (4, 6, 8, 12, 999, 50%, 0, plus 12.5 px on 4 elements that were not traced) |
| lowest text contrast measured | 5.3:1 | 5.3:1 (unchanged; see "left alone") |
| Pop chip cut off at 1440 (with the Quick Search button main added after this pass was first drawn) | 31 px | none |
| top bar at 1280: Pop chip | clipped | fully visible |

## Left alone on purpose

- `style.css` and `panel.css` (the other session edits `hud.ts`, `modals.ts` and `style.css`; this pass needs no change to them and the CSS-reading tests keep passing).
- The 3D renderer, the minimap, all sim code, all markup, ids, classes and data attributes.
- Layout and stacking: the top bar stays a fixed 48 px nowrap row with a scrolling chip strip, the dock and rail keep their positions and widths, the dock keeps its tab order.
- The ticker's scroll animation, event banners and the blueprint panel (another session is editing `blueprintPanel.ts`).
- The City Hall inner cards (supply and event cards) and the age, sculpt and brand-slider controls are now gold (see "Follow-ups" in `hudArt.css`). Kept blue on purpose because they are data: zone and R/C/I colours, the mild-severity edge, progress bars, civ colour, dates and the floating underground and draft bars.
- Native `title` tooltips: the browser draws them and a capture cannot show them.
- Contrast of text: already 5.3:1 or better everywhere, so it was not chased. Minimum measured is unchanged.

## Risks

- **Specificity and order.** The top-bar rules mirror `#app > .top-bar …` (1,2,0) and the two media blocks in `panel.css`; if a later edit moves `hudArt.css` before `panel.css` in the bundle, the top bar will lose. `UX_CSS` (`.ux-card`, `.ux-tour`) is injected at run time, so those two use `body .ux-card` / `body .ux-tour` to win.
- **Top bar width.** The chips fit from 1920 down to 1440 px with 4 to 8 px to spare. Below 1400 px the Pop chip drops its growth figure ("(+182/t)", still in the tooltip; "(Full)" stays) and counts from 100,000 read "123k", so a five-digit city ("12880/30440") still fits at 1366 and 1280. Below that the strip scrolls and two gold arrows float over its ends (`topBarOverflow.ts`): the right one appears while chips are out of view and a click brings them in, then the left one takes over (measured at 1024 and 1100 px: Pop fully visible after one click). A new resource chip or top-bar button means re-measuring the 1730, 1640 and 1360 px steps (`topBarLayout.test.ts`, `topBarOverflow.test.ts`).
- **`:has()`** is used to tint the Fix now / Soon group headings from the row that follows them. Browsers without `:has()` keep the plain heading (no layout loss).

## Found but not mine

- Chips at 1024 px: done (arrows, above). A priority order for chips (Pop first) was not tried; it changes the order players know.
- Inline sky-blue in `modals.ts`, `historyCharts.ts` and a few panels marks data (trade pacts, mass transit, land value); left as is.

## Tests

`npx tsc --noEmit` clean. One file at a time with `--maxWorkers=1`: `topBarLayout` 14/14, `dockLayout` 8/8, `overlayGroups` 9/9, `fastWinsPass` 7/7, `eventBannerDismiss` 3/3, `coasterDesignerWiring` 14/14, `calendarClockGuard` 4/4. The full suite was not run (the lead runs it).
