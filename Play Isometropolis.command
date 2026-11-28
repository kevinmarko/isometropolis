#!/bin/bash
cd "$(dirname "$0")"
PORT=5189
HERE="$(pwd)"

# A game server left running from an earlier launch keeps serving old cached
# packages after the code changes, and also blocks this port. Stop it first.
for pid in $(lsof -tiTCP:$PORT -sTCP:LISTEN 2>/dev/null); do
  cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')"
  if [ "$cwd" = "$HERE" ]; then
    echo "Stopping the old Isometropolis server (pid $pid) ..."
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

echo "Starting Isometropolis on http://localhost:$PORT/ ..."
(sleep 1.5 && open "http://localhost:$PORT/") &
# --force rebuilds Vite's package cache so a fresh launch never serves stale copies.
npm run dev -- --force
