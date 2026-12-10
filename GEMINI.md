# Isometropolis - instructions for Gemini

The project rules are shared with Claude. Read them in full before changing anything:

@./CLAUDE.md

## Skills

The project skills are plain Markdown playbooks in `.claude/skills/<name>/SKILL.md`. They are not Claude-only: open the
matching file and follow it step by step when your task fits. The table in `CLAUDE.md` says which to use. In short:

- `playtest`: see a gameplay, UI or rendering change working in the browser.
- `add-building`, `add-unit-role`, `add-3d-overlay`: add a building, a vehicle or ship, or a 3D data overlay.
- `add-save-field`: any new state that must survive save/load.
- `add-crisis-or-event`: a new random hazard, crisis toggle or city event.
- `write-handover`: end-of-wave docs (handover, Status log, feature doc).
- `art-review`, `perf-profile`: visual review and performance work.
- `land-change`, `sync-check`: branch, test, PR and merge; check that checkouts are in sync.

Where a skill says "subagent", "the lead" or names a Claude tool, do the equivalent yourself. Keep to the rules in
`CLAUDE.md` either way: port 5190 for your dev server, never 5189, and never write to another agent's checkout.
