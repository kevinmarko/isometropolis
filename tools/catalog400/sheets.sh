#!/usr/bin/env bash
# Usage: tools/catalog400/sheets.sh day|night [group...]  -> contact sheets in ${OUT:-/tmp/sheets}/<mode>/<group>/
set -u
MODE=${1:-day}
shift || true
OUT=${OUT:-/tmp/sheets}
cd "$(dirname "$0")/../.."
mkdir -p "$OUT/$MODE"
while read -r group file size; do
  if [ "$#" -gt 0 ] && [[ " $* " != *" $group "* ]]; then continue; fi
  opts=(--files "$file" --out "$OUT/$MODE/$group")
  [ "$size" != - ] && opts+=(--size "$size")
  [ "$MODE" = night ] && opts+=(--night)
  if flock "$OUT/sheet.lock" node tools/designSheet.mjs "${opts[@]}" < /dev/null > "$OUT/$MODE-$group.log" 2>&1; then echo "ok $group"; else echo "FAIL $group"; fi
done < tools/catalog400/groups.txt
