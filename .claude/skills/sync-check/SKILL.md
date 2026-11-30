---
name: sync-check
description: Check that ~/Isometropolis matches GitHub main, that every branch's work (including Gemini's) is merged, and which game version each running server shows. Use when the user asks whether folders are in sync, whether updates are merged, or why the game looks out of date.
---

# Sync check

Read-only except for fast-forwarding ~/Isometropolis.

```bash
cd ~/Isometropolis
git fetch --prune -q
git status -sb | head -1                      # want: main...origin/main
git log --oneline -1 origin/main

# Branches with commits not on main (ignore callingallships/*)
for b in $(git branch -r | grep -v -e HEAD -e callingallships); do
  n=$(git rev-list --count origin/main..$b); [ "$n" -gt 0 ] && echo "$b +$n"
done

# Gemini's checkout - READ ONLY, never pull/reset/edit it
G=~/.gemini/antigravity/scratch/isometropolis
git -C "$G" log --oneline -1; git -C "$G" status -sb | head -1

# Which folder each game server runs from
for pid in $(lsof -tiTCP -sTCP:LISTEN); do
  c=$(lsof -a -p $pid -d cwd -Fn | sed -n 's/^n//p')
  case "$c" in *sometropolis*) echo "$pid $(lsof -a -p $pid -iTCP -sTCP:LISTEN -Fn | sed -n 's/^n//p') $c";; esac
done
```

If ~/Isometropolis is on main, clean and behind: `git pull --ff-only`. If it is on a work branch, report it rather than switching.

If Gemini's folder is behind, tell the user and give them the command to run themselves:

```bash
cd ~/.gemini/antigravity/scratch/isometropolis && git checkout main && git pull origin main
```

If port 5189 is served from anywhere but ~/Isometropolis, the player sees a stale build; the "Play Isometropolis" launcher replaces it on next launch.
