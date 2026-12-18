#!/usr/bin/env bash
# Real-world catalogs register under one source name ("realWorld"), so select their designs by id.
# Usage: sheetsRealWorld.sh day|night   (needs the id lists in $S/ids_<file>.txt, comma separated)
set -u
MODE=${1:-day}
S=${S:-/tmp/claude-0/s/576287958283/scratchpad}
export PLAYWRIGHT_PATH=/opt/npm-tools/node_modules/playwright
cd "$(dirname "$0")/../.."
NIGHT=""; [ "$MODE" = night ] && NIGHT="--night"
for pair in rwHomes:globalHomes rwCommerce:globalCommerce rwCivic:globalCivic; do
  group=${pair%%:*}; file=${pair##*:}
  node tools/designSheet.mjs --files realWorld --filter "$(cat $S/ids_$file.txt)" --size 2x2 $NIGHT --out "$S/sheets/$MODE/$group" > "$S/sheets/$MODE-$group.log" 2>&1 \
    && echo "ok $group" || echo "FAIL $group"
done
echo ALLDONE
