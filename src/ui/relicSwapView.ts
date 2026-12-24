/**
 * The museum relic swap chooser as HTML strings, with no DOM: both relics are named before anything moves, and the
 * player picks either one. `modals.ts` puts it in the Pantheon dialog and wires the selects and buttons.
 */
import { EXHIBITION_THEME_LABELS as THEME_LABELS } from '../sim/events.ts';
import { RELIC_SWAP_ENVOY_FEE, previewRelicSwap, relicsInActiveSets } from '../sim/tourism.ts';
import type { ArchaeologicalArtifact, WorldContext } from '../types.ts';
import { esc } from './problemsView.ts';

/** The two relics picked so far; '' while one is not picked. */
export interface RelicSwapChoice {
  giveId: string;
  takeId: string;
}

const named = (a: ArchaeologicalArtifact) => `${a.name} (${THEME_LABELS[a.theme]})`;

/** The sentence under the two choices, and whether the swap can be confirmed. Plain text, not HTML. */
export function relicSwapSummary(
  ctx: WorldContext,
  civId: number,
  targetCivId: number,
  choice: RelicSwapChoice
): { ready: boolean; text: string } {
  const mine = ctx.getCiv(civId)?.archaeology?.artifacts ?? [];
  const breaksSet = relicsInActiveSets(mine).has(choice.giveId) ? ' Giving this relic breaks your museum set.' : '';
  if (!choice.giveId || !choice.takeId) {
    return { ready: false, text: `Choose the relic you give and the relic you ask for.${breaksSet}` };
  }
  const preview = previewRelicSwap(ctx, civId, targetCivId, choice.giveId, choice.takeId);
  if (!preview.ok) return { ready: false, text: preview.reason };
  const target = ctx.getCiv(targetCivId)!;
  return {
    ready: true,
    text: `You give ${named(preview.given)} and receive ${named(preview.received)} from ${target.name}. Envoy fee ${RELIC_SWAP_ENVOY_FEE}🪙, +4 Trust.${breaksSet}`,
  };
}

function relicSelect(
  attr: string,
  label: string,
  relics: readonly ArchaeologicalArtifact[],
  selected: string,
  targetCivId: number
): string {
  const inSet = relicsInActiveSets(relics);
  const options = relics
    .map(
      (a) =>
        `<option value="${esc(a.id)}"${a.id === selected ? ' selected' : ''}>${esc(named(a))}${inSet.has(a.id) ? ' · in a museum set' : ''}</option>`
    )
    .join('');
  return `<label class="insp-k" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><strong>${esc(label)}:</strong>
      <select ${attr}="${targetCivId}"><option value="">Choose a relic…</option>${options}</select></label>`;
}

export function relicSwapChooserHtml(
  ctx: WorldContext,
  civId: number,
  targetCivId: number,
  choice: RelicSwapChoice
): string {
  const mine = ctx.getCiv(civId)?.archaeology?.artifacts ?? [];
  const target = ctx.getCiv(targetCivId);
  const theirs = target?.archaeology?.artifacts ?? [];
  const summary = relicSwapSummary(ctx, civId, targetCivId, choice);
  return `<div class="relic-swap-chooser" style="display:flex;flex-direction:column;gap:6px;margin-top:6px;">
    ${relicSelect('data-relic-swap-give', 'You give', mine, choice.giveId, targetCivId)}
    ${relicSelect('data-relic-swap-take', `You ask ${target?.name ?? 'them'} for`, theirs, choice.takeId, targetCivId)}
    <p class="city-subhint" data-relic-swap-summary aria-live="polite">${esc(summary.text)}</p>
    <div style="display:flex;gap:6px;">
      <button type="button" class="primary-btn" data-relic-swap-confirm="${targetCivId}"${summary.ready ? '' : ' disabled'}>Swap these relics</button>
      <button type="button" class="secondary-btn" data-relic-swap-cancel="${targetCivId}">Cancel</button>
    </div>
  </div>`;
}
