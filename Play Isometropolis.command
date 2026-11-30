#!/bin/bash
# Double-click to play. Always runs the newest game:
#   1. plays from the main game folder (~/Isometropolis, or $ISOMETROPOLIS_HOME),
#      even when this launcher is a copy sitting in another checkout;
#   2. pulls the latest main from GitHub first;
#   3. reinstalls packages when they changed;
#   4. replaces any older game server on the port, so the browser never shows
#      a stale build (saves live per port, so the port stays 5189).
PORT=5189
SELF_DIR="$(cd "$(dirname "$0")" && pwd)"
HOME_DIR="${ISOMETROPOLIS_HOME:-$HOME/Isometropolis}"

is_game_folder() {
  [ -f "$1/package.json" ] && grep -q '"name": "isometropolis"' "$1/package.json"
}

if is_game_folder "$HOME_DIR"; then
  GAME_DIR="$(cd "$HOME_DIR" && pwd)"
else
  GAME_DIR="$SELF_DIR"
fi
cd "$GAME_DIR" || exit 1
echo "Game folder: $GAME_DIR"

# --- 1. Get the latest version ------------------------------------------------
BRANCH="$(git symbolic-ref --short -q HEAD 2>/dev/null)"
if [ "$BRANCH" = "main" ]; then
  if [ -n "$(git status --porcelain --untracked-files=no 2>/dev/null)" ]; then
    echo "Note: this folder has unsaved code edits, so it was not updated."
  elif git fetch -q origin main 2>/dev/null; then
    if git merge -q --ff-only origin/main 2>/dev/null; then
      echo "Up to date with GitHub: $(git log -1 --format='%h %s')"
    else
      echo "Note: could not fast-forward to GitHub main (local commits?)."
    fi
  else
    echo "Note: offline or GitHub unreachable; playing the copy on disk."
  fi
elif [ -n "$BRANCH" ]; then
  echo "Note: this folder is on branch '$BRANCH' (work in progress), not main."
  echo "      Playing that branch as it is."
fi

# --- 2. Packages --------------------------------------------------------------
if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  echo "Installing packages ..."
  npm install --no-audit --no-fund || exit 1
fi

# --- 3. Replace older game servers on the port --------------------------------
for pid in $(lsof -tiTCP:$PORT -sTCP:LISTEN 2>/dev/null); do
  cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')"
  if [ -n "$cwd" ] && is_game_folder "$cwd"; then
    echo "Stopping the older Isometropolis server (pid $pid, folder: $cwd) ..."
    kill "$pid" 2>/dev/null
  else
    echo "Port $PORT is in use by another program (pid $pid, folder: ${cwd:-unknown})."
    echo "Close it and run this launcher again."
    exit 1
  fi
done
for _ in 1 2 3 4 5 6 7 8 9 10; do
  lsof -tiTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1 || break
  sleep 0.5
done

# --- 4. Start ------------------------------------------------------------------
echo "Starting Isometropolis on http://localhost:$PORT/ ..."
(sleep 1.5 && open "http://localhost:$PORT/") &
# --force rebuilds Vite's package cache so a fresh launch never serves stale copies.
npm run dev -- --force
