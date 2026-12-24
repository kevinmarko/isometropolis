/**
 * The Quick Tool Finder popover (Find button, Ctrl/⌘+K): search as you type, arrow keys to move, Enter or a click to
 * arm a tool, or to open a map layer or window (paletteActions.ts). An empty box lists the recently used tools.
 *
 * The list is a listbox the search box points into with `aria-activedescendant`, so focus stays in the box. After any
 * choice nothing is left focused: main.ts gives the keys to a focused button, so WASD and the tool keys would go dead.
 */
import { ERA_DEFS, TOOL_DEFS } from '../sim/constants.ts';
import { SMART_CATEGORIES, getSmartCategoryForTool, getToolMinEra, type ToolSearchHit } from '../sim/smartTools.ts';
import type { EraId, ToolId } from '../types.ts';
import { PALETTE_ACTIONS, runPaletteAction, searchPalette, type PaletteAction, type PaletteHit } from './paletteActions.ts';
import { formatToolCost, isPricedPerTile, type ToolCost } from './toolCost.ts';

/** A modal dialog (City Hall, a dilemma, ...). The underground bar and follow card are manual popovers, not these. */
const MODAL_DIALOG = 'dialog[open]:not([popover])';
/** Input types that take no typed text. */
const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'range', 'submit', 'reset', 'color', 'file']);

/** The next unlocked row in direction `delta`, wrapping around; -1 when there is none. `active` -1 = nothing yet. */
export function movePaletteSelection(active: number, delta: 1 | -1, locked: readonly boolean[]): number {
  const n = locked.length;
  let i = active;
  for (let step = 0; step < n; step++) {
    i = i < 0 ? (delta === 1 ? 0 : n - 1) : (i + delta + n) % n;
    if (!locked[i]) return i;
  }
  return -1;
}

/** Whether this key press should open the palette. */
export function shouldOpenPalette(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>,
  ctx: { modalOpen: boolean; photoMode: boolean; typingElsewhere: boolean }
): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'k') return false;
  return !ctx.modalOpen && !ctx.photoMode && !ctx.typingElsewhere;
}

/** True while Photo Mode or a modal dialog owns the screen: the palette must neither open nor arm anything. */
export function isPaletteBlockedByScreen(): boolean {
  return (
    Boolean(document.querySelector?.(MODAL_DIALOG)) || document.body?.classList?.contains('photo-mode') === true
  );
}

function isTextBox(el: Element | null): boolean {
  if (!el) return false;
  if ((el as HTMLElement).isContentEditable || el.tagName === 'TEXTAREA') return true;
  return el.tagName === 'INPUT' && !NON_TEXT_INPUTS.has(((el as HTMLInputElement).type || 'text').toLowerCase());
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export interface ToolPaletteDeps {
  era(): EraId;
  activate(t: ToolId): void;
  isBlocked(): boolean;
  /** What one click with the tool costs now; null for free. */
  cost?(t: ToolId): ToolCost | null;
  /** Recently used tools, newest first. */
  recent?(): ToolId[];
}

const ACTION_KINDS: Record<PaletteAction['kind'], string> = {
  overlay: 'Map layer',
  dialog: 'Window',
  studio: 'Studio',
  command: 'Action',
};

/** "Shift+6" as the badge "⇧6". */
function keyBadge(key: string): string {
  return key ? ` <kbd class="tool-search-key">${esc(key.replace('Shift+', '⇧'))}</kbd>` : '';
}

type Popover = HTMLElement & { showPopover?: () => void; hidePopover?: () => void };

export class ToolPalette {
  private readonly pop: Popover;
  private readonly input: HTMLInputElement;
  private readonly results: HTMLElement;
  private readonly deps: ToolPaletteDeps;
  private hits: PaletteHit[] = [];
  private active = -1;

  constructor(pop: HTMLElement, input: HTMLInputElement, results: HTMLElement, deps: ToolPaletteDeps) {
    this.pop = pop;
    this.input = input;
    this.results = results;
    this.deps = deps;
    this.stateToolCount();

    input.addEventListener?.('input', () => this.search());
    input.addEventListener?.('keydown', (e) => this.onKey(e as KeyboardEvent));
    results.addEventListener?.('click', (e) => this.onClick(e));
    // A pressed row must not take focus from the search box, or arrows and typing stop working after a locked row.
    results.addEventListener?.('mousedown', (e) => {
      if (this.rowAt(e)) e.preventDefault();
    });
    pop.addEventListener?.('toggle', (e: Event) => {
      const newState = (e as { newState?: string }).newState;
      const isOpen = newState ? newState === 'open' : Boolean(pop.matches?.(':popover-open, .\\:popover-open'));
      input.setAttribute?.('aria-expanded', String(isOpen));
      if (!isOpen) return;
      if (deps.isBlocked()) {
        this.hide();
        return;
      }
      this.search();
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => input.focus?.());
      else input.focus?.();
    });
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('keydown', (e: KeyboardEvent) => {
        const focused = document.activeElement;
        const ctx = {
          modalOpen: deps.isBlocked(),
          photoMode: document.body?.classList?.contains('photo-mode') === true,
          typingElsewhere: focused !== input && isTextBox(focused),
        };
        if (!shouldOpenPalette(e, ctx)) return;
        e.preventDefault();
        this.open();
      });
    }
  }

  open(): void {
    if (this.deps.isBlocked()) return;
    try {
      this.pop.showPopover?.();
    } catch {
      // Already open
    }
    this.search();
    this.input.focus?.();
  }

  /** The label and the Find button name how many tools there are, so the number can never go stale. */
  private stateToolCount(): void {
    const all = `Search all ${Object.keys(TOOL_DEFS).length} tools`;
    const label = this.pop.querySelector?.('label[for="tool-quick-search"]');
    if (label) label.textContent = all;
    const railBtn = typeof document !== 'undefined' ? document.getElementById?.('rail-btn-search') : null;
    if (railBtn) railBtn.title = `Quick Tool Finder — ${all} (Ctrl/⌘+K)`;
  }

  private search(): void {
    const query = (this.input.value ?? '').trim();
    this.hits = query ? searchPalette(query, this.deps.era()) : this.recentHits();
    this.active = movePaletteSelection(-1, 1, this.locked());
    this.draw();
  }

  private recentHits(): PaletteHit[] {
    const era = this.deps.era();
    return (this.deps.recent?.() ?? []).map((id) => {
      const def = TOOL_DEFS[id];
      const tool: ToolSearchHit = {
        tool: id,
        label: def.shortLabel || def.label,
        icon: def.icon,
        category: getSmartCategoryForTool(id),
        unlocked: era >= getToolMinEra(id),
      };
      return { type: 'tool', tool };
    });
  }

  private locked(): boolean[] {
    return this.hits.map((h) => h.type === 'tool' && !h.tool.unlocked);
  }

  private draw(): void {
    const query = (this.input.value ?? '').trim();
    const hint =
      '<div class="tool-search-empty">Type a word to find any tool, map layer or window: bridge, subway, hospital, traffic, budget, photo.</div>';
    if (this.hits.length === 0) {
      this.results.innerHTML = query ? `<div class="tool-search-empty">Nothing matches "${esc(query)}".</div>` : hint;
    } else {
      const rows = this.hits.map((h, i) => (h.type === 'tool' ? this.rowHtml(h.tool, i) : this.actionHtml(h.action, i)));
      const heading = '<div class="tool-search-heading" role="presentation">Recent tools</div>';
      this.results.innerHTML = query ? rows.join('') : heading + rows.join('') + hint;
      this.results.querySelector?.<HTMLElement>(`#tool-search-opt-${this.active}`)?.scrollIntoView?.({ block: 'nearest' });
    }
    if (this.active < 0) this.input.removeAttribute?.('aria-activedescendant');
    else this.input.setAttribute?.('aria-activedescendant', `tool-search-opt-${this.active}`);
  }

  private rowHtml(h: ToolSearchHit, i: number): string {
    const cat = SMART_CATEGORIES[h.category];
    const lock = h.unlocked ? '' : ' data-era-locked="true" aria-disabled="true"';
    const note = h.unlocked
      ? `${cat.icon} ${esc(cat.railLabel)}`
      : `🔒 Needs ${esc(ERA_DEFS[getToolMinEra(h.tool)].name.split(':')[0])}`;
    const def = TOOL_DEFS[h.tool];
    const cost = this.deps.cost?.(h.tool);
    const price = cost ? `<span class="tool-search-cost">${formatToolCost(cost, isPricedPerTile(h.tool))}</span>` : '';
    return `<button type="button" role="option" tabindex="-1" id="tool-search-opt-${i}" class="tool-search-hit" aria-selected="${i === this.active}" data-search-tool="${h.tool}"${lock} title="${esc(def.description)}">
          <span><span aria-hidden="true">${h.icon}</span> ${esc(h.label)}${keyBadge(def.shortcut)}</span>
          <span class="tool-search-meta">${price}<span class="tool-search-cat">${note}</span></span>
        </button>`;
  }

  private actionHtml(a: PaletteAction, i: number): string {
    return `<button type="button" role="option" tabindex="-1" id="tool-search-opt-${i}" class="tool-search-hit" aria-selected="${i === this.active}" data-search-action="${a.id}">
          <span><span aria-hidden="true">${a.icon}</span> ${esc(a.label)}${keyBadge(a.hotkey ?? '')}</span>
          <span class="tool-search-meta"><span class="tool-search-cat">${ACTION_KINDS[a.kind]}</span></span>
        </button>`;
  }

  private move(delta: 1 | -1): void {
    const next = movePaletteSelection(this.active, delta, this.locked());
    if (next < 0) return;
    this.active = next;
    this.draw();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault?.();
      this.move(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Enter') {
      e.preventDefault?.();
      const hit = this.hits[this.active];
      if (hit?.type === 'action') this.run(hit.action);
      else if (hit?.tool.unlocked) this.choose(hit.tool.tool);
    }
  }

  private rowAt(e: Event): HTMLButtonElement | null {
    const target = e.target as HTMLElement | null;
    return (
      (typeof target?.closest === 'function'
        ? target.closest<HTMLButtonElement>('button[data-search-tool], button[data-search-action]')
        : null) ?? (target?.dataset?.searchTool || target?.dataset?.searchAction ? (target as HTMLButtonElement) : null)
    );
  }

  private onClick(e: Event): void {
    const btn = this.rowAt(e);
    const action = PALETTE_ACTIONS.find((a) => a.id === btn?.dataset?.searchAction);
    if (action) {
      this.run(action);
      return;
    }
    const tool = btn?.dataset?.searchTool as ToolId | undefined;
    // A locked row stays where it is: it says which age it needs, and arming it could only fail on the map.
    if (!tool || btn?.dataset?.eraLocked === 'true') return;
    this.choose(tool);
  }

  private choose(tool: ToolId): void {
    if (this.deps.isBlocked()) {
      this.hide();
      return;
    }
    this.deps.activate(tool);
    this.forgetQuery();
    this.hide();
    this.dropFocus();
  }

  /** A pick is finished with: the next open starts on Recent Tools. Closing without one keeps the words. */
  private forgetQuery(): void {
    this.input.value = '';
  }

  /** Close first, so the window or view being opened gets the focus it asks for. */
  private run(action: PaletteAction): void {
    const blocked = this.deps.isBlocked();
    this.hide();
    if (blocked) return;
    this.forgetQuery();
    this.dropFocus();
    runPaletteAction(action, document);
  }

  private hide(): void {
    try {
      this.pop.hidePopover?.();
    } catch {
      // Already closed
    }
  }

  /** Closing the popover hands focus back to the Find button (or wherever it was); the game needs it on the page. */
  private dropFocus(): void {
    if (typeof document === 'undefined') return;
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body || el.closest?.(MODAL_DIALOG)) return;
    el.blur?.();
  }
}
