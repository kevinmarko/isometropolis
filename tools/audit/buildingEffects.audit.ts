/**
 * Building-effects audit (not collected by vitest). Places each structure alone next to a small town and prints how much it
 * changes land value, pollution, education, transit, residential lot desirability, city appeal and each mood need.
 *
 * Run:  cp tools/audit/buildingEffects.audit.ts src/__tests__/zzAudit.test.ts
 *       npx vitest run src/__tests__/zzAudit.test.ts --testTimeout=600000 --maxWorkers=1
 *       rm src/__tests__/zzAudit.test.ts
 * Output: the TSV path at the bottom (change it to somewhere writable). ~40 s.
 * Ignore the constant -4 in the education column: it is a baseline artefact, not an effect.
 */
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { computeHappiness, invalidateHappinessCache } from '../sim/happiness.ts';
import { invalidateDesirabilityCache, computeDesirability } from '../sim/desirability.ts';
import { computeCityAttractiveness } from '../sim/civAi.ts';
import type { StructureType } from '../types.ts';

function flat(seed: number): WorldState {
  const w = new WorldState('living_pantheon', seed);
  const civ = w.getChosenCiv();
  civ.autoBuild = false; civ.era = 6;
  for (let y = 20; y < 90; y++) for (let x = 20; x < 90; x++) {
    const t = w.tiles[y][x]; t.elevation = 1; t.terrain = 'grass'; t.moisture = 75; t.fertility = 50; t.structure = 'none'; t.zone = 'none';
    t.zoneDensity = 1; t.multiTileOrigin = null; t.multiTileSize = null; t.ownerCivId = civ.id; t.historic = false; t.buildProgress = 0;
  }
  for (let y = 44; y < 54; y++) for (let x = 40; x < 50; x++) { const t = w.tiles[y][x]; t.structure = 'house'; t.buildProgress = 100; t.level = 1; t.powered = true; t.watered = true; t.roadConnected = true; }
  civ.population = 300; civ.residents = 300; civ.housingCap = 320;
  return w;
}
const snap = (w: WorldState) => {
  invalidateHappinessCache(); invalidateDesirabilityCache();
  const c = w.getChosenCiv();
  evaluateCitySystems(w as any, c as any);
  const lv: number[] = []; const po: number[] = []; const ed: number[] = []; const tr: number[] = [];
  for (let y = 30; y < 70; y++) for (let x = 30; x < 70; x++) { const t = w.tiles[y][x]; lv.push(t.landValue ?? 0); po.push(t.pollution ?? 0); ed.push(t.educationAccess ?? 0); tr.push(t.transitCoverage ?? 0); }
  const h = computeHappiness(w, c); const need: Record<string, number> = {}; for (const n of h.needs) need[n.id] = n.score;
  const lot = w.tiles[40][45]; lot.zone = 'residential';
  const des = computeDesirability(w, lot, 'residential').score;
  let app = NaN; try { app = computeCityAttractiveness(w, c).score; } catch {}
  return { lv, po, ed, tr, need, des, app };
};
it('audit', () => {
  const base = snap(flat(4242));
  const rows: string[] = [];
  const names = Object.keys(STRUCTURE_DEFS) as StructureType[];
  for (const st of names) {
    if (['none','road','bridge'].includes(st)) continue;
    const w = flat(4242);
    const t = w.tiles[48][56]; t.structure = st; t.buildProgress = 100; t.level = 1; t.powered = true; t.watered = true; t.roadConnected = true; t.ownerCivId = w.getChosenCiv().id;
    let s; try { s = snap(w); } catch (e) { rows.push(`${st}\tERR`); continue; }
    const mx = (a: number[], b: number[]) => { let best = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; if (Math.abs(d) > Math.abs(best)) best = d; } return best; };
    const needD = Object.entries(s.need).filter(([k, v]) => Math.abs(v - base.need[k]) >= 1).map(([k, v]) => `${k}${v - base.need[k] > 0 ? '+' : ''}${(v - base.need[k]).toFixed(0)}`).join(',');
    rows.push([st, STRUCTURE_DEFS[st].label, mx(s.lv, base.lv), mx(s.po, base.po), mx(s.ed, base.ed), mx(s.tr, base.tr), s.des - base.des, (s.app - base.app) || 0, needD].join('\t'));
  }
  writeFileSync('/tmp/building-effects-audit.tsv', 'struct\tcat\tdLV\tdPoll\tdEdu\tdTransit\tdLotDes\tdAppeal\tmood\n' + rows.join('\n'));
}, 600000);
