#!/usr/bin/env bash
# Per-agent check for the 700-design catalog wave. Usage: tools/catalog700/check.sh <groupKey> <path/to/yourFile.ts>
# Runs the catalog700 test for your group only and a fresh `tsc --noEmit` check, failing if either reports errors.
set -uo pipefail
if [ "$#" -lt 2 ]; then
  echo "Usage: tools/catalog700/check.sh <groupKey> <path/to/yourFile.ts>" >&2
  exit 2
fi
KEY="$1"
FILE="$2"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
STATE="${TMPDIR:-/tmp}/isometropolis-catalog700"
mkdir -p "$STATE"
cd "$ROOT"

run_with_timeout() {
  local secs="$1"
  shift
  if command -v timeout >/dev/null 2>&1; then
    timeout "$secs" "$@"
  elif command -v gtimeout >/dev/null 2>&1; then
    gtimeout "$secs" "$@"
  else
    "$@"
  fi
}

echo "== running catalog700 tests for group '$KEY' =="
TEST_LOG="$STATE/test-$KEY.log"
TEST_RC=0
if command -v flock >/dev/null 2>&1; then
  flock -w 150 "$STATE/vitest.lock" env CATALOG_ONLY="$KEY" bash -c '
    if command -v timeout >/dev/null 2>&1; then timeout 400 "$@"; else "$@"; fi
  ' _ npx vitest run src/__tests__/catalog700.test.ts --maxWorkers=1 > "$TEST_LOG" 2>&1 || TEST_RC=$?
else
  env CATALOG_ONLY="$KEY" run_with_timeout 400 npx vitest run src/__tests__/catalog700.test.ts --maxWorkers=1 > "$TEST_LOG" 2>&1 || TEST_RC=$?
fi

if [ "$TEST_RC" -ne 0 ] && [ ! -s "$TEST_LOG" ]; then
  echo "BUSY: no test slot after 2.5 min (others are testing); wait a minute and run the check again."
  exit "$TEST_RC"
fi
grep -E "✓|×|Tests  " "$TEST_LOG" | sed 's/^ *//' | head -20 || true
if [ "$TEST_RC" -ne 0 ] || grep -q "×" "$TEST_LOG"; then
  echo "== failures (first 60) =="
  grep -E '^\s+\+\s+"|AssertionError|→|FAIL' "$TEST_LOG" | sed 's/^ *//' | head -60 || true
  echo "(full log: $TEST_LOG)"
fi

echo "== running fresh type-check (tsc --noEmit) =="
TSC_LOG="$STATE/tsc-$KEY.txt"
TSC_RC=0
npx tsc --noEmit --pretty false > "$TSC_LOG" 2>&1 || TSC_RC=$?
FILE_ERRORS="$(grep -F "$FILE" "$TSC_LOG" || grep -F "$(basename "$FILE")" "$TSC_LOG" || true)"
if [ -n "$FILE_ERRORS" ]; then
  echo "== type errors in $FILE =="
  printf '%s\n' "$FILE_ERRORS" | head -40
elif [ "$TSC_RC" -ge 124 ] || grep -q "Killed" "$TSC_LOG"; then
  # tsc was killed (out of memory on a loaded machine): its empty log proves nothing about the file.
  echo "== TYPE CHECK DID NOT FINISH (tsc killed, exit $TSC_RC); wait a minute and run the check again =="
  TEST_RC=1
elif [ "$TSC_RC" -ne 0 ]; then
  echo "== no type errors in $FILE (other files reported errors; see $TSC_LOG) =="
else
  echo "== 0 type errors =="
fi
echo "== done =="
if [ "$TEST_RC" -ne 0 ] || [ -n "$FILE_ERRORS" ]; then
  exit 1
fi
