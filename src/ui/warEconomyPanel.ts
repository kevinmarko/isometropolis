import type { Civilization, WarEconomyState } from '../types.ts';
import { ARMORY_SUPPLY_RADIUS, WEARINESS_MAX, WEARINESS_PEACE_PRESSURE_AT } from '../sim/war/warEconomyConfig.ts';
import { wearinessHappinessPenalty } from '../sim/war/warWeariness.ts';

/** Job output below this share of normal gets the "your army takes workers" advice. */
const OUTPUT_ADVICE_BELOW = 0.9;
/** Armory supply below this share gets the "build a supplier" advice. */
const SUPPLY_ADVICE_BELOW = 0.8;

/** The state an old save (no war economy yet) or a civ that never fought behaves like. */
const PEACEFUL_DEFAULT: WarEconomyState = {
  weariness: 0,
  conscripts: 0,
  outputMult: 1,
  armorySupply: 1,
  lossesThisTick: 0,
};

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;
}

function esc(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * True when the civ is at war with anyone. Kept local so this panel does not depend on the sim's war helpers; the
 * lead may swap it for `isCivAtWar` once that lands.
 */
function civAtWar(civ: Pick<Civilization, 'relations'>): boolean {
  return Object.values(civ.relations ?? {}).some((r) => r === 'war');
}

/** Up to three plain-language advice lines, most urgent first. Empty when all is well. */
export function warEconomyAdvice(s: WarEconomyState, atWar: boolean): string[] {
  const out: string[] = [];
  if (atWar && s.weariness >= WEARINESS_PEACE_PRESSURE_AT) {
    out.push('People are tired of war. Accepting the next peace offer would help.');
  }
  if (s.outputMult < OUTPUT_ADVICE_BELOW) {
    const workers = Math.max(0, Math.round(s.conscripts));
    out.push(
      `Your army takes ${workers} workers from shops and factories. Disband idle units or build more housing.`
    );
  }
  if (s.armorySupply < SUPPLY_ADVICE_BELOW) {
    out.push(
      `Some barracks have no supplier nearby. Build a forge, factory or warehouse within ${ARMORY_SUPPLY_RADIUS} tiles of them.`
    );
  }
  return out.slice(0, 3);
}

/** The City Hall "War" card as an HTML string. `s` is undefined on old saves. */
export function renderWarEconomyCard(s: WarEconomyState | undefined, atWar: boolean): string {
  const st = s ?? PEACEFUL_DEFAULT;
  const weariness = Math.round(clamp(st.weariness, 0, WEARINESS_MAX));
  const wearPct = Math.round((weariness / WEARINESS_MAX) * 100);
  const conscripts = Math.round(clamp(st.conscripts, 0, Number.MAX_SAFE_INTEGER));
  const outputPct = Math.round(clamp(st.outputMult, 0, 1) * 100);
  const supplyPct = Math.round(clamp(st.armorySupply, 0, 1) * 100);
  const wearColor =
    weariness >= WEARINESS_PEACE_PRESSURE_AT ? '#f87171' : weariness >= WEARINESS_PEACE_PRESSURE_AT / 2 ? '#fbbf24' : '#4ade80';
  const nowrap = 'white-space:nowrap';
  const status = atWar
    ? `<span style="${nowrap};color:#f87171;font-weight:700">⚔️ At war</span>`
    : `<span style="${nowrap};color:#4ade80;font-weight:700">🕊️ At peace</span>`;
  const advice = warEconomyAdvice(st, atWar);
  const moodCost = wearinessHappinessPenalty(weariness);
  const adviceHtml = advice.length
    ? advice.map((line) => `<div class="insp-k" style="margin-top:2px;">• ${esc(line)}</div>`).join('')
    : moodCost > 0
      ? `<div class="insp-k" style="margin-top:2px;">War weariness is lowering mood by ${moodCost}. It fades once the war ends.</div>`
      : '<div class="insp-k" style="margin-top:2px;">The war effort is not hurting the city.</div>';
  return `<div class="war-economy-card" style="margin-top:6px;">
            <div class="advisor-top">
              <span class="insp-k">War economy</span>
              ${status}
            </div>
            <div class="insp-k" style="display:flex;flex-wrap:wrap;gap:2px 12px;margin:2px 0 4px;">
              <span style="${nowrap}">Workers lost to the army: <strong>${conscripts}</strong></span>
              <span style="${nowrap}">Job output: <strong>${outputPct}%</strong></span>
              <span style="${nowrap}">Armory supply: <strong>${supplyPct}%</strong></span>
            </div>
            <div class="advisor-top">
              <span class="insp-k">Weariness</span>
              <span class="insp-v">${weariness}/100</span>
            </div>
            <div class="victory-bar"><div class="victory-fill" style="width:${wearPct}%;background:${wearColor}"></div></div>
            ${adviceHtml}
          </div>`;
}

/** The War card for one civ: reads its saved war economy and whether it is at war with anyone. */
export function renderCivWarEconomyCard(civ: Pick<Civilization, 'relations' | 'warEconomy'>): string {
  return renderWarEconomyCard(civ.warEconomy, civAtWar(civ));
}
