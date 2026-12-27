/**
 * "Pick…" in the Living Inspector: a side panel listing the designs this lot can take. Clicking or focusing one tries it
 * on the real building (`WorldState.previewLotDesign`: free, not saved, no undo step) and "Use this design" pays for it
 * through `WorldState.setLotDesignSeed`, the same as a Reroll. Close and Escape put the old look back.
 *
 * The panel is not modal, so the map stays in view and the game keeps running behind it. It closes itself when the lot
 * is demolished or rebuilt, and main.ts closes it when another world is loaded or Photo Mode starts. Each design's seed
 * comes from render3d/buildings/designCatalog.ts `lotDesignOptions`.
 */
import { tileStyleEra } from '../render/styleEra.ts';
import { describeLotDesign, lotDesignOptions, scanSeenDesigns } from '../render3d/buildings/designCatalog.ts';
import { preloadAllCatalogPacks } from '../render3d/buildings/catalogLoader.ts';
import { savedDesignSeed } from '../sim/designSeed.ts';
import { getMultiTileSize } from '../sim/constants.ts';
import { LOT_DESIGN_COST, type WorldState } from '../sim/engine.ts';
import type { DistrictArchTheme } from '../types.ts';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** How often the open panel checks that its lot is still there. */
const WATCH_MS = 250;

let closeOpenPanel: ((restoreFocus?: boolean) => void) | null = null;

/**
 * Closes the panel, if open, and puts the lot's saved look back. Pass false when the screen under it is going away
 * too: handing focus back to a "Pick…" button that is now hidden or stale would mute the game's keys.
 */
export function closeLotDesignPicker(restoreFocus = true): void {
  closeOpenPanel?.(restoreFocus);
}

function matches(selector: string): boolean {
  try {
    return document.querySelector(selector) !== null;
  } catch {
    return false; // a browser without the pseudo-class
  }
}

/**
 * Opens the picker for the finished building at (x, y). `onChange` runs after a design is bought, or when the panel
 * closes because the lot changed (to refresh the inspector).
 */
export function openLotDesignPicker(getState: () => WorldState, x: number, y: number, onChange: () => void): void {
  closeLotDesignPicker();
  void preloadAllCatalogPacks();
  const state = getState();
  const t = state.tiles[y]?.[x];
  if (!t) return;
  const ox = t.multiTileOrigin ? t.multiTileOrigin.x : x;
  const oy = t.multiTileOrigin ? t.multiTileOrigin.y : y;
  const origin = state.tiles[oy]?.[ox];
  if (!origin || origin.ownerCivId !== state.chosenCivId || origin.buildProgress < 100) return;
  const structure = origin.structure;
  const sz = getMultiTileSize(origin);
  const civ = state.getCiv(origin.ownerCivId);
  const era = tileStyleEra(origin.structureEra || civ?.era || 1, ox, oy);
  const distThemes = new Map<number, DistrictArchTheme>();
  for (let i = 0; i < state.districts.length; i++) {
    const dist = state.districts[i];
    if (dist.archTheme) distThemes.set(dist.id, dist.archTheme);
  }
  const theme = (origin.districtId != null ? distThemes.get(origin.districtId) : undefined) ?? 'auto_era';
  const options = lotDesignOptions(structure, state.tiles, ox, oy, sz.w, sz.h, era, origin.level, theme);
  // What the city already shows, taken before anything is tried on.
  const seen = options.length > 0 ? scanSeenDesigns(state.tiles, state.chosenCivId, (id) => (id != null ? distThemes.get(id) ?? 'auto_era' : 'auto_era'), state.getChosenCiv().era) : new Set<string>();

  const panel = document.createElement('aside');
  panel.id = 'lot-design-dialog';
  panel.className = 'lot-design-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.setAttribute('aria-labelledby', 'lot-design-title');
  const price = state.infiniteMana ? '' : ` (${LOT_DESIGN_COST}🪙)`;
  const costNote = state.infiniteMana ? 'Free (Infinite Mana).' : `Trying is free. Keeping a design costs ${LOT_DESIGN_COST}🪙.`;
  panel.innerHTML = `<h2 id="lot-design-title">Pick Architecture</h2>
    <p class="ld-note">${options.length > 0 ? `${options.length} designs fit this lot. Pick one to see it on the building. ${costNote}` : 'This building has one fixed look, so there is nothing to pick.'}</p>
    <ul class="ld-list"></ul>
    <p class="ld-note ld-status" role="status"></p>
    <div class="ld-foot">
      <button type="button" data-ld="close">Close</button>
      ${options.length > 0 ? `<button type="button" data-ld="use" disabled>Use this design${price}</button>` : ''}
    </div>`;
  const list = panel.querySelector<HTMLUListElement>('.ld-list')!;
  const status = panel.querySelector<HTMLElement>('.ld-status')!;
  const useBtn = panel.querySelector<HTMLButtonElement>('button[data-ld="use"]');
  const closeBtn = panel.querySelector<HTMLButtonElement>('button[data-ld="close"]')!;

  /** The design being tried on; null while the lot shows its saved look untouched. */
  let chosenSeed: number | null = null;
  let shownSaved = -1;

  const renderRows = (): void => {
    shownSaved = savedDesignSeed(origin);
    const currentLabel = describeLotDesign(structure, state.tiles, ox, oy, sz.w, sz.h, era, origin.level, theme, shownSaved)?.label ?? null;
    list.innerHTML = options
      .map((o) => {
        const isCur = currentLabel ? o.label === currentLabel : o.seed === shownSaved;
        // The current row tries on the saved seed itself, so it looks exactly as the lot does now.
        const seed = isCur ? shownSaved : o.seed;
        const tag = isCur ? '<span class="ld-now">current</span>' : seen.has(o.label) ? '' : '<span class="ld-now">✨ New</span>';
        return `<li><button type="button" data-seed="${seed}" aria-pressed="${chosenSeed === seed}"${isCur ? ' aria-current="true"' : ''}>
          <span class="ld-name">${esc(o.label)}</span><span class="ld-detail">${esc(o.detail)}</span>${tag}
        </button></li>`;
      })
      .join('');
    if (useBtn) useBtn.disabled = chosenSeed === null || chosenSeed === shownSaved;
  };

  const tryOn = (target: EventTarget | null): void => {
    const row = (target as HTMLElement | null)?.closest?.<HTMLButtonElement>('button[data-seed]');
    if (!row) return;
    const seed = Number(row.dataset.seed);
    if (seed === chosenSeed) return;
    // The current design needs no preview: taking the preview off shows it.
    const res = state.previewLotDesign(ox, oy, seed === shownSaved ? null : seed);
    status.textContent = res.ok ? '' : res.reason ?? '';
    if (!res.ok) {
      if (useBtn) useBtn.disabled = chosenSeed === null || chosenSeed === shownSaved;
      return;
    }
    chosenSeed = seed;
    for (const b of list.querySelectorAll<HTMLButtonElement>('button[data-seed]')) b.setAttribute('aria-pressed', String(b === row));
    if (useBtn) useBtn.disabled = seed === shownSaved;
  };

  const opener = document.activeElement as HTMLElement | null;
  let watch: ReturnType<typeof setInterval> | null = null;

  const close = (restoreFocus = true): void => {
    if (closeOpenPanel !== close) return;
    closeOpenPanel = null;
    if (watch !== null) clearInterval(watch);
    window.removeEventListener('keydown', onKey, true);
    state.previewLotDesign(ox, oy, null);
    const activeInside = typeof panel.contains === 'function' && panel.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    panel.remove();
    if (restoreFocus && opener?.isConnected) opener.focus();
    else activeInside?.blur();
  };

  // Escape reaches the panel before the game's own Escape, unless a dialog or a menu is open on top of it.
  function onKey(e: KeyboardEvent): void {
    if (e.key !== 'Escape' || matches('dialog:modal') || matches('[popover]:not([popover="manual"]):popover-open')) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }

  panel.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target.closest('button[data-ld="close"]')) {
      close();
      return;
    }
    if (target.closest('button[data-ld="use"]')) {
      if (chosenSeed === null) return;
      const res = state.setLotDesignSeed(ox, oy, chosenSeed);
      if (!res.ok) {
        status.textContent = res.reason ?? '';
        if (res.reason) state.addChronicle(res.reason, 'warn', { x: ox, y: oy });
        return;
      }
      close();
      onChange();
      return;
    }
    tryOn(target);
  });
  panel.addEventListener('focusin', (e) => tryOn(e.target));

  renderRows();
  (document.querySelector('.viewport-wrap') ?? document.body).appendChild(panel);
  closeOpenPanel = close;
  window.addEventListener('keydown', onKey, true);
  watch = setInterval(() => {
    const lot = getState() === state ? state.tiles[oy]?.[ox] : undefined;
    const sameOrigin = lot ? (lot.multiTileOrigin ? lot.multiTileOrigin.x === ox && lot.multiTileOrigin.y === oy : true) : false;
    if (!lot || !sameOrigin || lot.structure !== structure || lot.ownerCivId !== state.chosenCivId || lot.buildProgress < 100) {
      close();
      onChange();
      return;
    }
    // A Reroll, an undo or a redo changed things behind the panel: show the saved look and mark it again.
    const previewLost = chosenSeed !== null && chosenSeed !== shownSaved && state.activeLotPreview() === null;
    if (previewLost || savedDesignSeed(lot) !== shownSaved) {
      chosenSeed = null;
      state.previewLotDesign(ox, oy, null);
      renderRows();
    }
  }, WATCH_MS);
  closeBtn.focus();
}
