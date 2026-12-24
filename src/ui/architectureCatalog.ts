/**
 * The Architecture Catalog (📚 in the top bar): every named design in the game, with the ones your city currently
 * shows marked as seen and the rest shown as locked. Filterable by group and by seen / not seen. All computed when it
 * opens (render3d/buildings/designCatalog.ts); nothing is saved.
 */
import { buildDesignCatalog, scanSeenDesignCoords, type DesignEntry, type DesignGroup } from '../render3d/buildings/designCatalog.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import type { WorldState } from '../sim/engine.ts';
import type { Coord, DistrictArchTheme } from '../types.ts';
import { wireDialogFallback } from './a11yFallbacks.ts';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const GROUPS: readonly (DesignGroup | 'All')[] = ['All', 'Real-world landmarks', 'Homes & housing', 'Shops & offices', 'Industry & works', 'City styles', 'Civic & transit', 'Nightlife & lofts'];

/** The first age that draws `styleEra` (render/styleEra.ts: Age I draws look 1, Age II looks 2-3, Age III looks 4-5). */
export function ageForStyleEra(styleEra: number): 1 | 2 | 3 {
  if (styleEra <= 1) return 1;
  return styleEra <= 3 ? 2 : 3;
}

/** The first age a design can be seen: its look is drawn and at least one building that wears it can be built. */
function firstAgeOf(entry: DesignEntry): number {
  return Math.max(ageForStyleEra(entry.minEra), Math.min(...entry.structures.map((st) => STRUCTURE_DEFS[st].minEra)));
}

let dlg: HTMLDialogElement | null = null;
let filterGroup: DesignGroup | 'All' = 'All';
let filterSeen: 'all' | 'seen' | 'unseen' = 'all';
let filterQuery = '';
let seenCache: { state: WorldState; tiles: WorldState['tiles']; key: string; seen: Map<string, Coord[]> } | null = null;
const jumpCursorByLabel = new Map<string, number>();

function ensureDialog(): HTMLDialogElement {
  if (dlg && document.body.contains(dlg)) return dlg;
  dlg = document.createElement('dialog');
  dlg.id = 'arch-catalog-dialog';
  dlg.className = 'arch-catalog-dialog';
  dlg.setAttribute('aria-labelledby', 'arch-catalog-title');
  dlg.setAttribute('closedby', 'any');
  const chips = GROUPS.map((g) => `<button type="button" class="ac-chip" data-ac-group="${esc(g)}" aria-pressed="${g === filterGroup}">${esc(g)}</button>`).join('');
  const seenSel = (['all', 'seen', 'unseen'] as const)
    .map((s) => `<button type="button" class="ac-chip" data-ac-seen="${s}" aria-pressed="${s === filterSeen}">${s === 'all' ? 'Everything' : s === 'seen' ? 'In my city' : 'Not yet seen'}</button>`)
    .join('');
  dlg.innerHTML = `<form method="dialog">
    <div class="ac-head"><h2 id="arch-catalog-title">Architecture Catalog</h2><button type="button" data-ac-close="1" autofocus aria-label="Close catalog">✕</button></div>
    <p class="ac-note" id="ac-note"></p>
    <div class="ac-filters"><input type="search" id="ac-search-input" placeholder="Search designs, styles, or cities…" aria-label="Search architecture catalog" style="width:100%;padding:5px 8px;border-radius:6px;border:1px solid var(--border-subtle);background:rgba(15,23,42,.8);color:var(--text-main);font-size:12px"></div>
    <div class="ac-filters" role="group" aria-label="Filter by group">${chips}</div>
    <div class="ac-filters" role="group" aria-label="Filter by seen">${seenSel}</div>
    <ul class="ac-grid" id="ac-grid"></ul>
  </form>`;
  document.body.appendChild(dlg);
  wireDialogFallback(dlg);
  return dlg;
}

function seenDesigns(state: WorldState): Map<string, Coord[]> {
  const era = state.getChosenCiv().era;
  const themesKey = state.districts.map((dist) => `${dist.id}:${dist.archTheme ?? ''}`).join(',');
  const key = `${state.structureDirtyVersion}:${state.renderDirtyVersion}:${state.chosenCivId}:${era}:${themesKey}`;
  if (seenCache && seenCache.state === state && seenCache.tiles === state.tiles && seenCache.key === key) {
    return seenCache.seen;
  }
  const distThemes = new Map<number, DistrictArchTheme>();
  for (let i = 0; i < state.districts.length; i++) {
    const dist = state.districts[i];
    if (dist.archTheme) distThemes.set(dist.id, dist.archTheme);
  }
  const themeOf = (id: number | null | undefined): DistrictArchTheme => (id != null ? distThemes.get(id) ?? 'auto_era' : 'auto_era');
  const seen = scanSeenDesignCoords(state.tiles, state.chosenCivId, themeOf, era);
  seenCache = { state, tiles: state.tiles, key, seen };
  return seen;
}

function updateGrid(state: WorldState, hasJump: boolean): void {
  const d = ensureDialog();
  const all = buildDesignCatalog();
  const seen = seenDesigns(state);
  const found = all.filter((e) => seen.has(e.label)).length;
  const pct = all.length ? Math.round((found / all.length) * 100) : 0;
  const noteEl = d.querySelector<HTMLElement>('#ac-note');
  if (noteEl) {
    noteEl.innerHTML = `Your city shows <strong>${found}</strong> of <strong>${all.length}</strong> designs (${pct}%). Select a building and use 🎲 Reroll or 📋 Pick in the Inspector to try the others.`;
  }
  for (const btn of d.querySelectorAll<HTMLButtonElement>('button[data-ac-group]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.acGroup === filterGroup));
  }
  for (const btn of d.querySelectorAll<HTMLButtonElement>('button[data-ac-seen]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.acSeen === filterSeen));
  }
  const q = filterQuery.trim().toLowerCase();
  const list = all.filter(
    (e) =>
      (filterGroup === 'All' || e.group === filterGroup) &&
      (filterSeen === 'all' || (filterSeen === 'seen') === seen.has(e.label)) &&
      (!q || e.label.toLowerCase().includes(q) || e.detail.toLowerCase().includes(q) || e.group.toLowerCase().includes(q))
  );
  const cards = list
    .map((e) => {
      const coords = seen.get(e.label);
      const has = Boolean(coords && coords.length > 0);
      const meta = `<span>${esc(e.detail || e.group)}</span><em>${esc(e.group)} · Age ${firstAgeOf(e)}+${has && coords!.length > 1 ? ` · ×${coords!.length}` : ''}${has && hasJump ? ' · 📍 View' : ''}</em>`;
      if (has && hasJump) {
        return `<li class="ac-card seen"><button type="button" class="ac-card-btn" data-ac-label="${esc(e.label)}" title="Click to fly camera to this building" style="display:flex;flex-direction:column;gap:inherit;width:100%;padding:0;background:none;border:0;color:inherit;text-align:inherit;font:inherit;cursor:pointer"><strong>${esc(e.label)}</strong>${meta}</button></li>`;
      }
      return `<li class="ac-card ${has ? 'seen' : 'locked'}"><strong>${has ? '' : '🔒 '}${esc(e.label)}</strong>${meta}</li>`;
    })
    .join('');
  const grid = d.querySelector<HTMLElement>('#ac-grid');
  if (grid) grid.innerHTML = cards || '<li class="ac-empty">Nothing matches that filter.</li>';
}

export function openArchitectureCatalog(state: WorldState, onJump?: (x: number, y: number) => void): void {
  const d = ensureDialog();
  const input = d.querySelector<HTMLInputElement>('#ac-search-input');
  if (input) {
    input.value = filterQuery;
    input.oninput = () => {
      filterQuery = input.value;
      updateGrid(state, Boolean(onJump));
    };
    input.onkeydown = (e) => {
      if (e.key === 'Enter') e.preventDefault();
    };
  }
  updateGrid(state, Boolean(onJump));
  d.onclick = (e) => {
    const closeEl = (e.target as HTMLElement).closest<HTMLElement>('[data-ac-close]');
    if (closeEl) {
      d.close();
      return;
    }
    const jumpEl = (e.target as HTMLElement).closest<HTMLElement>('[data-ac-label]');
    if (jumpEl && onJump) {
      const lbl = jumpEl.dataset.acLabel;
      const coords = lbl ? seenDesigns(state).get(lbl) : undefined;
      if (coords && coords.length > 0) {
        const idx = jumpCursorByLabel.get(lbl!) ?? 0;
        const pt = coords[idx % coords.length];
        jumpCursorByLabel.set(lbl!, (idx + 1) % coords.length);
        d.close();
        onJump(pt.x, pt.y);
        return;
      }
    }
    const t = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-ac-group], button[data-ac-seen]');
    if (!t) return;
    e.preventDefault();
    if (t.dataset.acGroup) filterGroup = t.dataset.acGroup as DesignGroup | 'All';
    if (t.dataset.acSeen) filterSeen = t.dataset.acSeen as 'all' | 'seen' | 'unseen';
    updateGrid(state, Boolean(onJump));
  };
  if (!d.open) d.showModal();
}
