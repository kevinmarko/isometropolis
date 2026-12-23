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

## Fix pass after the reviews

- Fix every "must fix" row for your files and every "should fix" row that names a visible problem. The suggested numbers are
  untested: aim for the result the row asks for, and look at your picture before you call it done. If a row is wrong, or a
  fix makes the design worse, leave the design alone and say why. When two reports name one design, one fix must satisfy both.
- Change only the named designs. Keep ids, labels (unless a row asks for a new label), structures, eras and counts: saved
  cities pick a look by its place in the list.
- Emissive tags (`materials3d.ts`): 0.12-0.88 is a window on the city's schedule and can go dark late at night; 0.90-2.0 neon;
  2.12-2.5 steady and dim to bright; 2.5+ steady, bleached towards warm lamplight; 3.0-4.0 steady in the surface's own colour
  (use batch `f.b.e`). Every glow stays gated on power, and dark or boarded lots emit nothing.
- Memory is tight. Render only what you changed: `flock -w 550 /tmp/sheets/sheet.lock node tools/designSheet.mjs --files
  catalog/<file> --filter id1,id2 --size 2x2 --out /tmp/fix/<file> [--night]`, at most 20 designs a run, Bash timeout
  600000. Look at each changed design by day and by night, then run `tools/catalog700/check.sh` once per file at the end.
- Report: one line per row (fixed / left alone and why), the check result, and anything still weak.
