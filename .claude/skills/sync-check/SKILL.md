---
name: sync-check
description: Check that ~/Isometropolis matches GitHub main, that every branch's work (including Gemini's) is merged, and which version of the game the player is actually seeing. Use when the user asks whether folders are in sync, whether updates are merged, whether two copies differ, or why the game looks old or out of date.
---

# Sync check

Read-only, except fast-forwarding ~/Isometropolis when it is on a clean `main`.

The user usually asks because the game *looks* old, so the answer has three parts: is the code on disk current, which folder is the browser actually being served from, and is anything still unmerged.

## 1. Code on disk vs GitHub

```bash
cd ~/Isometropolis
git fetch --prune -q
git status -sb | head -1                  # want: main...origin/main
git log --oneline -1 origin/main

# Branches with commits not on main. callingallships/* are Claude cloud sessions' work for the user (each backs a
# PR): list them, but report them separately as "open cloud-session PRs", not as lost or stray work.
for b in $(git branch -r | grep -v -e HEAD); do
  n=$(git rev-list --count origin/main..$b); [ "$n" -gt 0 ] && echo "$b +$n"
done
```

## 2. Gemini's checkout (read only)

`~/.gemini/antigravity/scratch/isometropolis` belongs to the Gemini agent. Never pull, fetch, checkout or edit there. Its own `git status` is stale because it hasn't fetched, so measure it against ~/Isometropolis's fresh `origin/main` instead:

```bash
G=~/.gemini/antigravity/scratch/isometropolis
gh=$(git -C "$G" rev-parse HEAD); git -C "$G" status --porcelain | head -3
git rev-list --count $gh..origin/main     # commits Gemini's folder is behind
git merge-base --is-ancestor $gh origin/main && echo "its HEAD is merged"
# Local Gemini branches whose tips aren't on main (may be unpushed work):
git -C "$G" for-each-ref --format='%(refname:short) %(objectname)' refs/heads | while read b s; do
  git merge-base --is-ancestor $s origin/main 2>/dev/null || echo "not on main: $b $s"; done
```

A branch "not on main" may have been squashed or rebased in under new hashes - compare commit titles with `git log origin/main --oneline | grep` before calling it lost.

## 3. What the player is seeing

Only Vite/node processes are game servers. Claude and editors also run with the repo as their working folder, so filter by command:

```bash
for pid in $(lsof -tiTCP -sTCP:LISTEN); do
  case "$(ps -o command= -p $pid)" in *vite*) ;; *) continue;; esac
  cwd=$(lsof -a -p $pid -d cwd -Fn | sed -n 's/^n//p'); case "$cwd" in *sometropolis*) ;; *) continue;; esac
  echo "$(lsof -P -a -p $pid -iTCP -sTCP:LISTEN -Fn | sed -n 's/^n//p') $cwd"
done
```

Port 5189 is the player's game (the "Play Isometropolis" launcher); 5190 is the agent's. If 5189 is served from anywhere but ~/Isometropolis, the player sees a stale build.

Other ways the game looks old even when the code is current: a browser tab opened before the last merge (hard refresh with Cmd+Shift+R), or an old `dist/` build opened directly.

## Fixes

- ~/Isometropolis on clean `main` and behind: `git pull --ff-only`. On a work branch: report it, don't switch.
- Stale 5189: the "Play Isometropolis" launcher in ~/Isometropolis pulls main and replaces the old server.
- Gemini's folder behind: give the user the command to run themselves:
  ```bash
  cd ~/.gemini/antigravity/scratch/isometropolis && git checkout main && git pull origin main
  ```

## Answer

Lead with the verdict (current or not, and what the player is actually running), then the three parts in a few bullets, then the fix. Say plainly that you changed nothing besides a fetch.
