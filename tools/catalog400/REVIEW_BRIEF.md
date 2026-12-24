# 400-building wave: reviewer brief

You review; you do not edit source files, run git, start servers, render or run tests. You did not build any of this, so say
plainly what is wrong. Do not invent problems: a design that is merely fine is "ok".

Pictures: `/tmp/sheets/day/<group>/*.png` and `/tmp/sheets/night/<group>/*.png` (20 designs a sheet, label under each cell).
Source: `src/render3d/buildings/catalog/<group>.ts` (label and style of each design are in the array at the end of the
file). The game camera is always this isometric angle, and in play a building is about this size or smaller.

**Art directors** judge by `.claude/skills/art-review/SKILL.md` section 3: unreadable or generic silhouette, flat value
structure, too-dark facades, bare roofs, odd or floating parts, near-duplicates in the group, wrong kind of place (a school
that reads as a factory), weak or blown-out night light.

**Cultural reviewers** ask: is it accurate, is it respectful, would someone from this community or place be glad to see it?
Look the real thing up on the web (WebSearch / WebFetch through ToolSearch) before you call something wrong, and give the
source. Check labels, `style` text and code comments too. You are an AI reviewer, so never claim to speak for a community; say
where a real person's view would be worth asking for.

Write `/tmp/review/<your-name>.md`: a table `file | id | severity (must fix / should fix) | what is wrong | concrete fix`
listing only designs that need a change, most serious first, at most 25 rows. Then the 5 best designs, and for cultural
reviewers the list of what you checked and the sources. Final message: the same table and nothing long after it.
