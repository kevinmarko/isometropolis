#!/usr/bin/env bash
# Usage: sheets.sh day|night  -> renders contact sheets for every catalog700 group into $OUT/<mode>/<group>/
set -u
MODE=${1:-day}
OUT=${OUT:-/tmp/claude-0/s/576287958283/scratchpad/sheets}
export PLAYWRIGHT_PATH=/opt/npm-tools/node_modules/playwright
cd "$(dirname "$0")/../.."
NIGHT=""; [ "$MODE" = night ] && NIGHT="--night"
while read -r group file; do
  node tools/designSheet.mjs --files "$file" --size 2x2 $NIGHT --out "$OUT/$MODE/$group" > "$OUT/$MODE-$group.log" 2>&1 \
    && echo "ok $group" || echo "FAIL $group"
done <<'LIST'
hongKong world/hongKongBuildings
chicago world/chicagoBuildings
gulf world/gulfBuildings
latinColonial world/latinColonialBuildings
dutch world/dutchBuildings
ottoman world/ottomanBuildings
resHouses catalog/resHouses
resTownhouses catalog/resTownhouses
resVillas catalog/resVillas
resApartments catalog/resApartments
comShopsFood catalog/comShopsFood
comRetailBanks catalog/comRetailBanks
comOffices catalog/comOffices
indHeavy catalog/indHeavy
indLogistics catalog/indLogistics
civicServices catalog/civicServices
civicCultureTransit catalog/civicCultureTransit
rwHomes realWorld/globalHomes
rwCommerce realWorld/globalCommerce
rwCivic realWorld/globalCivic
LIST
echo ALLDONE
