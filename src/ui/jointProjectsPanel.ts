/**
 * Joint International Infrastructure UI Panel (Phase 3 B2).
 *
 * Renders active, proposed, building, operational, contested, suspended, and damaged
 * cross-border projects alongside partner civ proposals, progress/integrity meters,
 * customs revenue telemetry, diplomatic leverage, and Propose / Contribute / Repair / Sabotage actions.
 *
 * Uses native `<dialog>` (`closedby="any"`, `aria-labelledby`, `wireDialogFallback`) without redundant
 * ARIA roles, semantic `<progress>` indicators, and full HTML escaping on all dynamic strings.
 */
import type { RelationState } from '../types.ts';
import { wireDialogFallback } from './a11yFallbacks.ts';
import {
  JOINT_PROJECT_DEFS,
  computeJointProjectRepairCost,
  listJointProjectNeighbors,
  type JointProject,
  type JointProjectNeighborSummary,
  type JointProjectStatus,
  type JointProjectType,
  type JointProjectsWorldHost,
} from '../sim/diplomacy/jointProjects.ts';

export interface JointProjectsCallbacks {
  onPropose?: (partnerCivId: number, type: JointProjectType) => void;
  onContribute?: (projectId: string, goldAmount?: number) => void;
  onSabotage?: (projectId: string) => void;
  onRepair?: (projectId: string) => void;
}

export interface JointProjectCardViewModel {
  id: string;
  type: JointProjectType;
  title: string;
  icon: string;
  partnerCivId: number;
  partnerName: string;
  partnerColor: string;
  relation: RelationState;
  status: JointProjectStatus;
  progress: number;
  integrity: number;
  totalCostGold: number;
  playerContributedGold: number;
  playerTargetGold: number;
  partnerContributedGold: number;
  partnerTargetGold: number;
  lastCustomsPerTick: number;
  totalCustomsEarned: number;
  sabotageCount: number;
  lastEventSummary: string;
  contributeStepGold: number;
  canContribute: boolean;
  contributeDisabledReason: string | null;
  repairCostGold: number;
  canRepair: boolean;
  repairDisabledReason: string | null;
  canSabotage: boolean;
  sabotageDisabledReason: string | null;
}

export interface JointProjectsViewModel {
  civName: string;
  treasuryGold: number;
  infiniteMana: boolean;
  totalCustomsPerTick: number;
  totalCustomsEarned: number;
  operationalCount: number;
  projects: JointProjectCardViewModel[];
  neighbors: JointProjectNeighborSummary[];
}

export type JointProjectsPanelState = Pick<
  JointProjectsWorldHost,
  'civs' | 'chosenCivId' | 'jointProjects' | 'totalTicks' | 'paceYear' | 'infiniteMana' | 'getCiv'
>;

export function escHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function relationBadge(rel: RelationState): { text: string; color: string } {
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

function statusBadge(status: JointProjectStatus): { text: string; color: string } {
  switch (status) {
    case 'operational':
      return { text: 'Operational', color: '#4ade80' };
    case 'building':
      return { text: 'Under Construction', color: '#38bdf8' };
    case 'proposed':
      return { text: 'Proposed', color: '#a78bfa' };
    case 'suspended':
      return { text: 'Suspended', color: '#fbbf24' };
    case 'contested':
      return { text: 'Contested (War)', color: '#fb923c' };
    case 'damaged':
      return { text: 'Damaged', color: '#f87171' };
  }
}

export function buildJointProjectsViewModel(
  state: JointProjectsPanelState
): JointProjectsViewModel | null {
  const player = state.getCiv
    ? state.getCiv(state.chosenCivId)
    : state.civs.find((c) => c.id === state.chosenCivId);
  if (!player) return null;

  const projectsRaw: readonly JointProject[] = Array.isArray(state.jointProjects)
    ? state.jointProjects
    : [];

  let totalCustomsPerTick = 0;
  let totalCustomsEarned = 0;
  let operationalCount = 0;

  const projects: JointProjectCardViewModel[] = [];

  for (let i = 0; i < projectsRaw.length; i++) {
    const p = projectsRaw[i];
    if (p.proposerCivId !== player.id && p.partnerCivId !== player.id) continue;

    const partnerId = p.proposerCivId === player.id ? p.partnerCivId : p.proposerCivId;
    const partner = state.getCiv
      ? state.getCiv(partnerId)
      : state.civs.find((c) => c.id === partnerId);
    const def = JOINT_PROJECT_DEFS[p.type];
    if (!def) continue;

    const rel: RelationState = partner
      ? player.relations?.[partner.id] === 'war' || partner.relations?.[player.id] === 'war'
        ? 'war'
        : player.relations?.[partner.id] ?? 'neutral'
      : 'neutral';

    if (p.status === 'operational') {
      operationalCount++;
      totalCustomsPerTick += p.lastCustomsPerTick;
    }
    totalCustomsEarned += p.totalCustomsEarned;

    const remainingGold = Math.max(
      0,
      p.totalCostGold - (p.playerContributedGold + p.partnerContributedGold)
    );
    const stepGold = Math.min(def.contributeStepGold, Math.max(1, remainingGold));
    const isConstructing = p.status === 'proposed' || p.status === 'building';
    const relCooperative = (rel === 'trade' || rel === 'alliance') && Boolean(partner?.isAlive);

    let contributeDisabledReason: string | null = null;
    if (!isConstructing) {
      contributeDisabledReason = `Unavailable while ${p.status}`;
    } else if (!relCooperative) {
      contributeDisabledReason = 'Requires active Trade Pact or Alliance';
    } else if (!state.infiniteMana && player.gold < stepGold) {
      contributeDisabledReason = `Need ${stepGold.toLocaleString()}🪙 Gold`;
    }

    const repairCostGold = computeJointProjectRepairCost(p, Boolean(state.infiniteMana));
    const needsRepair = p.status === 'damaged' || p.integrity < 100;
    let repairDisabledReason: string | null = null;
    if (!needsRepair) {
      repairDisabledReason = 'Already at full integrity';
    } else if (!relCooperative) {
      repairDisabledReason = 'Restore Trade Pact or Alliance to repair';
    } else if (!state.infiniteMana && player.gold < repairCostGold) {
      repairDisabledReason = `Need ${repairCostGold.toLocaleString()}🪙 Gold`;
    }

    let sabotageDisabledReason: string | null = null;
    if (rel !== 'war' && p.status !== 'contested') {
      sabotageDisabledReason = 'Only available during active war';
    } else if (p.integrity <= 0) {
      sabotageDisabledReason = 'Already reduced to 0% integrity';
    }

    projects.push({
      id: p.id,
      type: p.type,
      title: def.title,
      icon: def.icon,
      partnerCivId: partnerId,
      partnerName: partner?.name ?? `Realm #${partnerId}`,
      partnerColor: partner?.color ?? '#94a3b8',
      relation: rel,
      status: p.status,
      progress: p.progress,
      integrity: p.integrity,
      totalCostGold: p.totalCostGold,
      playerContributedGold: p.playerContributedGold,
      playerTargetGold: p.playerTargetGold,
      partnerContributedGold: p.partnerContributedGold,
      partnerTargetGold: p.partnerTargetGold,
      lastCustomsPerTick: p.lastCustomsPerTick,
      totalCustomsEarned: p.totalCustomsEarned,
      sabotageCount: p.sabotageCount,
      lastEventSummary: p.lastEventSummary,
      contributeStepGold: stepGold,
      canContribute: contributeDisabledReason === null,
      contributeDisabledReason,
      repairCostGold,
      canRepair: repairDisabledReason === null,
      repairDisabledReason,
      canSabotage: sabotageDisabledReason === null,
      sabotageDisabledReason,
    });
  }

  return {
    civName: player.name,
    treasuryGold: Math.floor(player.gold),
    infiniteMana: Boolean(state.infiniteMana),
    totalCustomsPerTick: Math.round(totalCustomsPerTick * 10) / 10,
    totalCustomsEarned: Math.round(totalCustomsEarned * 10) / 10,
    operationalCount,
    projects,
    neighbors: listJointProjectNeighbors(state),
  };
}

/**
 * Renders the Joint International Infrastructure section as safe, fully escaped HTML.
 * Interactive buttons carry `data-jp-action` attributes for clean event delegation.
 */
export function renderJointProjectsHtml(state: JointProjectsPanelState): string {
  const vm = buildJointProjectsViewModel(state);
  if (!vm) {
    return `<section class="joint-projects-section" aria-label="Joint International Infrastructure"><p class="city-subhint">No active realm selected.</p></section>`;
  }

  const activeProjectsHtml =
    vm.projects.length === 0
      ? '<p class="city-subhint">No active joint infrastructure charters yet. Propose a cross-border rail, bridge/tunnel, or tidal barrier with an allied or trade-pact neighbor below.</p>'
      : vm.projects
          .map((p) => {
            const st = statusBadge(p.status);
            const rel = relationBadge(p.relation);
            const showContribute = p.status === 'proposed' || p.status === 'building';
            const showRepair = p.status === 'damaged' || p.integrity < 100;
            const showSabotage = p.relation === 'war' || p.status === 'contested';

            const contributeBtn = showContribute
              ? `<button
                  type="button"
                  class="mini-btn jp-contribute-btn"
                  data-jp-action="contribute"
                  data-project-id="${escHtml(p.id)}"
                  data-gold-amount="${p.contributeStepGold}"
                  title="${escHtml(p.contributeDisabledReason ?? `Contribute ${p.contributeStepGold.toLocaleString()} gold`)}"${p.canContribute ? '' : ' disabled aria-disabled="true"'}
                >🪙 Contribute (+${p.contributeStepGold.toLocaleString()}🪙)</button>`
              : '';

            const repairBtn = showRepair
              ? `<button
                  type="button"
                  class="mini-btn jp-repair-btn"
                  data-jp-action="repair"
                  data-project-id="${escHtml(p.id)}"
                  title="${escHtml(p.repairDisabledReason ?? `Repair to 100% integrity for ${p.repairCostGold.toLocaleString()} gold`)}"${p.canRepair ? '' : ' disabled aria-disabled="true"'}
                >🛠️ Repair (${p.repairCostGold.toLocaleString()}🪙)</button>`
              : '';

            const sabotageBtn = showSabotage
              ? `<button
                  type="button"
                  class="mini-btn jp-sabotage-btn"
                  data-jp-action="sabotage"
                  data-project-id="${escHtml(p.id)}"
                  style="border-color:rgba(248,113,113,0.55);color:#fca5a5;"
                  title="${escHtml(p.sabotageDisabledReason ?? 'Target shared infrastructure during war to sever enemy supply & damage integrity')}"${p.canSabotage ? '' : ' disabled aria-disabled="true"'}
                >💥 Sabotage</button>`
              : '';

            return `<article class="jp-project-card" data-project-id="${escHtml(p.id)}" style="border:1px solid rgba(148,163,184,0.24);border-radius:8px;padding:10px 12px;margin-top:8px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <div>
                  <strong>${p.icon} ${escHtml(p.title)}</strong>
                  <span style="margin-left:6px;opacity:0.9;">with <strong style="color:${escHtml(p.partnerColor)}">${escHtml(p.partnerName)}</strong> (<span style="color:${rel.color}">${escHtml(rel.text)}</span>)</span>
                </div>
                <span class="jp-status-badge" style="color:${st.color};font-weight:600;">${escHtml(st.text)}</span>
              </div>

              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;margin-top:8px;">
                <label style="display:block;font-size:0.86em;">
                  <div style="display:flex;justify-content:space-between;margin-bottom:2px;">
                    <span>Construction</span>
                    <strong>${p.progress}%</strong>
                  </div>
                  <progress value="${p.progress}" max="100" aria-label="${escHtml(p.title)} construction progress" style="width:100%;height:8px;"></progress>
                </label>
                <label style="display:block;font-size:0.86em;">
                  <div style="display:flex;justify-content:space-between;margin-bottom:2px;">
                    <span>Integrity</span>
                    <strong>${p.integrity}%</strong>
                  </div>
                  <progress value="${p.integrity}" max="100" aria-label="${escHtml(p.title)} structural integrity" style="width:100%;height:8px;"></progress>
                </label>
              </div>

              <div class="city-subhint" style="display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:6px;">
                <span>💰 Customs: <strong>${p.lastCustomsPerTick > 0 ? `+${p.lastCustomsPerTick.toFixed(1)}🪙/t` : '0🪙/t'}</strong> (Total ${Math.floor(p.totalCustomsEarned).toLocaleString()}🪙)</span>
                <span>🤝 Funding: You ${Math.floor(p.playerContributedGold).toLocaleString()}/${p.playerTargetGold.toLocaleString()}🪙 · Partner ${Math.floor(p.partnerContributedGold).toLocaleString()}/${p.partnerTargetGold.toLocaleString()}🪙</span>
                ${p.sabotageCount > 0 ? `<span style="color:#f87171;">⚠️ Strikes: ${p.sabotageCount}</span>` : ''}
              </div>

              ${p.lastEventSummary ? `<div class="city-subhint" style="margin-top:4px;opacity:0.9;">${escHtml(p.lastEventSummary)}</div>` : ''}

              ${contributeBtn || repairBtn || sabotageBtn ? `<div class="jp-actions" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">${contributeBtn}${repairBtn}${sabotageBtn}</div>` : ''}
            </article>`;
          })
          .join('');

  const neighborsHtml =
    vm.neighbors.length === 0
      ? '<p class="city-subhint">No active neighboring civilizations in this world.</p>'
      : vm.neighbors
          .map((n) => {
            const rel = relationBadge(n.relation);
            const propBtns = n.proposals
              .map((prop) => {
                const disAttr = prop.canPropose ? '' : ' disabled aria-disabled="true"';
                const tip = prop.disabledReason ?? `${prop.summary} (Partner share ~${prop.estimatedPartnerShareGold.toLocaleString()}🪙)`;
                return `<button
                  type="button"
                  class="mini-btn jp-propose-btn"
                  data-jp-action="propose"
                  data-civ-id="${n.partnerCivId}"
                  data-project-type="${escHtml(prop.type)}"
                  title="${escHtml(tip)}"${disAttr}
                >${prop.icon} ${escHtml(prop.shortLabel)} (${prop.downPaymentGold.toLocaleString()}🪙 down)</button>`;
              })
              .join('');

            return `<div class="jp-neighbor-card" style="border:1px solid rgba(148,163,184,0.22);border-radius:8px;padding:8px 10px;margin-top:8px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <span><strong style="color:${escHtml(n.partnerColor)}">${escHtml(n.partnerName)}</strong> · <span style="color:${rel.color}">${escHtml(rel.text)}</span> · Trust ${n.trust}/100</span>
                <span class="city-subhint" style="margin:0;">Leverage ${n.leverage.leverageScore}/100 · Deterrence ${n.leverage.warDeterrenceScore}</span>
              </div>
              <div class="city-subhint" style="margin:4px 0 6px;">${escHtml(n.leverage.summary)}</div>
              <div class="jp-propose-actions" style="display:flex;flex-wrap:wrap;gap:6px;">
                ${propBtns}
              </div>
            </div>`;
          })
          .join('');

  return `<section class="joint-projects-section" aria-label="Joint International Infrastructure">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
      <strong>🌐 Joint International Infrastructure · ${escHtml(vm.civName)}</strong>
      <span class="insp-v">Treasury: <strong>${vm.treasuryGold.toLocaleString()}🪙</strong> · Customs: <strong>+${vm.totalCustomsPerTick.toFixed(1)}🪙/t</strong></span>
    </div>
    <div class="city-subhint" style="display:flex;flex-wrap:wrap;gap:6px 14px;margin-bottom:10px;">
      <span>Operational Links: <strong>${vm.operationalCount}</strong></span>
      <span>Cumulative Customs: <strong>${Math.floor(vm.totalCustomsEarned).toLocaleString()}🪙</strong></span>
    </div>

    <div class="jp-group" style="margin-bottom:12px;">
      <h3 style="margin:4px 0;font-size:1em;">🏗️ Active &amp; Contested Charters</h3>
      ${activeProjectsHtml}
    </div>

    <div class="jp-group">
      <h3 style="margin:4px 0;font-size:1em;">🤝 Propose Co-Funded Cross-Border Projects</h3>
      ${neighborsHtml}
    </div>
  </section>`;
}

/**
 * Mounts or refreshes the Joint International Infrastructure DOM section inside `container`
 * (or creates a new `<div>` if omitted) and delegates Propose / Contribute / Repair / Sabotage clicks.
 */
export function renderJointProjectsSection(
  state: JointProjectsPanelState,
  callbacks: JointProjectsCallbacks = {},
  container?: HTMLElement
): HTMLElement {
  const root = container ?? document.createElement('div');
  root.className = 'joint-projects-host';
  root.innerHTML = renderJointProjectsHtml(state);

  root.onclick = (ev: MouseEvent) => {
    const target = ev.target as HTMLElement | null;
    const btn = target?.closest?.<HTMLButtonElement>('button[data-jp-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.jpAction;

    if (action === 'propose') {
      const civId = Number(btn.dataset.civId);
      const type = btn.dataset.projectType as JointProjectType | undefined;
      if (Number.isInteger(civId) && type && type in JOINT_PROJECT_DEFS) {
        callbacks.onPropose?.(civId, type);
      }
    } else if (action === 'contribute') {
      const projectId = btn.dataset.projectId;
      const goldAmount = btn.dataset.goldAmount ? Number(btn.dataset.goldAmount) : undefined;
      if (projectId) {
        callbacks.onContribute?.(
          projectId,
          typeof goldAmount === 'number' && Number.isFinite(goldAmount) ? goldAmount : undefined
        );
      }
    } else if (action === 'sabotage') {
      const projectId = btn.dataset.projectId;
      if (projectId) {
        callbacks.onSabotage?.(projectId);
      }
    } else if (action === 'repair') {
      const projectId = btn.dataset.projectId;
      if (projectId) {
        callbacks.onRepair?.(projectId);
      }
    }
  };

  return root;
}

/**
 * Presents Joint International Infrastructure inside a standalone native `<dialog>`
 * (`closedby="any"`, `aria-labelledby`, `wireDialogFallback`).
 */
export function openJointProjectsDialog(
  state: JointProjectsPanelState,
  callbacks: JointProjectsCallbacks = {}
): HTMLDialogElement {
  const existing = document.getElementById('joint-projects-dialog') as HTMLDialogElement | null;
  const dialog = existing ?? document.createElement('dialog');
  dialog.id = 'joint-projects-dialog';
  dialog.className = 'modal-dialog joint-projects-dialog';
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', 'joint-projects-dialog-title');
  dialog.innerHTML = `<div class="modal-head" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
    <h2 id="joint-projects-dialog-title" style="margin:0;">🌐 Joint International Infrastructure</h2>
    <button type="button" class="mini-btn" data-close-jp-dialog="1" aria-label="Close" autofocus>✕</button>
  </div>
  <div class="joint-projects-dialog-body"></div>`;

  const body = dialog.querySelector<HTMLElement>('.joint-projects-dialog-body')!;

  const refresh = (): void => {
    renderJointProjectsSection(state, wrappedCallbacks, body);
  };

  const wrappedCallbacks: JointProjectsCallbacks = {
    onPropose: (partnerCivId, type) => {
      callbacks.onPropose?.(partnerCivId, type);
      if (dialog.open) refresh();
    },
    onContribute: (projectId, goldAmount) => {
      callbacks.onContribute?.(projectId, goldAmount);
      if (dialog.open) refresh();
    },
    onSabotage: (projectId) => {
      callbacks.onSabotage?.(projectId);
      if (dialog.open) refresh();
    },
    onRepair: (projectId) => {
      callbacks.onRepair?.(projectId);
      if (dialog.open) refresh();
    },
  };

  refresh();

  const closeBtn = dialog.querySelector<HTMLButtonElement>('button[data-close-jp-dialog]');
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
