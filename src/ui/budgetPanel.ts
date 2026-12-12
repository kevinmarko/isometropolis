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
 */
import type { WorldState } from '../sim/engine.ts';
import type { MegaprojectBondProjectId, ServiceFundingId, TaxPolicy } from '../types.ts';
import {
  FUNDING_MAX_PCT,
  FUNDING_MIN_PCT,
  FUNDING_STEP_PCT,
  SERVICE_FUNDING_DEFS,
  TAX_RATE_MAX,
  TAX_RATE_MIN,
  fundingSliderLine,
  taxHappinessDelta,
  taxSliderLine,
} from '../sim/budget.ts';
import { MEGAPROJECT_BOND_PROJECTS, MEGAPROJECT_BOND_PROJECT_IDS, MEGAPROJECT_CREDIT_FLOOR, quoteMegaprojectBond } from '../sim/finance.ts';
import { normalizeTaxPolicy } from '../sim/macroFinance.ts';
import { getLatestCitySystemsReport } from '../sim/citySystems.ts';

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

/** Inner HTML of the panel for the current state (exported for tests). */
export function budgetPanelHtml(state: WorldState): string {
  const civ = state.getChosenCiv();
  const proj = state.budgetProjection(civ.id);
  if (!proj) return '<p class="city-subhint">No city to budget for.</p>';
  const policy = normalizeTaxPolicy(civ.taxPolicy, civ.taxRate ?? 9);
  const mood = Math.round(taxHappinessDelta(policy));
  const sys = getLatestCitySystemsReport(state, civ.id);

  const summary = `
    <div class="regional-card" style="margin-bottom:8px;">
      <strong>Projected month</strong> <span class="insp-k">(one month is ${proj.ticksPerMonth} ticks)</span>
      <div class="insp-k" style="margin-top:4px;display:flex;flex-wrap:wrap;gap:10px;">
        <span>Taxes <strong>${signed(proj.taxPerMonth)} gold</strong></span>
        <span>Service funding <strong>${signed(-proj.fundingPerMonth)} gold</strong></span>
        <span>Ordinances &amp; departments <strong>${signed(-proj.upkeepPerMonth)} gold</strong></span>
        <span>Bond payments <strong>${signed(-proj.bondsPerMonth)} gold</strong></span>
        <span>Net <strong style="color:${proj.netPerMonth >= 0 ? '#86efac' : '#fca5a5'}">${signed(proj.netPerMonth)} gold</strong></span>
      </div>
      <div class="insp-k" style="margin-top:4px;">Shops, trade, tourism and other income come on top of taxes.</div>
      ${
        proj.notes.length > 0
          ? `<ul class="budget-notes" style="margin:6px 0 0 16px;padding:0;">${proj.notes.map((n) => `<li class="insp-k">${esc(n)}</li>`).join('')}</ul>`
          : ''
      }
    </div>`;

  const taxRows = TAX_FIELDS.map(({ field, sector, label }) => {
    const v = policy[field];
    return `
      <div class="budget-row" style="margin-top:6px;">
        <label style="display:flex;align-items:center;gap:8px;">
          <span style="min-width:120px;">${label}</span>
          <input type="range" min="${TAX_RATE_MIN}" max="${TAX_RATE_MAX}" step="1" value="${v}" data-budget-tax="${field}" aria-label="${esc(label)} tax rate" />
          <output data-budget-out="${field}"><strong>${v}%</strong></output>
        </label>
        <div class="insp-k" data-budget-line="${field}">${esc(taxSliderLine(sector, v))}</div>
      </div>`;
  }).join('');
  const taxes = `
    <div class="regional-card" style="margin-bottom:8px;">
      <strong>Taxes</strong> <span class="insp-k">Yield now: ${(sys?.taxGoldPerTick ?? 0).toFixed(1)} gold a tick.
      ${mood > 0 ? `Residents like these rates (+${mood} on Homes &amp; rent).` : mood < 0 ? `Residents feel these rates (${mood} on Homes &amp; rent).` : 'Residents do not mind these rates.'}</span>
      ${taxRows}
    </div>`;

  const fundRows = proj.lines
    .map((l) => {
      const def = SERVICE_FUNDING_DEFS[l.id];
      const unit = l.id === 'transit' ? (l.buildings === 1 ? 'line' : 'lines') : l.buildings === 1 ? 'building' : 'buildings';
      return `
      <div class="budget-row" style="margin-top:6px;">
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
  const funding = `
    <div class="regional-card" style="margin-bottom:8px;">
      <strong>Service funding</strong> <span class="insp-k">100% is normal. Below 50% problems show; above 100% costs more and works better.</span>
      ${fundRows}
    </div>`;

  const bondRows = MEGAPROJECT_BOND_PROJECT_IDS.map((id) => {
    const p = MEGAPROJECT_BOND_PROJECTS[id];
    const q = quoteMegaprojectBond(state, civ, id, sys);
    return `
      <div class="regional-card" style="margin-top:6px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong>${esc(p.label)}</strong>
          <button type="button" class="secondary-btn" data-megabond="${id}" ${q.ok ? '' : 'disabled'} title="${esc(q.ok ? `Borrow ${p.principal} gold for ${p.builds}` : (q.reason ?? ''))}">🏗️ Borrow ${p.principal} gold (${q.ratePct}% · ${p.totalTicks} ticks)</button>
        </div>
        <div class="insp-k">For ${esc(p.builds)}. Repaid at ${q.paymentPerTick} gold a tick. Debt after: ${q.debtAfter} of ${q.debtCap} allowed.</div>
        ${q.ok ? '' : `<div class="insp-k" style="color:#fca5a5;">${esc(q.reason ?? '')}</div>`}
      </div>`;
  }).join('');
  const bonds = `
    <div class="regional-card">
      <strong>Megaproject Bonds</strong> <span class="insp-k">Large, long loans for the city's biggest projects. Needs a credit rating of ${MEGAPROJECT_CREDIT_FLOOR} or better (now ${esc(civ.creditRating ?? 'unrated')}) and debt under the limit.</span>
      ${bondRows}
    </div>`;

  return summary + taxes + funding + bonds;
}

/** Redraws the panel, unless the player is dragging one of its sliders. */
export function renderBudgetPanel(host: HTMLElement | null, state: WorldState): void {
  if (!host) return;
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (active && host.contains(active) && (active as HTMLInputElement).type === 'range') return;
  host.innerHTML = budgetPanelHtml(state);
}

/** Wires the panel's sliders and buttons once (event delegation on the host). */
export function bindBudgetPanel(host: HTMLElement | null, deps: BudgetPanelDeps): void {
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
    if (!el || el.type !== 'range') return;
    const state = deps.getState();
    if (el.dataset.budgetTax) {
      const field = el.dataset.budgetTax as keyof TaxPolicy;
      const p = state.setTaxPolicy({ [field]: Number(el.value) });
      el.blur();
      deps.onChanged(
        `Taxes set: homes ${p.residentialTaxPct}%, shops and offices ${p.commercialTaxPct}%, factories ${p.industrialTaxPct}%.`,
        true
      );
    } else if (el.dataset.budgetFund) {
      const id = el.dataset.budgetFund as ServiceFundingId;
      const v = state.setServiceFunding(id, Number(el.value));
      el.blur();
      deps.onChanged(`${SERVICE_FUNDING_DEFS[id].label} funding set to ${v}%.`, true);
    }
  });
  host.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target || typeof target.closest !== 'function') return;
    const btn = target.closest<HTMLButtonElement>('button[data-megabond]');
    if (!btn?.dataset.megabond) return;
    const id = btn.dataset.megabond as MegaprojectBondProjectId;
    const res = deps.getState().issueMegaprojectBond(id);
    deps.onChanged(
      res.ok ? `Issued ${MEGAPROJECT_BOND_PROJECTS[id].label} (+${MEGAPROJECT_BOND_PROJECTS[id].principal} gold).` : (res.reason ?? 'Bond refused.'),
      res.ok
    );
  });
}
