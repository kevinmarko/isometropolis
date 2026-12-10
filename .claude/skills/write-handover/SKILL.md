---
name: write-handover
description: Write the end-of-wave documentation for Isometropolis - a handover doc in docs/plans/, a Status log line at the bottom of docs/HANDOFF.md, and a feature doc in docs/features/. Use whenever the user says handover, handoff, "status log", "wrap up the wave", "document what we built", "write this up for the next agent", or a multi-PR effort or long session is ending, even if they name only one of the three docs.
---

# Write the handover

The next agent starts cold. Their first reads are `CLAUDE.md` and `docs/HANDOFF.md`, so those must stay true. Write these docs from facts you gathered, not from memory of the session.

**When it runs:** just before `land-change`, so the docs land in the same PR as the change. After merging, only fix a wrong PR number or merge state. If the effort already merged in several PRs, write the docs on a fresh `docs/` branch from `main` and land it with `land-change`.

## 1. Pick the docs (all are small; write only what applies)

| Situation | Write |
|---|---|
| Any finished piece of work | One **Status log** line in `docs/HANDOFF.md` |
| A player-visible feature or system with rules and numbers | `docs/features/<kebab-name>.md` |
| A multi-PR wave, a branch handed to another agent, or work left open | `docs/plans/HANDOVER_<YYYY-MM-DD>_<TOPIC>.md` (file name in caps with underscores, like `HANDOVER_2026-12-05_NIGHTLIFE_CASINOS_DISTRICT_BRUSH.md`) |
| A design written before building | `docs/superpowers/specs/<date>-<name>-design.md`, plan in `docs/superpowers/plans/<date>-<name>.md` (not an end-of-wave doc) |

A one-PR fix gets the status line only. Link the docs to each other: the log line names the handover and feature doc; the handover says "Read `docs/HANDOFF.md` first".

## 2. Gather facts first (never invent)

```bash
git log --oneline main..HEAD          # what shipped; PR numbers from the merge subjects
git diff --stat main...HEAD           # files touched, grouped by area
git diff main...HEAD --name-only -- src/__tests__   # test names to cite
gh pr list --state merged --limit 10  # PR numbers (local only; cloud sessions use gh api)
```

- Numbers (test counts, perf, frame time, triangles, tick cost) come from a run you did or output you can quote. If you did not measure it, write "not measured". Never round a guess into a number.
- Say what was checked in the browser (`playtest`) and what was only unit tested. Name the capture file if one is in `docs/features/`.
- Re-read the code for every name you cite (functions, files, `Tile` fields, ids). A wrong name sends the next agent hunting.

## 3. Handover doc template (docs/plans/)

Modelled on the two existing handovers. Keep each section short; drop one that is empty.

```markdown
# Handover - <topic in plain words>

**Date:** YYYY-MM-DD
**State:** merged to `main` as PRs #N, #M, ... (or: on branch `x/y`, PR #N draft). `~/Isometropolis` is on `main`, in sync. Nothing in flight. (or: what is in flight)

Read `docs/HANDOFF.md` first for the stack, verify commands and rules; this file only covers the last stretch of work.

## 1. What shipped
### PR #N - <what the player sees>
- What changed for the player, then the key files and names (`src/sim/x.ts` `fnName`).
- Tests added: `file.test.ts`, one phrase each.

## 2. Gotchas learned (save yourself the hunt)
- Each: the trap, why it happens, the fix. Only things that cost time.

## 3. Verification
- Exact commands run and their real results (`npx tsc --noEmit`, build, test file/test counts).
- **Not checked:** visuals not captured, tests not run, anything skipped, and why.

## 4. Open follow-ups (none started unless stated)
1. Concrete next step, the file to start in, and why it was not done.
- Branches or sessions still alive that must not be touched (see `land-change` "Never touch").

## 5. How to run it
- How to see the work in game (which tool or menu), and the land step: `land-change`.
```

For a large branch handover (the waste/scaling one) add a **Guardrails (do not break)** section: append-only lists such as `PACKED_STRUCTURES`, tests that pin counts, and fields that must be registered in `tileShape.ts`, `editHistory.ts`, save/load and the chunk signature.

## 4. Status log line (docs/HANDOFF.md)

The log is append-only at the very bottom, one bullet per piece of work, newest last. Do not edit older entries except to correct a fact. Keep it to one paragraph (existing entries run from about 50 to 450 words; aim for the short end); the detail goes in the feature or handover doc.

```markdown
- YYYY-MM-DD (<short topic>, PR #N): <what the player sees>. <Key mechanism with `file.ts` and names; saved-field or save-format notes>. <Rule the next agent must follow, if any>. <Tests: names; HEAVY_TESTS additions>. Open: <what is left>. Details: `docs/features/<name>.md`.
```

Use the real date (today's date from the session, not a guess) and the `(topic, PR #N)` form. Say "Open: nothing" if so. Also keep the rest of `HANDOFF.md` true: if you changed the verify command, test timing, ports, map size or a rule in "Rules for agents", fix that section in the same edit.

## 5. Feature doc template (docs/features/)

```markdown
# <Feature name> (<short subtitle>)

Why: the player's request in one or two sentences. Design/plan links if they exist.

## What the player sees
- Behaviour, in plain language, with the file or function in backticks.

## Rates and limits
| Rule | Value |   <- real constants and their names, copied from the code

## Determinism and saves   (only if it touches rng or save format)
## Rendering                (only if it draws something)
## Tests
- Test files, the count if known, and which are in `HEAVY_TESTS`.

## Playtest   (only what you actually looked at; bugs it found)
## Known limits
- Honest gaps: what does not work yet, what was not verified.
```

## 6. Rules

- Plain language, as in CLAUDE.md: say what the player sees and what is wrong, not only the variable. Past tense for what shipped, imperative for next steps.
- Open follow-ups are required, not optional. Write the gaps you know (unverified visuals, skipped tests, ideas dropped) so the next agent does not assume it is all done.
- Do not duplicate `land-change` (branch, test, PR, merge) or `CLAUDE.md`; link to them.
- No em-dash-heavy marketing prose, no emojis, no "100% green" claims without the command and count.
- Docs only: do not change code or run the full suite to write them. Subagents write docs only for files their brief names; the lead commits.
