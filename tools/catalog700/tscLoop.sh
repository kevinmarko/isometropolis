#!/usr/bin/env bash
# Lead-only: refresh the shared type-check every ~2 minutes so agents can read their own errors without each running tsc.
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
STATE=/tmp/claude-0/s/576287958283/scratchpad/catalog700
mkdir -p "$STATE"
cd "$ROOT"
while [ ! -f "$STATE/stop" ]; do
  npx tsc --noEmit > "$STATE/tsc.tmp" 2>&1
  mv "$STATE/tsc.tmp" "$STATE/tsc.txt"
  sleep 90
done
