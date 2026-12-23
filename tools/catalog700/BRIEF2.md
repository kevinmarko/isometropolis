# Second catalog wave (400 designs): builder brief

You are one of 10 builder agents. Each owns **one new file** and adds **40 building designs** to Isometropolis.
Your file, structure types, salt band and id prefix are in your prompt.

Read `tools/catalog700/BRIEF.md` and follow it (skills to read, hard rules, z-fight, lot bounds, light bands, LOD,
budget). These points change for this wave:

- **40 entries**, not 35, in the exported array of your file (a stub that is already wired into the pool; keep its
  export name and type, and use only a type-only import from the pool module).
- **Branch** is `feat/catalog-400-more`, repo `/home/claude/isometropolis`. Do not run any `git` command.
- **Entry format and helpers:** read the sibling file named in your prompt (the first-wave file for your category).
  Copy small helpers into your file; do not edit any other file.
- **Do not repeat what exists.** Before designing, list the existing labels for your structure types:
  `grep -rhoE "label: '[^']+'" src/render3d/buildings` (the first wave added 700; there are many other looks too).
  A new design must be a different building, not a recolour or a rename.
- Every id (or `name`) starts with your prefix, so ten agents cannot collide. Labels are plain player-facing names.
- **Your file must parse at every save.** Other agents' tests import it. Start with a few entries and append in
  batches that each leave valid TypeScript. If your check fails inside another agent's file, wait 2 minutes and rerun.
- **Machine:** 2 CPU cores shared by 10 agents. Run nothing heavier than `tools/catalog700/check.sh <yourGroupKey>
  <yourFile>` (timeout 600000 ms). No full test suite, no dev server, no browser or contact sheets (the lead renders
  and reviews those, then may send you fixes). `BUSY` means wait a minute and retry. If a test times out only because
  the machine is loaded, rerun it before changing code.
- **Report back** in under 40 lines: test counts, type errors, and one line per design (id, label, structures, minEra).
