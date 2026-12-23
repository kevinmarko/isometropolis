/**
 * Late-Game Treasury Sinks UI Panel (Phase 2 B5):
 * Renders Sovereign Monuments, Foreign Aid & Reconstruction Grants, and Bespoke District Commissions.
 * Ready to embed inside City Hall / Economy modal via `renderTreasurySinksSection` (DOM) or
 * `renderTreasurySinksHtml` (HTML string), or open standalone via `openTreasurySinksDialog`.
 * All dynamic text is HTML-escaped to prevent injection.
 */
import type {
  DistrictCommissionId,
  ForeignAidTier,
  RelationState,
  WorldContext,
} from '../types.ts';
import { wireDialogFallback } from './a11yFallbacks.ts';
import {
  SOVEREIGN_MONUMENT_AURA,
  computeTreasurySinkBonuses,
  listDistrictCommissions,
  listForeignAidOptions,
  type DistrictCommissionOption,
  type ForeignAidCivOption,
  type TreasurySinkBonuses,
} from '../sim/sinks/treasurySinks.ts';

export interface TreasurySinksCallbacks {
  onSelectMonumentTool?: () => void;
  onSendForeignAid?: (targetCivId: number, tier: ForeignAidTier) => void;
  onCommissionDistrict?: (districtId: number, commissionId: DistrictCommissionId) => void;
}

export interface TreasurySinksViewModel {
  civName: string;
  treasuryGold: number;
  wood: number;
  stone: number;
  era: number;
  infiniteMana: boolean;
  monument: {
    builtCount: number;
    goldCost: number;
    woodCost: number;
    stoneCost: number;
    minEra: number;
    canBuild: boolean;
    disabledReason: string | null;
  };
  bonuses: TreasurySinkBonuses;
  foreignAid: ForeignAidCivOption[];
  districts: Array<{
    id: number;
    name: string;
    color: string;
    commissions: DistrictCommissionOption[];
  }>;
}

export function escHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function relationLabel(rel: RelationState): { text: string; color: string } {
  switch (rel) {
    case 'alliance':
      return { text: 'Alliance', color: '#4ade80' };
    case 'trade':
      return { text: 'Trade Pact', color: '#38bdf8' };
    case 'war':
      return { text: 'At War', color: '#f87171' };
    default:
      return { text: 'Neutral', color: '#cbd5e1' };
  }
}

export function buildTreasurySinksViewModel(
  state: Pick<
    WorldContext,
    'civs' | 'chosenCivId' | 'districts' | 'tiles' | 'totalTicks' | 'infiniteMana' | 'getCiv'
  >
): TreasurySinksViewModel | null {
  const player = state.getCiv ? state.getCiv(state.chosenCivId) : state.civs.find((c) => c.id === state.chosenCivId);
  if (!player) return null;

  const bonuses = computeTreasurySinkBonuses(state, player.id);
  const eraOk = Boolean(state.infiniteMana) || player.era >= SOVEREIGN_MONUMENT_AURA.minEra;
  const goldOk = Boolean(state.infiniteMana) || player.gold >= SOVEREIGN_MONUMENT_AURA.goldCost;
  const stoneOk = Boolean(state.infiniteMana) || player.stone >= SOVEREIGN_MONUMENT_AURA.stoneCost;
  const woodOk = Boolean(state.infiniteMana) || player.wood >= SOVEREIGN_MONUMENT_AURA.woodCost;

  let monumentDisabled: string | null = null;
  if (!eraOk) {
    monumentDisabled = `Requires Age III (Metropolis)`;
  } else if (!goldOk) {
    monumentDisabled = `Need ${SOVEREIGN_MONUMENT_AURA.goldCost.toLocaleString()} gold (have ${Math.floor(player.gold).toLocaleString()})`;
  } else if (!stoneOk) {
    monumentDisabled = `Need ${SOVEREIGN_MONUMENT_AURA.stoneCost} stone (have ${Math.floor(player.stone)})`;
  } else if (!woodOk) {
    monumentDisabled = `Need ${SOVEREIGN_MONUMENT_AURA.woodCost} wood (have ${Math.floor(player.wood)})`;
  }

  const foreignAid = listForeignAidOptions(state);
  const districts = state.districts
    .filter((d) => d.civId === player.id)
    .map((d) => ({
      id: d.id,
      name: d.name,
      color: d.color,
      commissions: listDistrictCommissions(state, d.id),
    }));

  return {
    civName: player.name,
    treasuryGold: Math.floor(player.gold),
    wood: Math.floor(player.wood),
    stone: Math.floor(player.stone),
    era: player.era,
    infiniteMana: Boolean(state.infiniteMana),
    monument: {
      builtCount: bonuses.monumentCount,
      goldCost: SOVEREIGN_MONUMENT_AURA.goldCost,
      woodCost: SOVEREIGN_MONUMENT_AURA.woodCost,
      stoneCost: SOVEREIGN_MONUMENT_AURA.stoneCost,
      minEra: SOVEREIGN_MONUMENT_AURA.minEra,
      canBuild: monumentDisabled === null,
      disabledReason: monumentDisabled,
    },
    bonuses,
    foreignAid,
    districts,
  };
}

/**
 * Renders the complete Late-Game Treasury Sinks section as safe, escaped HTML.
 * Interactive buttons carry `data-sink-action` attributes for easy event delegation.
 */
export function renderTreasurySinksHtml(
  state: Pick<
    WorldContext,
    'civs' | 'chosenCivId' | 'districts' | 'tiles' | 'totalTicks' | 'infiniteMana' | 'getCiv'
  >
): string {
  const vm = buildTreasurySinksViewModel(state);
  if (!vm) {
    return `<section class="treasury-sinks-section" aria-label="Late-Game Treasury Sinks"><p class="city-subhint">No active realm selected.</p></section>`;
  }

  const mon = vm.monument;
  const monDisabledAttr = mon.canBuild ? '' : ' disabled aria-disabled="true"';
  const monTitle = mon.disabledReason
    ? ` title="${escHtml(mon.disabledReason)}"`
    : ' title="Arm the 3x3 Sovereign Monument placement tool"';

  const aidHtml =
    vm.foreignAid.length === 0
      ? '<p class="city-subhint">No active neighboring civilizations available for Foreign Aid.</p>'
      : vm.foreignAid
          .map((civ) => {
            const rel = relationLabel(civ.relation);
            const cdBadge =
              civ.cooldownRemainingTicks > 0
                ? `<span class="sink-cooldown-badge" style="color:#fbbf24;font-size:0.85em;">⏳ Cooldown: ${civ.cooldownRemainingTicks}t</span>`
                : `<span class="sink-ready-badge" style="color:#4ade80;font-size:0.85em;">✓ Ready</span>`;
            const tierBtns = civ.tiers
              .map((t) => {
                const disAttr = t.canSend ? '' : ' disabled aria-disabled="true"';
                const tip = t.disabledReason ?? t.summary;
                return `<button
                  type="button"
                  class="mini-btn sink-aid-btn"
                  data-sink-action="send-aid"
                  data-civ-id="${civ.targetCivId}"
                  data-aid-tier="${escHtml(t.tier)}"
                  title="${escHtml(tip)}"${disAttr}
                >${t.icon} ${escHtml(t.shortLabel)} (${t.goldCost.toLocaleString()}🪙)</button>`;
              })
              .join('');

            return `<div class="sink-card sink-aid-card" style="border:1px solid rgba(148,163,184,0.22);border-radius:8px;padding:8px 10px;margin-top:6px;">
              <div class="advisor-top" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <span><strong style="color:${escHtml(civ.targetColor)}">${escHtml(civ.targetName)}</strong> · <span style="color:${rel.color}">${escHtml(rel.text)}</span> · Trust ${civ.trust}/100</span>
                ${cdBadge}
              </div>
              <div class="sink-actions" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
                ${tierBtns}
              </div>
            </div>`;
          })
          .join('');

  const districtHtml =
    vm.districts.length === 0
      ? '<p class="city-subhint">Paint a City District first to commission bespoke district upgrades.</p>'
      : vm.districts
          .map((dist) => {
            const cards = dist.commissions
              .map((c) => {
                const disAttr = c.canCommission ? '' : ' disabled aria-disabled="true"';
                const statusBadge =
                  c.status === 'completed'
                    ? '<span style="color:#4ade80;font-weight:600;">✓ Completed</span>'
                    : c.status === 'active'
                      ? `<span style="color:#38bdf8;font-weight:600;">⏳ Active (${c.remainingTicks}t)</span>`
                      : `<span>${c.goldCost.toLocaleString()}🪙</span>`;
                const btnLabel =
                  c.status === 'completed'
                    ? 'Completed'
                    : c.status === 'active'
                      ? `Active (${c.remainingTicks}t)`
                      : `Commission (${c.goldCost.toLocaleString()}🪙)`;
                const tip = c.disabledReason ?? c.summary;
                return `<div class="sink-commission-item" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-top:1px solid rgba(148,163,184,0.14);">
                  <div style="flex:1;min-width:160px;">
                    <div style="font-weight:600;">${c.icon} ${escHtml(c.label)} <span style="font-weight:400;opacity:0.85;margin-left:4px;">${statusBadge}</span></div>
                    <div class="city-subhint" style="margin:2px 0 0;">${escHtml(c.summary)}</div>
                  </div>
                  <button
                    type="button"
                    class="mini-btn sink-commission-btn"
                    data-sink-action="commission-district"
                    data-district-id="${dist.id}"
                    data-commission-id="${escHtml(c.commissionId)}"
                    title="${escHtml(tip)}"${disAttr}
                  >${escHtml(btnLabel)}</button>
                </div>`;
              })
              .join('');

            return `<div class="sink-card sink-district-card" style="border:1px solid rgba(148,163,184,0.22);border-radius:8px;padding:8px 10px;margin-top:6px;">
              <div class="advisor-top" style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">
                <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${escHtml(dist.color)};" aria-hidden="true"></span>
                <strong>${escHtml(dist.name)}</strong>
              </div>
              ${cards}
            </div>`;
          })
          .join('');

  return `<section class="treasury-sinks-section" aria-label="Late-Game Treasury Sinks">
    <div class="advisor-top" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
      <strong>👑 Grand Treasury Initiatives · ${escHtml(vm.civName)}</strong>
      <span class="insp-v">Treasury: <strong>${vm.treasuryGold.toLocaleString()}🪙</strong> · Invested: ${vm.bonuses.totalGoldInvested.toLocaleString()}🪙</span>
    </div>
    <div class="city-subhint" style="display:flex;flex-wrap:wrap;gap:6px 14px;margin-bottom:8px;">
      <span>🏛️ Monuments: <strong>${vm.bonuses.monumentCount}</strong> (+${vm.bonuses.monumentTourismBonusPct}% Tourism, +${vm.bonuses.monumentApprovalBonus} Approval)</span>
      <span>🌍 Aid Prestige: <strong>+${vm.bonuses.aidPrestigeBonus}</strong> (+${vm.bonuses.aidTradeBonusPct}% Export Trade)</span>
    </div>

    <div class="sink-group" style="margin-bottom:10px;">
      <div class="sink-card sink-monument-card" style="border:1px solid rgba(251,191,36,0.35);border-radius:8px;padding:8px 10px;">
        <div class="advisor-top" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div>
            <strong>🏛️ Sovereign Monument (3×3 Age III Landmark)</strong>
            <div class="city-subhint" style="margin:2px 0 0;">Cost: ${mon.goldCost.toLocaleString()}🪙, ${mon.stoneCost} Stone, ${mon.woodCost} Wood · +${SOVEREIGN_MONUMENT_AURA.landValueBonus} Land Value (r=${SOVEREIGN_MONUMENT_AURA.radius}), +${SOVEREIGN_MONUMENT_AURA.tourismAppealBonusPct}% Tourism, +${SOVEREIGN_MONUMENT_AURA.prestigePerMonument} Prestige.</div>
          </div>
          <button
            type="button"
            class="mini-btn sink-monument-btn"
            data-sink-action="arm-monument"${monTitle}${monDisabledAttr}
          >🏛️ Place Monument</button>
        </div>
        ${mon.disabledReason ? `<div class="city-subhint" style="color:#fbbf24;margin-top:4px;">${escHtml(mon.disabledReason)}</div>` : ''}
      </div>
    </div>

    <div class="sink-group" style="margin-bottom:10px;">
      <h4 style="margin:4px 0;">🌍 Foreign Aid &amp; Reconstruction Grants</h4>
      ${aidHtml}
    </div>

    <div class="sink-group">
      <h4 style="margin:4px 0;">✨ Bespoke District Commissions</h4>
      ${districtHtml}
    </div>
  </section>`;
}

/**
 * Mounts or refreshes the Treasury Sinks DOM section inside `container` (or creates a new `<div>`
 * if omitted) and wires click callbacks for Sovereign Monument arming, Foreign Aid, and District Commissions.
 */
export function renderTreasurySinksSection(
  state: Pick<
    WorldContext,
    'civs' | 'chosenCivId' | 'districts' | 'tiles' | 'totalTicks' | 'infiniteMana' | 'getCiv'
  >,
  callbacks: TreasurySinksCallbacks = {},
  container?: HTMLElement
): HTMLElement {
  const root = container ?? document.createElement('div');
  root.className = 'treasury-sinks-host';
  root.innerHTML = renderTreasurySinksHtml(state);

  root.onclick = (ev: MouseEvent) => {
    const target = ev.target as HTMLElement | null;
    const btn = target?.closest?.<HTMLButtonElement>('button[data-sink-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.sinkAction;
    if (action === 'arm-monument') {
      callbacks.onSelectMonumentTool?.();
    } else if (action === 'send-aid') {
      const civId = Number(btn.dataset.civId);
      const tier = btn.dataset.aidTier as ForeignAidTier | undefined;
      if (Number.isInteger(civId) && tier) {
        callbacks.onSendForeignAid?.(civId, tier);
      }
    } else if (action === 'commission-district') {
      const districtId = Number(btn.dataset.districtId);
      const commissionId = btn.dataset.commissionId as DistrictCommissionId | undefined;
      if (Number.isInteger(districtId) && commissionId) {
        callbacks.onCommissionDistrict?.(districtId, commissionId);
      }
    }
  };

  return root;
}

/**
 * Convenience helper to present Treasury Sinks inside a standalone native `<dialog>`.
 */
export function openTreasurySinksDialog(
  state: Pick<
    WorldContext,
    'civs' | 'chosenCivId' | 'districts' | 'tiles' | 'totalTicks' | 'infiniteMana' | 'getCiv'
  >,
  callbacks: TreasurySinksCallbacks = {}
): HTMLDialogElement {
  const existing = document.getElementById('treasury-sinks-dialog') as HTMLDialogElement | null;
  const dialog = existing ?? document.createElement('dialog');
  dialog.id = 'treasury-sinks-dialog';
  dialog.className = 'modal-dialog treasury-sinks-dialog';
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', 'treasury-sinks-dialog-title');
  dialog.innerHTML = `<div class="modal-head" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
    <h3 id="treasury-sinks-dialog-title" style="margin:0;">👑 Late-Game Treasury Sinks</h3>
    <button type="button" class="mini-btn" data-close-sinks-dialog="1" aria-label="Close">✕</button>
  </div>
  <div class="treasury-sinks-dialog-body"></div>`;

  const body = dialog.querySelector<HTMLElement>('.treasury-sinks-dialog-body')!;
  renderTreasurySinksSection(state, callbacks, body);

  const closeBtn = dialog.querySelector<HTMLButtonElement>('button[data-close-sinks-dialog]');
  if (closeBtn) {
    closeBtn.onclick = () => dialog.close();
  }

  if (!existing) {
    document.body.appendChild(dialog);
  }
  if (typeof window !== 'undefined' && typeof HTMLDialogElement !== 'undefined' && dialog instanceof HTMLDialogElement) {
    wireDialogFallback(dialog);
  }
  if (!dialog.open && typeof dialog.showModal === 'function') {
    dialog.showModal();
  }
  return dialog;
}
