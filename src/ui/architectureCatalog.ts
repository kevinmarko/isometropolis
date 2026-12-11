/**
 * The Architecture Catalog (📚 in the top bar): every named design in the game, with the ones your city currently
 * shows marked as seen and the rest shown as locked. Filterable by group and by seen / not seen. All computed when it
 * opens (render3d/buildings/designCatalog.ts); nothing is saved.
 */
import { buildDesignCatalog, scanSeenDesigns, type DesignGroup } from '../render3d/buildings/designCatalog.ts';
import type { WorldState } from '../sim/engine.ts';
import type { DistrictArchTheme } from '../types.ts';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const GROUPS: readonly (DesignGroup | 'All')[] = ['All', 'Real-world landmarks', 'Homes & housing', 'Shops & offices', 'Industry & works', 'City styles', 'Civic & transit'];

let dlg: HTMLDialogElement | null = null;
let filterGroup: DesignGroup | 'All' = 'All';
let filterSeen: 'all' | 'seen' | 'unseen' = 'all';
let seenCache: { key: string; seen: Set<string> } | null = null;

function ensureDialog(): HTMLDialogElement {
  if (dlg && document.body.contains(dlg)) return dlg;
  dlg = document.createElement('dialog');
  dlg.id = 'arch-catalog-dialog';
  dlg.className = 'arch-catalog-dialog';
  dlg.setAttribute('aria-labelledby', 'arch-catalog-title');
  dlg.setAttribute('closedby', 'any');
  document.body.appendChild(dlg);
  return dlg;
}

function seenDesigns(state: WorldState): Set<string> {
  const key = `${state.structureDirtyVersion}:${state.chosenCivId}`;
  if (seenCache && seenCache.key === key) return seenCache.seen;
  const themeOf = (id: number | null | undefined): DistrictArchTheme => state.districts.find((d) => d.id === id)?.archTheme ?? 'auto_era';
  const seen = scanSeenDesigns(state.tiles, state.chosenCivId, themeOf, state.getChosenCiv().era);
  seenCache = { key, seen };
  return seen;
}

function render(state: WorldState): void {
  const d = ensureDialog();
  const all = buildDesignCatalog();
  const seen = seenDesigns(state);
  const found = all.filter((e) => seen.has(e.label)).length;
  const list = all.filter((e) => (filterGroup === 'All' || e.group === filterGroup) && (filterSeen === 'all' || (filterSeen === 'seen') === seen.has(e.label)));
  const pct = all.length ? Math.round((found / all.length) * 100) : 0;
  const chips = GROUPS.map((g) => `<button type="button" class="ac-chip" data-ac-group="${esc(g)}" aria-pressed="${g === filterGroup}">${esc(g)}</button>`).join('');
  const seenSel = (['all', 'seen', 'unseen'] as const)
    .map((s) => `<button type="button" class="ac-chip" data-ac-seen="${s}" aria-pressed="${s === filterSeen}">${s === 'all' ? 'Everything' : s === 'seen' ? 'In my city' : 'Not yet seen'}</button>`)
    .join('');
  const cards = list
    .map((e) => {
      const has = seen.has(e.label);
      return `<li class="ac-card ${has ? 'seen' : 'locked'}"><strong>${has ? '' : '🔒 '}${esc(e.label)}</strong><span>${esc(e.detail || e.group)}</span><em>${esc(e.group)} · Age ${Math.min(3, Math.max(1, Math.ceil(e.minEra / 2)))}+</em></li>`;
    })
    .join('');
  d.innerHTML = `<form method="dialog">
    <div class="ac-head"><h2 id="arch-catalog-title">Architecture Catalog</h2><button type="submit" value="" autofocus aria-label="Close catalog">✕</button></div>
    <p class="ac-note">Your city shows <strong>${found}</strong> of <strong>${all.length}</strong> designs (${pct}%). Select a building and use 🎲 Reroll or 📋 Pick in the Inspector to try the others.</p>
    <div class="ac-filters" role="group" aria-label="Filter by group">${chips}</div>
    <div class="ac-filters" role="group" aria-label="Filter by seen">${seenSel}</div>
    <ul class="ac-grid">${cards || '<li class="ac-empty">Nothing matches that filter.</li>'}</ul>
  </form>`;
}

export function openArchitectureCatalog(state: WorldState): void {
  const d = ensureDialog();
  render(state);
  d.onclick = (e) => {
    const t = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-ac-group], button[data-ac-seen]');
    if (!t) return;
    e.preventDefault();
    if (t.dataset.acGroup) filterGroup = t.dataset.acGroup as DesignGroup | 'All';
    if (t.dataset.acSeen) filterSeen = t.dataset.acSeen as 'all' | 'seen' | 'unseen';
    render(state);
  };
  if (!d.open) d.showModal();
}
