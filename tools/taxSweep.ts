/**
 * Tax growth sweep: how big does a young city get at a given tax schedule? (Used to measure the low-tax fix; see the
 * "Tax curve" gotcha in docs/plans/HANDOVER_2026-12-12_CITY_SYSTEMS_WAVE.md.) Not a test and not part of the build. Run on the Mac:
 *   npx vite-node tools/taxSweep.ts -- <seeds csv> <schedules csv R/C/I e.g. 4/4/4,9/9/9> [years=4] [out.jsonl]
 * Env: CFG='{"extraBuildPerPoint":0}' overrides TAX_HOUSING_CFG fields; ZLOG=1 logs zoned-lot and mine changes.
 * Solo living_pantheon world (rivals off), player auto-build on, production pace year (96 ticks).
 */
import { appendFileSync } from 'node:fs';
import { WorldState } from '../src/sim/engine.ts';
import { normalizeTaxPolicy, syncEffectiveTaxRate } from '../src/sim/macroFinance.ts';
import { computeEconomyBreakdown, computeCityAttractiveness } from '../src/sim/civAi.ts';
import { getStructureZoneCategory } from '../src/sim/constants.ts';
import { TAX_HOUSING_CFG } from '../src/sim/budget.ts';
if (process.env.CFG) Object.assign(TAX_HOUSING_CFG, JSON.parse(process.env.CFG));
console.log('cfg', JSON.stringify(TAX_HOUSING_CFG));

const args = process.argv.slice(2).filter((a) => a !== '--');
const seeds = (args[0] ?? '2026').split(',').map(Number);
const scheds = (args[1] ?? '4/4/4,9/9/9').split(',');
const years = Number(args[2] ?? 4);
const out = args[3];
const YEAR = 96;

for (const seed of seeds) {
  for (const s of scheds) {
    const t0 = Date.now();
    const w = new WorldState('living_pantheon', seed, false, { rivals: false });
    const p = w.getChosenCiv();
    p.autoBuild = true;
    if (s !== 'none') {
      const [r, c, i] = s.split('/').map(Number);
      p.taxPolicy = normalizeTaxPolicy({ residentialTaxPct: r, commercialTaxPct: c, industrialTaxPct: i, landValueTaxPct: 0 }, 9);
      syncEffectiveTaxRate(p);
    }
    const yearsOut: any[] = [];
    const zl = new Map<number, string>(); const zlog: string[] = [];
    let eraTick: Record<number, number> = {};
    let stoneLow = 0, atCap = 0, ticks = 0, goldMin = Infinity, vacSum = 0;
    for (let y = 1; y <= years; y++) {
      for (let k = 0; k < YEAR; k++) {
        w.stepWorldTick();
        ticks++;
        if (process.env.ZLOG) {
          for (const row of w.tiles) for (const t of row) {
            if (t.ownerCivId !== p.id) continue;
            const isMine = t.structure === 'mine';
            if (!(t.zone && t.zone !== 'none') && !isMine) continue;
            const key = t.y * 1000 + t.x;
            const v = `${t.structure}:${t.level}:${t.zone}`;
            if (zl.get(key) !== v) { zlog.push(`${ticks} (${t.x},${t.y}) ${zl.get(key) ?? '-'} -> ${v} stone=${Math.round(p.stone)}`); zl.set(key, v); }
          }
        }
        if (p.population + 4 >= p.housingCap) atCap++;
        vacSum += p.housingCap - p.population;
        goldMin = Math.min(goldMin, p.gold);
        if (eraTick[p.era] === undefined) eraTick[p.era] = ticks;
        stoneLow += p.stone < 22 ? 1 : 0;
      }
      const counts: Record<string, number> = {};
      const zones: Record<string, number> = { residential: 0, commercial: 0, industrial: 0 };
      const zoneBuilt: Record<string, number> = { residential: 0, commercial: 0, industrial: 0 };
      for (const row of w.tiles) for (const t of row) {
        if (t.ownerCivId !== p.id) continue;
        if (t.zone && t.zone !== 'none') zones[t.zone] = (zones[t.zone] ?? 0) + 1;
        if (t.structure === 'none' || t.structure === 'road' || t.structure === 'ruins') continue;
        if (t.multiTileOrigin && (t.multiTileOrigin.x !== t.x || t.multiTileOrigin.y !== t.y)) continue;
        counts[t.structure] = (counts[t.structure] ?? 0) + 1;
        const cat = getStructureZoneCategory(t.structure);
        if (cat !== 'none' && t.zone && t.zone !== 'none') zoneBuilt[cat] = (zoneBuilt[cat] ?? 0) + 1;
      }
      const econ = computeEconomyBreakdown(w as any, p);
      const att = computeCityAttractiveness(w as any, p, econ);
      const sys = econ.systems as any;
      yearsOut.push({
        y, era: p.era, know: Math.round(p.knowledge), wood: Math.round(p.wood), stone: Math.round(p.stone), eraTick,
        y_pop: undefined, pop: p.population, cap: p.housingCap, gold: Math.round(p.gold), tax: econ.taxGoldPerTick, goldPT: econ.goldPerTick,
        jobs: sys.jobsAvailable, wf: sys.workforce, comJobs: sys.comJobs, indJobs: sys.indJobs, powered: sys.poweredPct,
        attract: att.score, rci: [att.rci.residential, att.rci.commercial, att.rci.industrial],
        pillars: Object.fromEntries(att.pillars.map((q: any) => [q.id ?? q.label, q.score])),
        atCapShare: +(atCap / ticks).toFixed(2), stoneLowShare: +(stoneLow / ticks).toFixed(2), meanVac: +(vacSum / ticks).toFixed(1), goldMin: Math.round(goldMin),
        zones, zoneBuilt, counts,
      });
    }
    if (process.env.ZLOG) console.log(zlog.join('\n'));
    const rec = { seed, sched: s, ms: Date.now() - t0, years: yearsOut };
    const line = JSON.stringify(rec);
    if (out) appendFileSync(out, line + '\n');
    console.log(`seed ${seed} ${s}: ` + yearsOut.map((q) => `${q.pop}/${q.cap}`).join(' ') + ` tax ${yearsOut.at(-1).tax} (${rec.ms} ms)`);
  }
}
