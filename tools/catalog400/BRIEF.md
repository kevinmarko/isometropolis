# 400-building wave: builder brief

You are one of five builder agents adding building designs to Isometropolis, a SimCity-style isometric city builder
(TypeScript, three.js 0.170, merged vertex-colour batches). Work in the repo root on the current branch. Your files, structure
types, counts and salt bands are in your own prompt.

Read first: `tools/catalog700/BRIEF.md`. **Its hard rules, look, light, z-fighting, LOD, budget and era rules all apply to
you.** Differences: counts are per file (your prompt), you own only the files your prompt names, and any path or branch name
in that brief is out of date. Then read the sibling file your prompt names for house style, and the checklist in
`.claude/skills/art-review/SKILL.md` section 3.

## How to work

- Write a file in several passes (about 10-15 designs each, appended), so an interruption never costs everything. Keep a
  valid file on disk after every pass. Share small parts (window bay, shopfront, sign, stall), never a whole building.
- **Check:** `tools/catalog700/check.sh <groupKey> <file>` with a Bash timeout of 600000 ms. Run it after the first pass and
  at the end of each file; the count test fails until the file is complete, which is expected. If it prints BUSY, wait and
  retry. Type errors in other people's files are not yours.
- **Look at your own work.** Render a contact sheet and open the PNGs with the Read tool:
  `flock -w 500 /tmp/sheet.lock node tools/designSheet.mjs --files catalog/<yourFile> --size 2x2 --out /tmp/sheets/<yourFile>` (add
  `--night` for night; 1x1 for one-tile venues; omit `--size` for nightclubs). About a minute per run. Look after the first
  pass, before you repeat a mistake forty times, and once at the end by day and night. Fix what an art director would flag.
- Never: git commands, dev servers, the full test suite, edits outside your files, `Math.random`.

## What makes 400 worth having

- A player should be able to tell any two of your designs apart from across the street: footprint, roofline and one
  signature feature each. Vary massing (L, U, courtyard, split-level, tower-and-base, twin volumes, round), not colour alone.
- Do not repeat what exists: grep the labels already registered for your structures
  (`grep -rhn "label: '" src/render3d/buildings | grep "'<structure>'"`) before you settle your list.
- Fill the lot. No tiny building lost on a bare pad; yards get planting, parking, paving, washing lines, bins.
- **Cultures with respect.** When a design comes from a real tradition, name the tradition accurately in `style`, get its
  structure right (roof form, materials, layout), and do not mix traditions or use sacred objects as decoration. No fake
  writing in a real script, no caricature, no costume-shop version of a place. If you are not sure of a detail, leave it out.
  Avoid names of living brands, businesses and people.
- Labels are plain, specific names a player would enjoy reading ("Boatbuilder's Slip House"), title case, unique.

## Report back

Keep it short: check result per file, counts, a compact table (id, label, structures, minEra, one line on the look), anything
you are unsure is culturally accurate, and anything unfinished. Say plainly if something fails.
