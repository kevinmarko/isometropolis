/**
 * Dynamic Multi-Stage City Arcs ("World Events / Bids") UI Panel (Phase 3 B1).
 *
 * Embeds cleanly into City Hall / World Events views via `renderCityArcsSection` (DOM) or
 * `renderCityArcsHtml` (HTML string), or presents standalone inside a native `<dialog>` via
 * `openCityArcsDialog` with `closedby="any"`, `aria-labelledby`, and `wireDialogFallback`.
 *
 * All dynamic text is strictly HTML-escaped via `escHtml`. Reads only `paceYear` (never `.year`/`.month`).
 */
import type { WorldContext } from '../types.ts';
import { wireDialogFallback } from './a11yFallbacks.ts';
import {
  ARC_REWARD_COMMEMORATIVE_PLAZA,
  CITY_ARC_DEFS,
  computeActiveArcBonuses,
  listAvailableCityArcs,
  type CityArcAvailability,
  type CityArcId,
  type CityArcsStore,
} from '../sim/arcs/cityArcs.ts';

export interface CityArcsPanelCallbacks {
  onStartArc?: (arcId: CityArcId) => void;
  onAbandonArc?: () => void;
}

const DIALOG_ID = 'city-arcs-dialog';
const DIALOG_TITLE_ID = 'city-arcs-dialog-title';

export function escHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getPaceYear(state: Pick<WorldContext, 'paceYear'>): number {
  return typeof state.paceYear === 'number' && Number.isFinite(state.paceYear)
    ? Math.max(1, Math.floor(state.paceYear))
    : 1;
}

function formatRewardLabel(unlockId: string): string {
  if (unlockId === ARC_REWARD_COMMEMORATIVE_PLAZA) return 'Commemorative Plaza';
  return unlockId
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function renderStatusBadge(item: CityArcAvailability): string {
  switch (item.status) {
    case 'completed': {
      const yrText = item.completedPaceYear ? ` (Yr ${item.completedPaceYear})` : '';
      return `<span class="arc-badge arc-badge-completed" style="color:#4ade80;font-weight:600;font-size:0.85em;">✓ Completed${escHtml(yrText)}</span>`;
    }
    case 'active':
      return `<span class="arc-badge arc-badge-active" style="color:#38bdf8;font-weight:600;font-size:0.85em;">● In Progress</span>`;
    case 'cooldown':
      return `<span class="arc-badge arc-badge-cooldown" style="color:#fbbf24;font-weight:600;font-size:0.85em;">⏳ Cooldown (${item.cooldownRemainingYears} yr${item.cooldownRemainingYears === 1 ? '' : 's'})</span>`;
    case 'available':
      return `<span class="arc-badge arc-badge-available" style="color:#a7f3d0;font-weight:600;font-size:0.85em;">★ Ready to Bid</span>`;
    default:
      return `<span class="arc-badge arc-badge-locked" style="color:#94a3b8;font-size:0.85em;">🔒 Locked</span>`;
  }
}

/**
 * Renders the complete City Arcs section as safe, HTML-escaped markup.
 * Interactive buttons carry `data-arc-action` attributes for event delegation.
 */
export function renderCityArcsHtml(
  state: WorldContext,
  store: CityArcsStore
): string {
  const player =
    state.getCiv?.(state.chosenCivId) ??
    state.civs.find((c) => c.id === state.chosenCivId);
  if (!player) {
    return `<section class="city-arcs-section" aria-label="Dynamic City Arcs"><p class="city-subhint">No active city selected.</p></section>`;
  }

  const paceYear = getPaceYear(state);
  const bonuses = computeActiveArcBonuses(state, store);
  const available = listAvailableCityArcs(state, store);

  // Active bonuses strip
  const bonusChips: string[] = [];
  if (bonuses.tourismBoomActive) {
    bonusChips.push(
      `<span>🎉 World Expo Tourism Boom: <strong>+${bonuses.tourismBonusPct}%</strong> (${bonuses.tourismBoomRemainingTicks}t left)</span>`
    );
  } else if (bonuses.waterfrontTourismBonusPct > 0) {
    bonusChips.push(
      `<span>⚓ Waterfront Renaissance: <strong>+${bonuses.waterfrontTourismBonusPct}% Tourism</strong>, <strong>+${bonuses.waterfrontLandValueBonus} Land Value</strong></span>`
    );
  }
  if (bonuses.emissionsReductionPct > 0) {
    bonusChips.push(
      `<span>🌿 Net-Zero Pact: <strong>-${bonuses.emissionsReductionPct}% Emissions</strong>, <strong>-${bonuses.seaLevelMitigationPct}% Sea-Level Rise</strong></span>`
    );
  }
  if (bonuses.unlockedRewards.length > 0) {
    const labels = bonuses.unlockedRewards.map((id) => formatRewardLabel(id)).join(', ');
    bonusChips.push(`<span>🏆 Unlocks: <strong>${escHtml(labels)}</strong></span>`);
  }

  const bonusesStripHtml =
    bonusChips.length > 0
      ? `<div class="city-arcs-bonuses" style="display:flex;flex-wrap:wrap;gap:6px 14px;padding:6px 10px;border-radius:8px;background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.25);margin-bottom:10px;font-size:0.88em;">${bonusChips.join('')}</div>`
      : '';

  const lastOutcomeHtml =
    store.lastOutcome && store.lastOutcome.message
      ? `<div class="city-arcs-outcome" role="status" style="padding:6px 10px;border-radius:8px;margin-bottom:10px;border:1px solid ${
          store.lastOutcome.status === 'completed'
            ? 'rgba(74,222,128,0.4)'
            : 'rgba(251,191,36,0.4)'
        };background:rgba(15,23,42,0.45);font-size:0.88em;">${escHtml(store.lastOutcome.message)}</div>`
      : '';

  // Active arc panel
  let activeHtml = '';
  const active = store.activeArc;
  if (active && active.status === 'active') {
    const def = CITY_ARC_DEFS[active.arcId];
    const stageIdx = Math.max(0, Math.min(def.stages.length - 1, active.stageIndex));
    const stageDef = def.stages[stageIdx];
    const yearsLeft = active.deadlinePaceYear - paceYear;
    const countdownText =
      yearsLeft > 0
        ? `Deadline: Year ${active.deadlinePaceYear} (${yearsLeft} pace yr${yearsLeft === 1 ? '' : 's'} left)`
        : yearsLeft === 0
          ? `Deadline: Year ${active.deadlinePaceYear} (Final pace year!)`
          : `Deadline passed (Year ${active.deadlinePaceYear})`;

    const objRows = active.objectives
      .map((obj) => {
        const pct = Math.max(0, Math.min(100, Math.round(obj.progressPct)));
        const barColor = obj.met ? '#4ade80' : '#38bdf8';
        return `<li class="arc-objective-item" style="list-style:none;margin-top:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:0.9em;">
            <span>${obj.met ? '✅' : '◻️'} <strong>${escHtml(obj.label)}</strong></span>
            <span class="arc-objective-val" style="opacity:0.9;">${escHtml(obj.currentText)} / ${escHtml(obj.targetText)}</span>
          </div>
          <div
            class="arc-progress-track"
            role="progressbar"
            aria-label="${escHtml(obj.label)}"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow="${pct}"
            style="height:7px;border-radius:999px;background:rgba(148,163,184,0.22);overflow:hidden;margin-top:4px;"
          >
            <div class="arc-progress-fill" style="width:${pct}%;height:100%;background:${barColor};border-radius:999px;"></div>
          </div>
        </li>`;
      })
      .join('');

    activeHtml = `<div class="arc-active-card" style="border:1px solid rgba(56,189,248,0.45);border-radius:10px;padding:10px 12px;margin-bottom:12px;background:rgba(15,23,42,0.55);">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
        <div>
          <div style="font-size:1.02em;font-weight:700;">${def.icon} ${escHtml(def.title)}</div>
          <div class="city-subhint" style="margin:2px 0 0;">${escHtml(stageDef.title)} (${stageIdx + 1}/${def.stages.length}) — ${escHtml(stageDef.summary)}</div>
        </div>
        <button
          type="button"
          class="mini-btn arc-abandon-btn"
          data-arc-action="abandon"
          title="Abandon this bid (places it on cooldown)"
        >✕ Abandon Bid</button>
      </div>
      <div class="arc-deadline" style="margin-top:6px;font-size:0.88em;color:${yearsLeft <= 1 ? '#fbbf24' : '#93c5fd'};font-weight:600;">
        ⏱️ ${escHtml(countdownText)}
      </div>
      <ul class="arc-objectives-list" style="margin:6px 0 0;padding:0;">
        ${objRows}
      </ul>
      <div class="city-subhint" style="margin-top:8px;padding-top:6px;border-top:1px solid rgba(148,163,184,0.16);">
        <strong>Completion Rewards:</strong> ${escHtml(def.rewards.bonusSummary)}
      </div>
      ${active.failReason ? `<div class="city-subhint" style="color:#f87171;margin-top:4px;">${escHtml(active.failReason)}</div>` : ''}
    </div>`;
  }

  // Catalog of all 3 arcs
  const cardsHtml = available
    .map((item) => {
      const { def } = item;
      const disAttr = item.canStart ? '' : ' disabled aria-disabled="true"';
      const tip = item.reason ?? `Start ${def.title} (${def.durationYears} pace-year deadline)`;
      const btnLabel =
        item.status === 'completed'
          ? '✓ Completed'
          : item.status === 'active'
            ? 'In Progress'
            : item.status === 'cooldown'
              ? `Cooldown (${item.cooldownRemainingYears}y)`
              : `Start Bid (${def.durationYears} yrs)`;

      const stagesPreview = def.stages
        .map(
          (st) =>
            `<li style="margin:2px 0;"><strong>${escHtml(st.title)}:</strong> ${escHtml(st.summary)}</li>`
        )
        .join('');

      return `<article class="arc-card arc-card-${escHtml(item.status)}" data-arc-card="${escHtml(def.id)}" style="border:1px solid rgba(148,163,184,0.24);border-radius:10px;padding:10px 12px;margin-top:8px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
          <div style="flex:1;min-width:200px;">
            <div style="font-weight:700;">${def.icon} ${escHtml(def.title)} ${renderStatusBadge(item)}</div>
            <div class="city-subhint" style="margin:2px 0 0;">${escHtml(def.tagline)}</div>
          </div>
          <button
            type="button"
            class="mini-btn arc-start-btn"
            data-arc-action="start"
            data-arc-id="${escHtml(def.id)}"
            title="${escHtml(tip)}"${disAttr}
          >${escHtml(btnLabel)}</button>
        </div>
        <ul class="city-subhint" style="margin:6px 0 4px 16px;padding:0;">
          ${stagesPreview}
        </ul>
        <div class="city-subhint" style="margin-top:4px;">
          <strong>Rewards:</strong> ${escHtml(def.rewards.bonusSummary)}
        </div>
        ${item.reason && item.status !== 'completed' && item.status !== 'active' ? `<div class="city-subhint" style="color:#fbbf24;margin-top:4px;">${escHtml(item.reason)}</div>` : ''}
      </article>`;
    })
    .join('');

  return `<section class="city-arcs-section" aria-label="Dynamic City Arcs">
    <div class="advisor-top" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
      <strong>🌐 World Event Bids &amp; City Arcs · ${escHtml(player.name)}</strong>
      <span class="insp-v">Year ${paceYear} · Completed: <strong>${store.completedArcIds.length}/${available.length}</strong></span>
    </div>
    ${bonusesStripHtml}
    ${lastOutcomeHtml}
    ${activeHtml}
    <div class="city-arcs-catalog">
      ${cardsHtml}
    </div>
  </section>`;
}

/**
 * Mounts or refreshes the City Arcs UI section inside `container` (or creates a new `<div>`
 * if omitted) and wires click delegation for Start Bid and Abandon buttons.
 */
export function renderCityArcsSection(
  state: WorldContext,
  store: CityArcsStore,
  callbacks: CityArcsPanelCallbacks = {},
  container?: HTMLElement
): HTMLElement {
  const root = container ?? document.createElement('div');
  root.className = 'city-arcs-host';
  root.innerHTML = renderCityArcsHtml(state, store);

  root.onclick = (ev: MouseEvent) => {
    const target = ev.target as HTMLElement | null;
    const btn = target?.closest?.<HTMLButtonElement>('button[data-arc-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.arcAction;
    if (action === 'start') {
      const arcId = btn.dataset.arcId as CityArcId | undefined;
      if (arcId && Object.prototype.hasOwnProperty.call(CITY_ARC_DEFS, arcId)) {
        callbacks.onStartArc?.(arcId);
      }
    } else if (action === 'abandon') {
      callbacks.onAbandonArc?.();
    }
  };

  return root;
}

/**
 * Opens or refreshes the standalone native `<dialog>` for Dynamic City Arcs.
 * Uses `closedby="any"`, `aria-labelledby`, and `wireDialogFallback` for full browser accessibility.
 */
export function openCityArcsDialog(
  state: WorldContext,
  store: CityArcsStore,
  callbacks: CityArcsPanelCallbacks = {}
): HTMLDialogElement {
  const existing = document.getElementById(DIALOG_ID) as HTMLDialogElement | null;
  const dialog = existing ?? document.createElement('dialog');
  dialog.id = DIALOG_ID;
  dialog.className = 'modal-dialog city-arcs-dialog';
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', DIALOG_TITLE_ID);

  dialog.innerHTML = `<div class="modal-head" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
    <h3 id="${DIALOG_TITLE_ID}" style="margin:0;">🌐 Dynamic City Arcs &amp; World Event Bids</h3>
    <button type="button" class="mini-btn" data-close-arcs-dialog="1" aria-label="Close">✕</button>
  </div>
  <div class="city-arcs-dialog-body"></div>`;

  const body = dialog.querySelector<HTMLElement>('.city-arcs-dialog-body')!;
  const wrappedCallbacks: CityArcsPanelCallbacks = {
    onStartArc: (arcId) => {
      callbacks.onStartArc?.(arcId);
      renderCityArcsSection(state, store, wrappedCallbacks, body);
    },
    onAbandonArc: () => {
      callbacks.onAbandonArc?.();
      renderCityArcsSection(state, store, wrappedCallbacks, body);
    },
  };
  renderCityArcsSection(state, store, wrappedCallbacks, body);

  const closeBtn = dialog.querySelector<HTMLButtonElement>('button[data-close-arcs-dialog]');
  if (closeBtn) {
    closeBtn.onclick = () => dialog.close();
  }

  if (!existing) {
    document.body.appendChild(dialog);
  }
  if (
    typeof window !== 'undefined' &&
    typeof HTMLDialogElement !== 'undefined' &&
    dialog instanceof HTMLDialogElement
  ) {
    wireDialogFallback(dialog);
  }
  if (!dialog.open && typeof dialog.showModal === 'function') {
    dialog.showModal();
  }
  return dialog;
}
