/**
 * The Architecture Catalog (📚 in the top bar): every named design in the game, with the ones your city currently
 * shows marked as seen and the rest shown as locked. Filterable by group and by seen / not seen. All computed when it
 * opens (render3d/buildings/designCatalog.ts); nothing is saved.
 */
import { buildDesignCatalog, scanSeenDesignCoords, type DesignGroup } from '../render3d/buildings/designCatalog.ts';
import type { WorldState } from '../sim/engine.ts';
import type { Coord, DistrictArchTheme } from '../types.ts';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const GROUPS: readonly (DesignGroup | 'All')[] = ['All', 'Real-world landmarks', 'Homes & housing', 'Shops & offices', 'Industry & works', 'City styles', 'Civic & transit'];

let dlg: HTMLDialogElement | null = null;
let filterGroup: DesignGroup | 'All' = 'All';
let filterSeen: 'all' | 'seen' | 'unseen' = 'all';
let filterQuery = '';
let seenCache: { key: string; seen: Map<string, Coord[]> } | null = null;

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

function seenDesigns(state: WorldState): Map<string, Coord[]> {
  const key = `${state.structureDirtyVersion}:${state.chosenCivId}`;
  if (seenCache && seenCache.key === key) return seenCache.seen;
  const themeOf = (id: number | null | undefined): DistrictArchTheme => state.districts.find((d) => d.id === id)?.archTheme ?? 'auto_era';
  const seen = scanSeenDesignCoords(state.tiles, state.chosenCivId, themeOf, state.getChosenCiv().era);
  seenCache = { key, seen };
  return seen;
}

function render(state: WorldState, hasJump: boolean): void {
  const d = ensureDialog();
  const all = buildDesignCatalog();
  const seen = seenDesigns(state);
  const found = all.filter((e) => seen.has(e.label)).length;
  const q = filterQuery.trim().toLowerCase();
  const list = all.filter(
    (e) =>
      (filterGroup === 'All' || e.group === filterGroup) &&
      (filterSeen === 'all' || (filterSeen === 'seen') === seen.has(e.label)) &&
      (!q || e.label.toLowerCase().includes(q) || e.detail.toLowerCase().includes(q) || e.group.toLowerCase().includes(q))
  );
  const pct = all.length ? Math.round((found / all.length) * 100) : 0;
  const chips = GROUPS.map((g) => `<button type="button" class="ac-chip" data-ac-group="${esc(g)}" aria-pressed="${g === filterGroup}">${esc(g)}</button>`).join('');
  const seenSel = (['all', 'seen', 'unseen'] as const)
    .map((s) => `<button type="button" class="ac-chip" data-ac-seen="${s}" aria-pressed="${s === filterSeen}">${s === 'all' ? 'Everything' : s === 'seen' ? 'In my city' : 'Not yet seen'}</button>`)
    .join('');
  const cards = list
    .map((e) => {
      const coords = seen.get(e.label);
      const has = Boolean(coords && coords.length > 0);
      const jumpAttr = has && hasJump ? ` data-ac-jump="${coords![0].x},${coords![0].y}" title="Click to fly camera to this building"` : '';
      return `<li class="ac-card ${has ? 'seen' : 'locked'}"${jumpAttr}><strong>${has ? '' : '🔒 '}${esc(e.label)}</strong><span>${esc(e.detail || e.group)}</span><em>${esc(e.group)} · Age ${Math.min(3, Math.max(1, Math.ceil(e.minEra / 2)))}+${has && coords!.length > 1 ? ` · ×${coords!.length}` : ''}${has && hasJump ? ' · 📍 View' : ''}</em></li>`;
    })
    .join('');
  d.innerHTML = `<form method="dialog">
    <div class="ac-head"><h2 id="arch-catalog-title">Architecture Catalog</h2><button type="submit" value="" autofocus aria-label="Close catalog">✕</button></div>
    <p class="ac-note">Your city shows <strong>${found}</strong> of <strong>${all.length}</strong> designs (${pct}%). Select a building and use 🎲 Reroll or 📋 Pick in the Inspector to try the others.</p>
    <div class="ac-filters"><input type="search" id="ac-search-input" placeholder="Search designs, styles, or cities…" value="${esc(filterQuery)}" aria-label="Search architecture catalog" style="width:100%;padding:5px 8px;border-radius:6px;border:1px solid var(--border-subtle);background:rgba(15,23,42,.8);color:var(--text-main);font-size:12px"></div>
    <div class="ac-filters" role="group" aria-label="Filter by group">${chips}</div>
    <div class="ac-filters" role="group" aria-label="Filter by seen">${seenSel}</div>
    <ul class="ac-grid">${cards || '<li class="ac-empty">Nothing matches that filter.</li>'}</ul>
  </form>`;
  const input = d.querySelector<HTMLInputElement>('#ac-search-input');
  if (input) {
    input.oninput = () => {
      filterQuery = input.value;
      const pos = input.selectionStart ?? filterQuery.length;
      render(state, hasJump);
      const nextInput = d.querySelector<HTMLInputElement>('#ac-search-input');
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(pos, pos);
      }
    };
  }
}

export function openArchitectureCatalog(state: WorldState, onJump?: (x: number, y: number) => void): void {
  const d = ensureDialog();
  render(state, Boolean(onJump));
  d.onclick = (e) => {
    const jumpEl = (e.target as HTMLElement).closest<HTMLElement>('[data-ac-jump]');
    if (jumpEl && onJump) {
      const [xs, ys] = (jumpEl.dataset.acJump ?? '').split(',');
      const x = Number(xs), y = Number(ys);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        d.close();
        onJump(x, y);
        return;
      }
    }
    const t = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-ac-group], button[data-ac-seen]');
    if (!t) return;
    e.preventDefault();
    if (t.dataset.acGroup) filterGroup = t.dataset.acGroup as DesignGroup | 'All';
    if (t.dataset.acSeen) filterSeen = t.dataset.acSeen as 'all' | 'seen' | 'unseen';
    render(state, Boolean(onJump));
  };
  if (!d.open) d.showModal();
}
