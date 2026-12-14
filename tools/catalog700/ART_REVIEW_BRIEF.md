# Art-director review brief (700-design catalog)

You are an art director. REVIEW ONLY: do not edit any source file, run git, start servers or run the full test suite.

1. Read `.claude/skills/art-review/SKILL.md` section 3 ("Critique like an art director") and judge by that checklist.
2. For each group you are given, open the contact sheets with the Read tool (images):
   `/tmp/claude-0/s/576287958283/scratchpad/sheets/day/<group>/*.png` and `.../night/<group>/*.png`
   (each sheet is 15 cells of one 2x2 design, label under each cell; `index.json` next to them maps ids to cells).
   The source for a group is listed in `tools/catalog700/specs/index.txt` and `specs/<group>.md`.
3. Flag every design that fails: unreadable or generic silhouette, flat value structure (lit and shaded faces
   not separating), dark facades under ~22% luminance, baked yellow glass in daylight, night glow too weak, windows
   too bright (neon band misuse), bare roofs, looks duplicated within the group or near-identical to another
   design, tall thin D3 towers that read as sticks, anything cut off by the cell, floating or odd parts.
   Also name the 3-5 best designs per group (so we know what quality to aim for).
4. Write one report per group to `/tmp/claude-0/s/576287958283/scratchpad/review/<group>.md` with:
   - a table: id | verdict (ok / fix) | what is wrong in one line | concrete fix in one line
   - a short "group summary" (3 sentences max).
   Be specific and honest. A design that is merely fine is "ok". Do not invent problems.
5. Final reply: per group, count of ok vs fix, and the 5 worst design ids overall. Nothing else.
