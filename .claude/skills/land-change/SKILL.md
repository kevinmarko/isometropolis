---
name: land-change
description: Take a finished Isometropolis change from working tree to merged on GitHub main - branch, type-check, test, commit, PR, merge, and resync ~/Isometropolis. Use whenever a change is done and the user wants it committed, PR'd or merged ("merge it when tests pass", "ship it").
---

# Land a change

For the local Mac checkout. A Claude cloud session works on its assigned `callingallships/*` branch, opens a draft PR and leaves merging to the user (`gh pr` porcelain is blocked there; it uses `gh api`).

The local test run is the merge gate. GitHub Actions fails on billing; ignore those failures and never wait on CI.

## Steps

1. **Branch.** If on `main`, create a branch first: `git checkout -b <area>/<short-name>` (areas in use: `gameplay/`, `render3d/`, `tools/`, `ui/`, `perf/`).
2. **Type-check:** `npx tsc --noEmit`.
3. **Targeted tests while iterating:** `npx vitest run --maxWorkers=1 src/__tests__/<file>.test.ts`.
4. **Full suite before merging:** `npx vitest run --maxWorkers=2`. Run it in the background; with 2 workers it takes about 13 minutes. Never more than 2 workers - the machine also runs the game.
   - Subagents never run the full suite and never start dev servers; the main session does both.
5. **Commit** with a message that says what the player sees change, not which functions moved.
6. **PR and merge:**
   ```bash
   git push -u origin HEAD
   gh pr create --title "..." --body "..."
   gh pr merge --merge --delete-branch
   ```
7. **Resync:** `git checkout main && git pull --ff-only && git fetch --prune`. From a worktree `main` is already checked out in ~/Isometropolis, so use `git -C ~/Isometropolis pull --ff-only` instead (only if it is clean and on `main`). Delete leftover agent branches and worktrees (`git worktree remove .claude/worktrees/<name>`).
8. Confirm `git status -sb` shows `main...origin/main` with no ahead/behind.

## Never touch

- `~/.gemini/antigravity/scratch/isometropolis` - Gemini's checkout. Read it, never write, pull or reset it. The user updates it themselves.
- `~/Isometropolis-perfbench`.
- PR 57 and the `worktree-agent-a4864a6bc38e9205f` worktree/branch.
- Other sessions' open work: `callingallships/*` branches are Claude cloud sessions (claude.ai/code) working for the user, each with its own PR. Don't push to, rebase or delete them; they are real work, not abandoned experiments.

## Subagent model choice

Use Opus only for the hardest agent tasks (cross-system design, tricky rendering bugs); Sonnet for the rest.
