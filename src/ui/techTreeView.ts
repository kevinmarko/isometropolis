/**
 * Civic Tech Tree tab renderer for the Ages & Progression modal (`src/ui/modals.ts`).
 *
 * Polished after 3-Art-Director / UX review:
 * - Warm gold / dark-navy HUD aesthetic matching `hudArt.css` (gold = active/available/DP currency,
 *   muted emerald = unlocked state, recessed quiet navy = locked with WCAG AA contrast).
 * - Identical T1/T2/T3 grid track widths with dedicated 22px connector columns (`→`).
 * - Complete chip labels (incl. Subway Tunnel & Elevated Rail) with compact Age II/III rush badges.
 * - Handles Age III ("Unlocked by Age") and Sandbox (`infiniteMana`) cleanly so players never waste DP.
 */
import type { WorldState } from '../sim/engine.ts';
import { STRUCTURE_DEFS, TOOL_DEFS } from '../sim/constants.ts';
import { getToolMinEra } from '../sim/smartTools.ts';
import {
  TECH_BRANCH_DEFS,
  TECH_BRANCH_ORDER,
  TECH_NODES,
  TECH_POP_THRESHOLDS,
  canUnlockTechNode,
  computeDevPointsBreakdown,
  hasUnlockedTech,
  isNodeCoveredByEra,
  isTechTreeActive,
} from '../sim/techTree.ts';
import type { TechNodeId } from '../types.ts';

function esc(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ROMAN = ['', 'I', 'II', 'III'] as const;

export function renderTechTreeHtml(state: WorldState): string {
  const chosen = state.getChosenCiv();
  const enabled = Boolean(chosen.techTreeEnabled);
  const active = isTechTreeActive(state, chosen);
  const rep = computeDevPointsBreakdown(chosen);
  const unlockedCount = chosen.unlockedTechIds?.length ?? 0;
  const nextPop = TECH_POP_THRESHOLDS.find((t) => (chosen.population || 0) < t);
  const popHint = nextPop ? ` (next at ${nextPop.toLocaleString()})` : ' (max)';

  const headerHtml = `
    <div class="tt-header">
      <div class="tt-dp-block">
        <div class="tt-dp-pill ${rep.available > 0 && active ? 'has-dp' : ''}">
          <span class="tt-dp-num">${active ? rep.available : '—'}</span>
          <span class="tt-dp-label">DP Ready</span>
        </div>
        <div class="tt-dp-meta">
          <div class="tt-dp-title">Civic Tech Tree · ${unlockedCount}/${TECH_NODES.length} Specialized <span class="tt-scroll-cue">· 5 branches</span></div>
          <div class="tt-dp-breakdown">
            ${
              enabled
                ? `<span>Earned <strong>${rep.earned}</strong> − Spent <strong>${rep.spent}</strong> = <strong>${rep.available}</strong> ready</span>
                   <span>(Base ${rep.base} · Milestones +${rep.milestones} · Ages +${rep.eraBonus} · Pop +${rep.popBonus}${esc(popHint)})</span>`
                : `<span>Enable to claim <strong>${rep.earned + 1} DP</strong> from your city progress (Milestones +${rep.milestones} · Ages +${rep.eraBonus} · Pop +${rep.popBonus}).</span>`
            }
          </div>
        </div>
      </div>
      <div class="tt-header-actions">
        ${
          state.infiniteMana
            ? `<span class="tt-mode-badge sandbox">Sandbox · All Unlocked</span>`
            : enabled
              ? `<span class="tt-mode-badge active">Active · Early Rush</span>`
              : `<button type="button" class="primary-btn" data-tt-enable="1">Enable Civic Tech Tree</button>`
        }
      </div>
    </div>
  `;

  if (!enabled) {
    return `
      ${headerHtml}
      <div class="tt-disabled-banner">
        <strong>Optional Progression Off for This City</strong>
        <p>Legacy saves, Showcase worlds, and Sandbox runs keep standard Age unlocks by default. Enable the Civic Tech Tree anytime to spend Development Points earned from milestones, population, and Ages to rush Metro, Bullet Rail, Clean Fusion, Gigafactories, or Early Warning networks a full Age early.</p>
      </div>
    `;
  }

  const branchRows = TECH_BRANCH_ORDER.map((branchId) => {
    const bDef = TECH_BRANCH_DEFS[branchId];
    const nodes = TECH_NODES.filter((n) => n.branch === branchId).sort((a, b) => a.tier - b.tier);
    const branchUnlocked = nodes.filter((n) => hasUnlockedTech(chosen, n.id) || isNodeCoveredByEra(chosen, n)).length;

    const trackCells: string[] = [];
    nodes.forEach((node, idx) => {
      const unlocked = hasUnlockedTech(chosen, node.id);
      const coveredByAge = !unlocked && isNodeCoveredByEra(chosen, node);
      const check = canUnlockTechNode(state, chosen, node.id);
      const canRush = check.ok && !coveredByAge && !state.infiniteMana;
      const cls = unlocked || coveredByAge ? 'is-unlocked' : canRush ? 'is-available' : 'is-locked';

      const structChips = node.structures.map((st) => {
        const minEra = STRUCTURE_DEFS[st]?.minEra ?? 1;
        const rushTag = minEra > chosen.era ? `<span class="tt-chip-age">Age ${ROMAN[minEra]}</span>` : '';
        return `<span class="tt-struct-chip">${esc(STRUCTURE_DEFS[st]?.label ?? st)}${rushTag}</span>`;
      });
      const toolChips = (node.extraTools ?? [])
        .filter((tid) => tid !== 'civ_metro') // civ_metro duplicates metro_station label
        .map((tid) => {
          const minEra = getToolMinEra(tid);
          const rushTag = minEra > chosen.era ? `<span class="tt-chip-age">Age ${ROMAN[minEra]}</span>` : '';
          const label = TOOL_DEFS[tid]?.shortLabel ?? TOOL_DEFS[tid]?.label ?? tid;
          return `<span class="tt-struct-chip">${esc(label)}${rushTag}</span>`;
        });
      const tags = [...structChips, ...toolChips].join('');

      const costTop = unlocked
        ? `<span class="tt-node-cost">Paid · ${node.costDp} DP</span>`
        : coveredByAge
          ? `<span class="tt-node-cost">Age ${ROMAN[chosen.era]}</span>`
          : canRush
            ? ''
            : `<span class="tt-node-cost">${node.costDp} DP</span>`;

      const eraMet = chosen.era >= node.minEra;
      const footer = unlocked
        ? `<span class="tt-state-tag unlocked">✓ Unlocked</span>`
        : coveredByAge
          ? `<span class="tt-state-tag unlocked">✓ Unlocked by Age</span>`
          : canRush
            ? `<button type="button" class="tt-unlock-btn" data-tt-unlock="${node.id}">Unlock · ${node.costDp} DP</button>`
            : `<span class="tt-state-tag locked">${esc(check.reason ?? 'Locked')}</span>`;

      trackCells.push(`
        <article class="tt-node ${cls}">
          <div class="tt-node-top">
            <span class="tt-node-tier ${eraMet ? 'era-met' : ''}">T${node.tier} · Age ${node.minEra}+</span>
            ${costTop}
          </div>
          <div class="tt-node-title">${node.icon} ${esc(node.name)}</div>
          <div class="tt-node-perk">${esc(node.perkSummary)}</div>
          <div class="tt-struct-list">${tags}</div>
          <div class="tt-node-foot">${footer}</div>
        </article>
      `);
      if (idx < nodes.length - 1) {
        trackCells.push(`<div class="tt-connector ${unlocked || coveredByAge ? 'lit' : ''}" aria-hidden="true">→</div>`);
      }
    });

    return `
      <section class="tt-branch" style="--branch-accent:${bDef.accent}">
        <div class="tt-branch-head">
          <div class="tt-branch-name">${bDef.icon} ${esc(bDef.name)}</div>
          <div class="tt-branch-sub">${esc(bDef.tagline)}</div>
          <div class="tt-branch-prog">${branchUnlocked}/${nodes.length} nodes</div>
          <div class="tt-branch-bar"><span style="width:${Math.round((branchUnlocked / nodes.length) * 100)}%"></span></div>
        </div>
        <div class="tt-track">${trackCells.join('')}</div>
      </section>
    `;
  }).join('');

  return `${headerHtml}<div class="tt-grid">${branchRows}</div>`;
}

export function wireTechTreeInteractions(
  container: HTMLElement,
  deps: {
    getState: () => WorldState;
    onMutated: (msg: string) => void;
    rerender: () => void;
  }
): void {
  container.querySelectorAll<HTMLButtonElement>('[data-tt-enable]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const state = deps.getState();
      state.setTechTreeEnabled(true);
      deps.onMutated('Civic Tech Tree enabled! Spend Development Points to rush specializations early.');
      deps.rerender();
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-tt-unlock]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nodeId = btn.dataset.ttUnlock as TechNodeId | undefined;
      if (!nodeId) return;
      const state = deps.getState();
      const res = state.unlockTechNode(nodeId);
      deps.onMutated(res.message);
      deps.rerender();
    });
  });
}
