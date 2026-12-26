/**
 * City Hall > City Budget panel (feat-budget-emergency): the three sector tax sliders, the six service funding
 * sliders, the projected month (income and expenses) and the Megaproject Bonds. Every slider has a plain-language
 * "what this does" line, and the consequences of the current funding are listed as sentences ("Parks are dry because
 * funding is 40%").
 *
 * The rules live in sim/budget.ts, sim/budgetSystem.ts and sim/finance.ts; this file only draws and forwards input.
 * Wiring is two calls from modals.ts: `bindBudgetPanel` once, `renderBudgetPanel` from renderCityHall. A slider being
 * dragged is never redrawn under the pointer: the panel re-renders on `change`, and skips a render while one of its
 * sliders has focus.
 *
 * [review-fix] City Hall has one budget place now (the old flat tax slider and old department sliders are gone from
 * index.html). Layout: the month summary first and always visible, then Taxes and Service funding as folds (closed
 * until opened; the open state survives a redraw), then the "Loans and bonds" fold in index.html, whose Megaproject
 * rows this file draws (the older bonds are drawn by modals.ts into the same fold). Every bond button shows the
 * credit rating and debt the city would have after the loan, and is disabled up front when the loan would push the
 * rating below the Megaproject floor.
 */
import './reviewFixes.css';
import type { WorldState } from '../sim/engine.ts';
import type { CreditRating, Civilization, MegaprojectBondProjectId, ServiceFundingId, TaxPolicy } from '../types.ts';
import {
  FUNDING_MAX_PCT,
  FUNDING_MIN_PCT,
  FUNDING_STEP_PCT,
  SERVICE_FUNDING_DEFS,
  TAX_RATE_MAX,
  TAX_RATE_MIN,
  fundingSliderLine,
  taxGrowthMult,
  taxHappinessDelta,
  taxExtraBuildShare, // [review-fix] E3
  playerStoneMineCap, // [review-fix] T
  taxBusinessOnlyCut, // [review-fix] T
  taxSectorExtraCopies, // [review-fix] E4
  taxHousingTurnShare,
  taxSliderLine,
} from '../sim/budget.ts';
import { SHOP_MULT_MAX, marketRamp, shopIncomeMult, usesCityMarket } from '../sim/cityMarket.ts';
import {
  MEGAPROJECT_BOND_PROJECTS,
  MEGAPROJECT_BOND_PROJECT_IDS,
  MEGAPROJECT_CREDIT_FLOOR,
  computeCreditRating,
  getTotalBondDebt,
  issueBond,
  issueMegaprojectBond,
  meetsCreditFloor,
  quoteMegaprojectBond,
} from '../sim/finance.ts';
import { describeCalendarSpan } from '../sim/calendar.ts';
import { normalizeTaxPolicy } from '../sim/macroFinance.ts';
import { getLatestCitySystemsReport } from '../sim/citySystems.ts';
import type { CitySystemsReport } from '../sim/citySystems.ts';

export interface BudgetPanelDeps {
  getState: () => WorldState;
  /** Called after the player changed something: re-render City Hall and announce `message`. */
  onChanged: (message: string, good: boolean) => void;
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

const TAX_FIELDS: ReadonlyArray<{ field: keyof TaxPolicy; sector: 'residential' | 'commercial' | 'industrial'; label: string }> = [
  { field: 'residentialTaxPct', sector: 'residential', label: '🏠 Residential' },
  { field: 'commercialTaxPct', sector: 'commercial', label: '🏪 Commercial' },
  { field: 'industrialTaxPct', sector: 'industrial', label: '🏭 Industrial' },
];

function signed(n: number): string {
  return `${n >= 0 ? '+' : '−'}${Math.abs(Math.round(n))}`;
}

const RATING_RANK: Record<CreditRating, number> = { Junk: 0, BBB: 1, A: 2, AA: 3, AAA: 4 };

type FinanceCtx = Parameters<typeof issueBond>[0];

/** A throwaway context whose chosen civ is a copy, so the sim's own bond functions can be run without side effects. */
function previewCtx(state: WorldState, civ: Civilization): { ctx: FinanceCtx; copy: Civilization } {
  const copy: Civilization = { ...civ, bonds: (civ.bonds ?? []).map((b) => ({ ...b })) };
  const ctx = {
    chosenCivId: copy.id,
    paceYear: state.paceYear,
    macroCycle: state.macroCycle,
    getCiv: () => copy,
    nextId: () => 0,
    addChronicle: () => undefined,
  } as unknown as FinanceCtx;
  return { ctx, copy };
}

/**
 * [review-fix] The credit rating the city would have right after taking an ordinary bond tier, found by running the
 * sim's own `issueBond` on a copy of the civ (so the preview cannot drift from the real rule). Null when the sim
 * would refuse the bond.
 */
export function ratingAfterBondTier(
  state: WorldState,
  civ: Civilization,
  sys: CitySystemsReport | undefined,
  tier: Parameters<typeof issueBond>[1]
): CreditRating | null {
  const { ctx, copy } = previewCtx(state, civ);
  const res = issueBond(ctx, tier, sys);
  return res.ok ? computeCreditRating(copy, sys) : null;
}

/**
 * [review-fix] The credit rating the city would have right after a Megaproject Bond. When the sim would issue it, this
 * runs `issueMegaprojectBond` on a copy of the civ; when the sim would refuse it (so the real function does nothing),
 * the loan is added to the copy by hand from the quote so the player still sees where the rating would land.
 */
export function ratingAfterMegaproject(
  state: WorldState,
  civ: Civilization,
  sys: CitySystemsReport | undefined,
  id: MegaprojectBondProjectId,
  q: ReturnType<typeof quoteMegaprojectBond>
): CreditRating {
  const { ctx, copy } = previewCtx(state, civ);
  if (q.ok && issueMegaprojectBond(ctx, id, sys).ok) return computeCreditRating(copy, sys);
  const p = MEGAPROJECT_BOND_PROJECTS[id];
  copy.gold += p.principal - (q.feeGold ?? 0);
  copy.bonds = [
    ...(copy.bonds ?? []),
    {
      id: 'preview',
      tier: 'grand_megaproject',
      label: p.label,
      principal: p.principal,
      remainingTicks: p.totalTicks,
      totalTicks: p.totalTicks,
      paymentPerTick: q.paymentPerTick,
      interestRatePct: q.ratePct,
    },
  ];
  return computeCreditRating(copy, sys);
}

/** "Rating after: A" (or "AAA to Junk" when it drops), as a small inline line for a bond button. */
export function ratingAfterText(now: CreditRating, after: CreditRating): string {
  return now === after ? `Rating after: ${after}` : `Rating after: ${after} (now ${now})`;
}

/** True when `after` is a lower rating than `now`. */
export function ratingDrops(now: CreditRating, after: CreditRating): boolean {
  return RATING_RANK[after] < RATING_RANK[now];
}

/** Names of the funding lines running below 100% ("Parks and Police"), for the savings line. */
function underfundedNames(lines: ReadonlyArray<{ id: ServiceFundingId; pct: number }>): string {
  const names = lines.filter((l) => l.pct < 100).map((l) => SERVICE_FUNDING_DEFS[l.id].label);
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

interface FoldOpts {
  open?: ReadonlySet<string>;
}

function fold(id: string, title: string, summary: string, body: string, opts?: FoldOpts): string {
  return `
    <details class="budget-fold" data-fold="${id}"${opts?.open?.has(id) ? ' open' : ''}>
      <summary><span class="budget-fold-title">${esc(title)}</span> <span class="budget-fold-sum insp-k">${esc(summary)}</span></summary>
      <div class="budget-fold-body">${body}</div>
    </details>`;
}

/** Inner HTML of the always-visible month summary. */
function summaryHtml(state: WorldState): string {
  const civ = state.getChosenCiv();
  const proj = state.budgetProjection(civ.id);
  if (!proj) return '<p class="city-subhint">No city to budget for.</p>';
  const under = underfundedNames(proj.lines);
  const rows: string[] = [];
  rows.push(
    `<div class="budget-line"><span>Tax income</span><strong>${signed(proj.taxPerMonth)} gold</strong></div>`
  );
  const line = (label: string, gold: number, cls = ''): void => {
    if (gold !== 0) rows.push(`<div class="budget-line${cls}"><span>${label}</span><strong>${signed(gold)} gold</strong></div>`);
  };
  line('Shops, offices, factories and other income', proj.otherIncomePerMonth);
  line('Boats, buses and trucks', proj.unitTripsPerMonth);
  line('Surplus food sold', proj.marketSalesPerMonth);
  line('Running buildings', -proj.buildingsPerMonth);
  line('Keeping up roads', -proj.roadsPerMonth);
  line('Materials and food bought', -proj.marketBuysPerMonth);
  line(
    `Services${under ? ` <em>(${esc(under)} below 100%)</em>` : ''}`,
    -proj.fundingPerMonth,
    under ? ' budget-line--warn' : ''
  );
  line('Power & waste plants', -proj.utilityFuelPerMonth);
  if (proj.upkeepPerMonth !== 0) {
    rows.push(
      `<div class="budget-line"><span>Ordinances &amp; departments</span><strong>${signed(-proj.upkeepPerMonth)} gold</strong></div>`
    );
  }
  if (proj.bondsPerMonth !== 0) {
    rows.push(
      `<div class="budget-line"><span>Bond payments</span><strong>${signed(-proj.bondsPerMonth)} gold</strong></div>`
    );
  }
  rows.push(
    `<div class="budget-line budget-line--net"><span>Left after these costs</span><strong style="color:${proj.netPerMonth >= 0 ? '#86efac' : '#fca5a5'}">${signed(proj.netPerMonth)} gold</strong></div>`
  );
  return `
    <div class="regional-card budget-summary">
      <strong>City budget (month)</strong>
      <span class="insp-k">Income and costs over one game month (the top bar's per-tick figures times ${proj.ticksPerMonth}).</span>
      <div class="budget-lines">${rows.join('')}</div>
      <div class="insp-k budget-footnote">${state.infiniteMana ? 'Infinite Mana is on, so running costs are not charged and shop and trade income is not listed.' : 'Running costs start small and reach their full amount over the first year.'} Boats, buses, trucks, and the fuel or upkeep of gas, nuclear and waste-burning plants are included above.</div>
      ${
        proj.notes.length > 0
          ? `<ul class="budget-notes">${proj.notes.map((n) => `<li class="insp-k">${esc(n)}</li>`).join('')}</ul>`
          : ''
      }
    </div>`;
}

function taxesHtml(state: WorldState, opts?: FoldOpts): string {
  const civ = state.getChosenCiv();
  const proj = state.budgetProjection(civ.id);
  const policy = normalizeTaxPolicy(civ.taxPolicy, civ.taxRate ?? 9);
  const taxCap =
    civ.concessionTaxCap && civ.concessionTaxCap.remainingTicks > 0 ? civ.concessionTaxCap : null;
  const maxSliderRate = taxCap ? Math.min(TAX_RATE_MAX, taxCap.maxRate) : TAX_RATE_MAX;
  const mood = Math.round(taxHappinessDelta(policy));
  const taxRows = TAX_FIELDS.map(({ field, sector, label }) => {
    const v = Math.min(maxSliderRate, policy[field]);
    return `
      <div class="budget-row">
        <label style="display:flex;align-items:center;gap:8px;">
          <span style="min-width:120px;">${label}</span>
          <input type="range" min="${TAX_RATE_MIN}" max="${maxSliderRate}" step="1" value="${v}" data-budget-tax="${field}" aria-label="${esc(label)} tax rate" />
          <output data-budget-out="${field}"><strong>${v}%</strong></output>
        </label>
        <div class="insp-k" data-budget-line="${field}">${esc(taxSliderLine(sector, v))}</div>
      </div>`;
  }).join('');
  const taxCapNotice = taxCap
    ? `<div class="insp-k" style="color:#fbbf24;">🤝 Coalition concession caps tax rates at ≤${taxCap.maxRate}% (${taxCap.remainingTicks} ticks left).</div>`
    : '';
  const moodText =
    mood > 0
      ? `Residents like these rates (+${mood} on Homes &amp; rent).`
      : mood < 0
        ? `Residents feel these rates (${mood} on Homes &amp; rent).`
        : 'Residents do not mind these rates.';
  // [review-fix] E2: say what the rates do to growth (budget.ts taxGrowthMult, taxHousingTurnShare).
  const growthPct = Math.round(taxGrowthMult(policy) * 100);
  const turnPct = Math.round(taxHousingTurnShare(policy) * 100);
  // [review-fix] E3: and what low rates add (budget.ts taxExtraBuildShare, taxExtraMines)
  const extraPct = Math.round(taxExtraBuildShare(policy) * 100);
  // [review-fix] T: every rate keeps 2 mines while stone is short; only the extra ones are a low-tax effect
  const mineCap = playerStoneMineCap(policy);
  // [review-fix] E4: a cut on shops or factories also lets auto-build add more of them (budget.ts taxSectorExtraCopies)
  const moreOf = [
    taxSectorExtraCopies(policy, 'commercial') > 0 ? 'shops' : '',
    taxSectorExtraCopies(policy, 'industrial') > 0 ? 'factories' : '',
  ].filter(Boolean);
  const lowParts = [
    moreOf.length ? `adds a few more ${moreOf.join(' and ')}` : '',
    mineCap > 2 ? `keeps up to ${mineCap} mines going when stone runs short` : '',
    extraPct > 0 ? `on ${extraPct}% of its turns lets a new home leave room for one more building` : '',
  ].filter(Boolean);
  const lowTaxText = lowParts.length ? ` With taxes this low, auto-build ${lowParts.join('; ')}.` : '';
  // [review-fix] T: a cut on shops or factories alone does not grow the city (measured; budget.ts taxBusinessOnlyCut)
  const businessText = taxBusinessOnlyCut(policy)
    ? ' Lower shop and factory taxes help businesses and the Jobs need, but they do not bring more people: people need homes. Lower the homes rate to grow faster.'
    : '';
  const growthText =
    growthPct === 100 && turnPct === 100
      ? 'Newcomers move in at the usual speed. Higher taxes bring more gold but slow growth.'
      : `Newcomers move in at ${growthPct}% of the usual speed${turnPct < 100 ? `, and auto-build adds new homes on only ${turnPct}% of its turns` : ''}.${lowTaxText}${businessText} Higher taxes bring more gold but slow growth.`;
  // [/review-fix]
  const body = `
      <div class="insp-k">Yield now: about ${Math.round(proj?.taxPerMonth ?? 0)} gold a month. ${moodText}</div>
      ${taxCapNotice}
      <div class="insp-k" data-budget-growth>${esc(growthText)}</div>
      <div class="insp-k budget-footnote">"Demand" is the R, C and I bars in the side panel: +10 makes that kind of building appear sooner, −10 makes it slower.</div>
      ${taxRows}`;
  const summary = `Homes ${policy.residentialTaxPct}% · Shops ${policy.commercialTaxPct}% · Factories ${policy.industrialTaxPct}%`;
  return fold('taxes', 'Taxes', summary, body, opts);
}

function fundingHtml(state: WorldState, opts?: FoldOpts): string {
  const proj = state.budgetProjection(state.getChosenCiv().id);
  if (!proj) return '';
  const fundRows = proj.lines
    .map((l) => {
      const def = SERVICE_FUNDING_DEFS[l.id];
      const unit = l.id === 'transit' ? (l.buildings === 1 ? 'line' : 'lines') : l.buildings === 1 ? 'building' : 'buildings';
      return `
      <div class="budget-row">
        <label style="display:flex;align-items:center;gap:8px;">
          <span style="min-width:120px;">${def.icon} ${esc(def.label)}</span>
          <input type="range" min="${FUNDING_MIN_PCT}" max="${FUNDING_MAX_PCT}" step="${FUNDING_STEP_PCT}" value="${l.pct}" data-budget-fund="${l.id}" aria-label="${esc(def.label)} funding" />
          <output data-budget-out="${l.id}"><strong>${l.pct}%</strong></output>
          <span class="insp-k">${l.buildings} ${unit} · ${l.costPerMonth} gold/month</span>
        </label>
        <div class="insp-k" data-budget-line="${l.id}">${esc(fundingSliderLine(l.id, l.pct))} ${esc(def.what)}</div>
      </div>`;
    })
    .join('');
  const off = proj.lines.filter((l) => l.pct !== 100);
  const summary =
    off.length === 0
      ? 'all six services at 100%'
      : off.map((l) => `${SERVICE_FUNDING_DEFS[l.id].label} ${l.pct}%`).join(' · ');
  const body = `
      <div class="insp-k">100% is the normal level. Below 50% problems show up; each line says what the setting does.</div>
      ${fundRows}`;
  return fold('funding', 'Service funding', summary, body, opts);
}

/** Work, customers and trade: why the city earns what it does, and the switch for buying materials. */
function tradeHtml(state: WorldState, opts?: FoldOpts): string {
  const civ = state.getChosenCiv();
  const m = civ.cityMarket;
  if (!m || !usesCityMarket(state, civ)) return '';
  const ramp = marketRamp(state, civ);
  const paid = Math.round((1 - ramp * (1 - shopIncomeMult(m.spending, m.shopCapacity))) * 100);
  const later = Math.round(shopIncomeMult(m.spending, m.shopCapacity) * 100);
  const crowd = m.shopCapacity <= 0 ? Infinity : m.spending / m.shopCapacity;
  const shops =
    m.shopCapacity <= 0
      ? 'People have money to spend but there are no shops. Zone Commercial land or build a Market.'
      : crowd >= SHOP_MULT_MAX
        ? 'Shops are packed. There are customers for more of them.'
        : crowd >= 0.9
          ? 'There are about enough shops for the customers.'
          : `There are more shops than customers, and each earns about ${paid}% of its normal takings${paid > later ? `, on the way down to ${later}%` : ''}. Bring in residents, jobs or visitors before adding more.`;
  const work =
    m.employedPct >= 90
      ? `${m.employedPct}% of workers have a job, so people pay full taxes and spend freely.`
      : `Only ${m.employedPct}% of workers have a job. People without work pay less tax and spend less: add shops, offices or factories.`;
  const b = m.bought;
  const amounts = (['wood', 'stone', 'food'] as const).filter((k) => b[k] >= 0.05).map((k) => `${b[k].toFixed(1)} ${k}`);
  const buying = !m.buys
    ? 'Buying is off. Building waits until the city has gathered enough wood and stone itself.'
    : amounts.length > 0
      ? `Bought last tick: ${amounts.join(', ')}.`
      : 'Nothing bought last tick.';
  const spoiled =
    m.foodSpoiled >= 1 ? ` ${Math.round(m.foodSpoiled)} food a tick is spoiling because the stores are full: more granaries keep more.` : '';
  const body = `
      ${ramp < 1 ? `<div class="insp-k">Jobs and customers count for more and more over the city's first year of these rules: ${Math.round(ramp * 100)}% so far.</div>` : ''}
      <div class="insp-k"><strong>Work:</strong> ${esc(work)}</div>
      <div class="insp-k"><strong>Shops:</strong> ${esc(shops)}</div>
      <label class="insp-k" style="display:flex;align-items:center;gap:8px;margin-top:6px;">
        <input type="checkbox" data-budget-buy ${m.buys ? 'checked' : ''} /> Buy wood, stone and food when the city runs short
      </label>
      <div class="insp-k">${esc(buying + spoiled)} It never spends the last of the gold, and pays half as much again without a road, rail or sea link to the map edge.</div>`;
  return fold('trade', 'Work, shops and trade', `${m.employedPct}% in work · buying ${m.buys ? 'on' : 'off'}`, body, opts);
}

/** Inner HTML of the panel for the current state (exported for tests). `open` names the folds to draw open. */
export function budgetPanelHtml(state: WorldState, open?: ReadonlySet<string>): string {
  const civ = state.getChosenCiv();
  if (!state.budgetProjection(civ.id)) return '<p class="city-subhint">No city to budget for.</p>';
  const opts: FoldOpts = { open };
  return summaryHtml(state) + taxesHtml(state, opts) + tradeHtml(state, opts) + fundingHtml(state, opts);
}

/** The Megaproject Bond rows (exported for tests). They sit inside the "Loans and bonds" fold. */
export function megaprojectBondsHtml(state: WorldState): string {
  const civ = state.getChosenCiv();
  const sys = getLatestCitySystemsReport(state, civ.id);
  const proj = state.budgetProjection(civ.id);
  const perMonth = proj?.ticksPerMonth ?? 8;
  const rows = MEGAPROJECT_BOND_PROJECT_IDS.map((id) => {
    const p = MEGAPROJECT_BOND_PROJECTS[id];
    const q = quoteMegaprojectBond(state, civ, id, sys);
    const after = ratingAfterMegaproject(state, civ, sys, id, q);
    const drops = ratingDrops(q.rating, after);
    const belowFloor = q.ok && !meetsCreditFloor(after);
    const blocked = !q.ok || belowFloor;
    const reason = !q.ok
      ? (q.reason ?? '')
      : belowFloor
        ? `This loan would drop the credit rating from ${q.rating} to ${after}, below the ${MEGAPROJECT_CREDIT_FLOOR} that Megaproject Bonds need. Pay down debt or build up the reserve fund first.`
        : '';
    const term = describeCalendarSpan(p.totalTicks, state.paceYearTicks);
    const perMonthPay = Math.round(q.paymentPerTick * perMonth);
    const previewCls = belowFloor ? ' bond-preview--bad' : drops ? ' bond-preview--drop' : '';
    return `
      <div class="regional-card budget-bond">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong>${esc(p.label)}</strong>
          <button type="button" class="secondary-btn bond-btn" data-megabond="${id}" ${blocked ? 'disabled' : ''} title="${esc(blocked ? reason : `Borrow ${p.principal} gold for ${p.builds}`)}">
            <span class="bond-btn-main">🏗️ Borrow ${p.principal} gold (${q.ratePct}% interest over ${esc(term)})</span>
            <span class="bond-preview${previewCls}">${esc(ratingAfterText(q.rating, after))} · Debt after: ${q.debtAfter} of ${q.debtCap} allowed</span>
          </button>
        </div>
        <div class="insp-k">For ${esc(p.builds)}. You receive ${p.principal - (q.feeGold ?? 0)} gold after a ${q.feeGold ?? 0} gold fee, then repay about ${perMonthPay} gold a month for ${esc(term)}.</div>
        ${blocked ? `<div class="insp-k budget-bond-reason">${esc(reason)}</div>` : ''}
      </div>`;
  }).join('');
  return `
    <div class="insp-k">Megaproject Bonds: large, long loans for the city's biggest projects. They need a credit rating of ${MEGAPROJECT_CREDIT_FLOOR} or better (now ${esc(computeCreditRating(civ, sys))}) and debt under the limit. Each button shows the rating and debt you would have after borrowing.</div>
    ${rows}`;
}

/** Short line for the Loans and bonds fold title: bond count, debt and rating. */
export function loansSummaryText(state: WorldState): string {
  const civ = state.getChosenCiv();
  const sys = getLatestCitySystemsReport(state, civ.id);
  const n = (civ.bonds ?? []).length;
  const rating = civ.creditRating ?? computeCreditRating(civ, sys);
  return `${n} bond${n === 1 ? '' : 's'} · debt ${getTotalBondDebt(civ)} gold · rating ${rating}`;
}

/** Fold open state (by `data-fold`) read off a host before it is redrawn. */
function readOpenFolds(host: HTMLElement): Set<string> {
  const out = new Set<string>();
  host.querySelectorAll<HTMLElement>('details[data-fold]').forEach((d) => {
    if (d.hasAttribute('open') && d.dataset.fold) out.add(d.dataset.fold);
  });
  return out;
}

/**
 * Redraws the panel, unless the player is dragging one of its sliders. `loansFold` is the static "Loans and bonds"
 * <details> in index.html: its [data-budget-bonds] child gets the Megaproject rows and [data-loans-summary] its line.
 */
export function renderBudgetPanel(host: HTMLElement | null, state: WorldState, loansFold?: HTMLElement | null): void {
  if (!host) return;
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (active && host.contains(active) && (active as HTMLInputElement).type === 'range') return;
  host.innerHTML = budgetPanelHtml(state, readOpenFolds(host));
  if (loansFold) {
    const bondsEl = loansFold.querySelector<HTMLElement>('[data-budget-bonds]');
    if (bondsEl) bondsEl.innerHTML = megaprojectBondsHtml(state);
    const sumEl = loansFold.querySelector<HTMLElement>('[data-loans-summary]');
    if (sumEl) sumEl.textContent = loansSummaryText(state);
  }
}

/** Wires the panel's sliders and buttons once (event delegation on the host and the loans fold). */
export function bindBudgetPanel(host: HTMLElement | null, deps: BudgetPanelDeps, loansFold?: HTMLElement | null): void {
  if (!host) return;
  host.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement | null;
    if (!el || el.type !== 'range') return;
    const key = el.dataset.budgetTax ?? el.dataset.budgetFund;
    if (!key) return;
    const out = host.querySelector(`[data-budget-out="${key}"]`);
    if (out) out.innerHTML = `<strong>${Number(el.value)}%</strong>`;
    const line = host.querySelector(`[data-budget-line="${key}"]`);
    if (line) {
      const v = Number(el.value);
      if (el.dataset.budgetFund) {
        const id = el.dataset.budgetFund as ServiceFundingId;
        line.textContent = `${fundingSliderLine(id, v)} ${SERVICE_FUNDING_DEFS[id].what}`;
      } else {
        const f = TAX_FIELDS.find((t) => t.field === el.dataset.budgetTax);
        if (f) line.textContent = taxSliderLine(f.sector, v);
      }
    }
  });
  host.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement | null;
    if (el?.type === 'checkbox' && el.dataset.budgetBuy !== undefined) {
      const on = deps.getState().setMarketBuying(el.checked);
      deps.onChanged(on ? 'The city buys wood, stone and food it is short of.' : 'The city no longer buys materials or food.', true);
      return;
    }
    if (!el || el.type !== 'range') return;
    const state = deps.getState();
    const refocusSlider = (selector: string): void => {
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      if (!active || !el.isConnected || active !== el) {
        const next = host.querySelector<HTMLInputElement>(selector);
        next?.focus?.();
      }
    };
    if (el.dataset.budgetTax) {
      const field = el.dataset.budgetTax as keyof TaxPolicy;
      const p = state.setTaxPolicy({ [field]: Number(el.value) });
      deps.onChanged(
        `Taxes set: homes ${p.residentialTaxPct}%, shops and offices ${p.commercialTaxPct}%, factories ${p.industrialTaxPct}%.`,
        true
      );
      refocusSlider(`input[type="range"][data-budget-tax="${el.dataset.budgetTax}"]`);
    } else if (el.dataset.budgetFund) {
      const id = el.dataset.budgetFund as ServiceFundingId;
      const v = state.setServiceFunding(id, Number(el.value));
      deps.onChanged(`${SERVICE_FUNDING_DEFS[id].label} funding set to ${v}%.`, true);
      refocusSlider(`input[type="range"][data-budget-fund="${el.dataset.budgetFund}"]`);
    }
  });
  const onClick = (e: Event): void => {
    const target = e.target as HTMLElement | null;
    if (!target || typeof target.closest !== 'function') return;
    const btn = target.closest<HTMLButtonElement>('button[data-megabond]');
    if (!btn?.dataset.megabond || btn.disabled) return;
    const id = btn.dataset.megabond as MegaprojectBondProjectId;
    const st = deps.getState();
    const civ = st.getChosenCiv();
    const quote = quoteMegaprojectBond(st, civ, id, getLatestCitySystemsReport(st, civ.id));
    const res = st.issueMegaprojectBond(id);
    const netGold = MEGAPROJECT_BOND_PROJECTS[id].principal - (quote.feeGold ?? 0);
    deps.onChanged(
      res.ok ? `Issued ${MEGAPROJECT_BOND_PROJECTS[id].label} (+${netGold} gold after fee).` : (res.reason ?? 'Bond refused.'),
      res.ok
    );
  };
  host.addEventListener('click', onClick);
  loansFold?.addEventListener('click', onClick);
}
