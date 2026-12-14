#!/usr/bin/env bash
# Per-agent check for the 700-design catalog wave. Usage: tools/catalog700/check.sh <groupKey> <path/to/yourFile.ts>
# Runs the catalog700 test for your group only (one at a time across all agents; it waits for a free slot), then
# prints the type errors in your file from the shared type-check that the lead keeps refreshing.
set -u
KEY="$1"; FILE="$2"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
STATE=/tmp/claude-0/s/576287958283/scratchpad/catalog700
mkdir -p "$STATE"
cd "$ROOT"
echo "== waiting for a test slot (other agents may be testing) =="
flock -w 150 "$STATE/vitest.lock" env CATALOG_ONLY="$KEY" timeout 400 npx vitest run src/__tests__/catalog700.test.ts --maxWorkers=1 > "$STATE/test-$KEY.log" 2>&1
[ $? -ne 0 ] && [ ! -s "$STATE/test-$KEY.log" ] && echo "BUSY: no test slot after 2.5 min (others are testing); wait a minute and run the check again; run the check again."
grep -E "✓|×|Tests  " "$STATE/test-$KEY.log" | sed 's/^ *//' | head -20
# The failure list prints as an array diff; show the received lines.
if grep -q "×" "$STATE/test-$KEY.log"; then
  echo "== failures (first 60) =="
  grep -E '^\s+\+\s+"|AssertionError|→' "$STATE/test-$KEY.log" | sed 's/^ *//' | head -60
  echo "(full log: $STATE/test-$KEY.log)"
fi
echo "== type errors in $FILE (shared type-check from $(date -r "$STATE/tsc.txt" +%H:%M:%S 2>/dev/null || echo 'not run yet')) =="
grep -F "$(basename "$FILE")" "$STATE/tsc.txt" 2>/dev/null | head -40 || true
echo "== done =="
