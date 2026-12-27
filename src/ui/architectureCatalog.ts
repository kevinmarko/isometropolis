/**
 * The Architecture Catalog (📚 in the top bar): every named design in the game, with the ones your city currently
 * shows marked as seen and the rest shown as locked, with how to get them (catalogHints.ts) and a button that picks
 * the tool. Filterable by group and by seen / not seen. All computed when it opens
 * (render3d/buildings/designCatalog.ts); nothing is saved.
 */
import { tileStyleEra } from '../render/styleEra.ts';
import { buildDesignCatalog, canLotRedesign, describeLotDesign, lotDesignOptions, scanSeenDesignCoords, type DesignGroup } from '../render3d/buildings/designCatalog.ts';
import { preloadAllCatalogPacks } from '../render3d/buildings/catalogLoader.ts';
import { getLandmarkUnlockStatus, getMultiTileSize, isMultiTilePrimary, TOOL_DEFS } from '../sim/constants.ts';
import { effectiveDesignSeed } from '../sim/designSeed.ts';
import type { WorldState } from '../sim/engine.ts';
import type { Coord, DistrictArchTheme, StructureType, Tile, ToolId } from '../types.ts';
import { wireDialogFallback } from './a11yFallbacks.ts';
import { buildHintFor, firstAgeOf, toolForStructure, type BuildHintContext } from './catalogHints.ts';

export { ageForStyleEra } from './catalogHints.ts';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const GROUPS: readonly (DesignGroup | 'All')[] = ['All', 'Real-world landmarks', 'Homes & housing', 'Shops & offices', 'Industry & works', 'City styles', 'Civic & transit', 'Nightlife & lofts'];

/** A city holds only one of each of these (engine.ts refuses a second). */
const ONE_PER_CITY: ReadonlySet<StructureType> = new Set<StructureType>(['mayors_manor', 'mayors_statue', 'grand_central', 'stock_exchange', 'spaceport', 'wonder']);
const AGE_NUMERAL = ['', 'I', 'II', 'III'];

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

/**
 * What a player who already has the one `lot` a city may hold can do to see it as `label`. `locked` is why a new one
 * could not go up now, so nobody demolishes a landmark they cannot build again.
 */
function alreadyBuiltAdvice(state: WorldState, lot: Tile, label: string, locked: string | null): string {
  const { structure: st, x, y, level } = lot;
  const { w, h } = getMultiTileSize(lot);
  const era = tileStyleEra(lot.structureEra || state.getChosenCiv().era, x, y);
  const theme = state.districts.find((d) => d.id === lot.districtId)?.archTheme ?? 'auto_era';
  const seed = effectiveDesignSeed(lot);
  if (lot.buildProgress < 100) {
    if (describeLotDesign(st, state.tiles, x, y, w, h, era, level, theme, seed)?.label === label) {
      return 'You already have one going up: it takes this look when it is finished';
    }
  } else if (
    // the building card shows 📋 Pick by the same rule (main.ts)
    canLotRedesign(st, state.tiles, x, y, w, h, era, level, theme, seed) &&
    lotDesignOptions(st, state.tiles, x, y, w, h, era, level, theme).some((o) => o.label === label)
  ) {
    return 'You already have one: select it and use 📋 Pick to choose this look';
  }
  const rebuild = 'You already have one, and it cannot change to this look: demolish it first, then build it again on another spot';
  return locked ? `${rebuild}. ${locked}` : rebuild;
}

/** The player's age, the tools and whatever holds a building back, for the hints. Asked once per redraw. */
function hintContext(state: WorldState): BuildHintContext {
  const civ = state.getChosenCiv();
  const lots = new Map<StructureType, Tile | undefined>();
  const owned = (st: StructureType): Tile | undefined => {
    if (!lots.has(st)) {
      lots.set(st, state.tiles.flat().find((t) => t.structure === st && t.ownerCivId === civ.id && isMultiTilePrimary(t)));
    }
    return lots.get(st);
  };
  return {
    age: civ.era,
    freeBuild: state.infiniteMana,
    toolFor: toolForStructure,
    blockedFor: (st, entry) => {
      const gate = getLandmarkUnlockStatus(state, civ, st);
      const locked = gate.unlocked ? null : gate.reason;
      const lot = ONE_PER_CITY.has(st) ? owned(st) : undefined;
      return lot ? alreadyBuiltAdvice(state, lot, entry.label, locked) : locked;
    },
  };
}

function updateGrid(state: WorldState, hasJump: boolean, hasArm: boolean): void {
  const d = ensureDialog();
  const all = buildDesignCatalog();
  const seen = seenDesigns(state);
  const found = all.filter((e) => seen.has(e.label)).length;
  const pct = all.length ? Math.round((found / all.length) * 100) : 0;
  const noteEl = d.querySelector<HTMLElement>('#ac-note');
  if (noteEl) {
    const themed = state.districts.some((dist) => (dist.archTheme ?? 'auto_era') !== 'auto_era');
    noteEl.innerHTML = `Your city shows <strong>${found}</strong> of <strong>${all.length}</strong> designs (${pct}%). Each spot gets its own look, so build in a few places, and some buildings can be changed with 🎲 Reroll or 📋 Pick when you select them.${themed ? ' Inside a themed district, many of these looks do not appear.' : ''}`;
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
  const ctx = hintContext(state);
  const cards = list
    .map((e) => {
      const coords = seen.get(e.label);
      const has = Boolean(coords && coords.length > 0);
      const meta = `<span>${esc(e.detail || e.group)}</span><em>${esc(e.group)} · Age ${AGE_NUMERAL[firstAgeOf(e)]}+${has && coords!.length > 1 ? ` · ×${coords!.length}` : ''}${has && hasJump ? ' · 📍 View' : ''}</em>`;
      if (has && hasJump) {
        return `<li class="ac-card seen"><button type="button" class="ac-card-btn" data-ac-label="${esc(e.label)}" title="Click to fly camera to this building" style="display:flex;flex-direction:column;gap:inherit;width:100%;padding:0;background:none;border:0;color:inherit;text-align:inherit;font:inherit;cursor:pointer"><strong>${esc(e.label)}</strong>${meta}</button></li>`;
      }
      if (has) return `<li class="ac-card seen"><strong>${esc(e.label)}</strong>${meta}</li>`;
      const hint = buildHintFor(e, ctx);
      const arm = hasArm && hint.tool
        ? `<button type="button" class="ac-arm" data-ac-arm="${hint.tool}">🔨 Arm Tool: ${esc(TOOL_DEFS[hint.tool].shortLabel)}</button>`
        : '';
      return `<li class="ac-card locked"><strong>🔒 ${esc(e.label)}</strong>${meta}<p class="ac-hint">${esc(hint.text)}</p>${arm}</li>`;
    })
    .join('');
  const grid = d.querySelector<HTMLElement>('#ac-grid');
  if (grid) grid.innerHTML = cards || '<li class="ac-empty">Nothing matches that filter.</li>';
}

export function openArchitectureCatalog(state: WorldState, onJump?: (x: number, y: number) => void, onArm?: (tool: ToolId) => void): void {
  const d = ensureDialog();
  const redraw = (): void => updateGrid(state, Boolean(onJump), Boolean(onArm));
  const input = d.querySelector<HTMLInputElement>('#ac-search-input');
  if (input) {
    input.value = filterQuery;
    input.oninput = () => {
      filterQuery = input.value;
      redraw();
    };
    input.onkeydown = (e) => {
      if (e.key === 'Enter') e.preventDefault();
    };
  }
  redraw();
  void preloadAllCatalogPacks().then(() => {
    if (typeof document !== 'undefined' && document.body.contains(d) && d.open) redraw();
  });
  d.onclick = (e) => {
    const closeEl = (e.target as HTMLElement).closest<HTMLElement>('[data-ac-close]');
    if (closeEl) {
      d.close();
      return;
    }
    const armEl = (e.target as HTMLElement).closest<HTMLElement>('[data-ac-arm]');
    if (armEl && onArm) {
      d.close();
      // closing hands focus back to the button that opened the catalog, which would then take the next key press
      (document.activeElement as HTMLElement | null)?.blur?.();
      onArm(armEl.dataset.acArm as ToolId);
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
    redraw();
  };
  if (!d.open) d.showModal();
}
