import {
  COMMAND_CATEGORY_LABELS,
  searchCommands,
  type CommandCategory,
  type CommandEntry,
  type CommandRegistry,
} from '../app/commandRegistry.ts';

export interface CommandPaletteOptions {
  registry: CommandRegistry;
  dialogId?: string;
  limit?: number;
  onBeforeOpen?: () => void;
  onAfterRun?: (entry: CommandEntry) => void;
  onSoundClick?: () => void;
}

export interface CommandPaletteController {
  open: (initialQuery?: string) => void;
  close: () => void;
  toggle: () => void;
  isOpen: () => boolean;
  refresh: () => void;
  runById: (id: string) => boolean;
  destroy: () => void;
}

const FILTER_TABS: ReadonlyArray<{ id: CommandCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'tool', label: 'Tools' },
  { id: 'overlay', label: 'Overlays' },
  { id: 'district', label: 'Districts' },
  { id: 'landmark', label: 'Landmarks' },
  { id: 'problem', label: 'Problems' },
  { id: 'panel', label: 'Panels' },
  { id: 'action', label: 'Actions' },
];

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

export function highlightLabel(label: string, query: string): string {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return esc(label);

  const lower = label.toLowerCase();
  const marks = new Uint8Array(label.length);

  for (const tok of tokens) {
    const idx = lower.indexOf(tok);
    if (idx !== -1) {
      for (let i = idx; i < idx + tok.length && i < marks.length; i++) marks[i] = 1;
      continue;
    }
    const seq: number[] = [];
    let ti = 0;
    for (let i = 0; i < lower.length && ti < tok.length; i++) {
      if (lower[i] === tok[ti]) {
        seq.push(i);
        ti++;
      }
    }
    if (ti === tok.length) {
      for (const pos of seq) marks[pos] = 1;
    }
  }

  let out = '';
  let inMark = false;
  for (let i = 0; i < label.length; i++) {
    const m = marks[i] === 1;
    if (m && !inMark) {
      out += '<mark class="cmd-match">';
      inMark = true;
    } else if (!m && inMark) {
      out += '</mark>';
      inMark = false;
    }
    out += esc(label[i]);
  }
  if (inMark) out += '</mark>';
  return out;
}

/**
 * Mount the accessible native `<dialog>` Command Palette UI onto `#command-palette-dialog`.
 * Supports `closedby="any"` light-dismiss with a Safari/legacy pointer-bounds fallback,
 * Up/Down navigation, Enter execution, category filter chips, and zero key leaks into game hotkeys.
 */
export function mountCommandPalette(opts: CommandPaletteOptions): CommandPaletteController {
  const dialogId = opts.dialogId ?? 'command-palette-dialog';
  const limit = opts.limit ?? 48;
  const dialog = document.getElementById(dialogId) as HTMLDialogElement | null;
  const input = document.getElementById('command-palette-input') as HTMLInputElement | null;
  const list = document.getElementById('command-palette-list') as HTMLUListElement | null;
  const filtersEl = document.getElementById('command-palette-filters') as HTMLElement | null;
  const statusEl = document.getElementById('command-palette-status') as HTMLElement | null;
  const closeBtn = document.getElementById('cmd-palette-close') as HTMLButtonElement | null;

  let activeCategory: CommandCategory | 'all' = 'all';
  let cachedEntries: CommandEntry[] | null = null;
  let currentResults: CommandEntry[] = [];
  let activeIndex = 0;
  let lastTriggerWasPointer = false;
  let closingForExecution = false;

  const isOpen = (): boolean => Boolean(dialog?.open);

  const renderFilters = (): void => {
    if (!filtersEl) return;
    filtersEl.innerHTML = FILTER_TABS.map(
      (tab) =>
        `<button type="button" class="cmd-filter-chip" data-cmd-cat="${tab.id}" aria-pressed="${
          activeCategory === tab.id ? 'true' : 'false'
        }">${esc(tab.label)}</button>`
    ).join('');
  };

  const syncSelection = (scrollIntoView = true): void => {
    if (!list || !input) return;
    const items = list.querySelectorAll<HTMLLIElement>('li[data-cmd-index]');
    items.forEach((li, idx) => {
      const selected = idx === activeIndex;
      li.setAttribute('aria-selected', selected ? 'true' : 'false');
      li.classList.toggle('is-active', selected);
      if (selected && scrollIntoView && typeof li.scrollIntoView === 'function') {
        li.scrollIntoView({ block: 'nearest' });
      }
    });
    if (currentResults.length > 0 && activeIndex >= 0 && activeIndex < currentResults.length) {
      input.setAttribute('aria-activedescendant', `cmd-opt-${activeIndex}`);
    } else {
      input.setAttribute('aria-activedescendant', '');
    }
  };

  const renderResults = (): void => {
    if (!list || !input) return;
    const query = input.value;
    const source = cachedEntries ?? opts.registry.getEntries();
    currentResults = searchCommands(source, query, limit, activeCategory);
    activeIndex = currentResults.length > 0 ? Math.min(activeIndex, currentResults.length - 1) : -1;
    if (currentResults.length > 0 && activeIndex < 0) activeIndex = 0;

    if (currentResults.length === 0) {
      list.innerHTML = `<li class="cmd-palette-empty" role="presentation">No matching commands for “${esc(
        query.trim()
      )}”. Try another keyword or switch category.</li>`;
    } else {
      list.innerHTML = currentResults
        .map((entry, idx) => {
          const isSelected = idx === activeIndex;
          const badge = entry.badge ?? COMMAND_CATEGORY_LABELS[entry.category];
          const iconHtml = entry.icon ? `<span class="cmd-item-icon" aria-hidden="true">${esc(entry.icon)}</span>` : '';
          const subHtml = entry.subtitle ? `<span class="cmd-item-sub">${esc(entry.subtitle)}</span>` : '';
          const shortcutHtml = entry.shortcut ? `<kbd class="cmd-item-kbd">${esc(entry.shortcut)}</kbd>` : '';
          return `<li id="cmd-opt-${idx}" role="option" aria-selected="${isSelected ? 'true' : 'false'}" data-cmd-index="${idx}" class="cmd-palette-item${
            isSelected ? ' is-active' : ''
          }" data-cmd-cat="${entry.category}">
            ${iconHtml}
            <span class="cmd-item-text">
              <span class="cmd-item-label">${highlightLabel(entry.label, query)}</span>
              ${subHtml}
            </span>
            <span class="cmd-item-meta">
              <span class="cmd-item-badge" data-cat="${entry.category}">${esc(badge)}</span>
              ${shortcutHtml}
            </span>
          </li>`;
        })
        .join('');
    }

    if (statusEl) {
      const count = currentResults.length;
      const catSuffix = activeCategory === 'all' ? '' : ` in ${FILTER_TABS.find((t) => t.id === activeCategory)?.label ?? activeCategory}`;
      statusEl.textContent =
        count === 0 ? `0 results${catSuffix}` : `${count} command${count === 1 ? '' : 's'}${catSuffix}`;
    }

    syncSelection(false);
  };

  const close = (): void => {
    cachedEntries = null;
    if (!dialog || !dialog.open) return;
    dialog.close();
  };

  const executeEntry = (entry: CommandEntry | undefined): boolean => {
    if (!entry) return false;
    closingForExecution = true;
    close();
    closingForExecution = false;
    // Drop focus from a pointer-clicked top-bar button so WASD/Space stay live on the map after executing.
    const focused = document.activeElement as HTMLElement | null;
    if (lastTriggerWasPointer && focused && focused !== document.body) {
      focused.blur();
    }
    entry.run();
    opts.onAfterRun?.(entry);
    return true;
  };

  const open = (initialQuery = ''): void => {
    if (!dialog) return;
    opts.onBeforeOpen?.();
    cachedEntries = opts.registry.getEntries();
    if (!dialog.open) {
      activeCategory = 'all';
      activeIndex = 0;
      renderFilters();
      if (input) input.value = initialQuery;
      dialog.showModal();
    } else if (input && initialQuery) {
      input.value = initialQuery;
    }
    renderResults();
    if (input) {
      input.focus();
      input.select();
    }
    opts.onSoundClick?.();
  };

  const refresh = (): void => {
    cachedEntries = isOpen() ? opts.registry.getEntries() : null;
    renderResults();
  };

  const toggle = (): void => {
    if (isOpen()) close();
    else open();
  };

  const runById = (id: string): boolean => {
    const entry = opts.registry.getEntries().find((e) => e.id === id);
    return executeEntry(entry);
  };

  // Wire UI listeners
  const onInput = (): void => {
    activeIndex = 0;
    renderResults();
  };

  const onDialogKeydown = (e: KeyboardEvent): void => {
    // Never let typing or Escape inside the palette leak to window game hotkeys
    if (!((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k')) {
      e.stopPropagation();
    }
    if (e.isComposing) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (currentResults.length > 0) {
        activeIndex = (activeIndex + 1) % currentResults.length;
        syncSelection(true);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (currentResults.length > 0) {
        activeIndex = (activeIndex - 1 + currentResults.length) % currentResults.length;
        syncSelection(true);
      }
      return;
    }
    if (e.key === 'PageDown') {
      e.preventDefault();
      if (currentResults.length > 0) {
        activeIndex = Math.min(currentResults.length - 1, activeIndex + 6);
        syncSelection(true);
      }
      return;
    }
    if (e.key === 'PageUp') {
      e.preventDefault();
      if (currentResults.length > 0) {
        activeIndex = Math.max(0, activeIndex - 6);
        syncSelection(true);
      }
      return;
    }
    if (e.key === 'Enter' && e.target === input) {
      e.preventDefault();
      executeEntry(currentResults[activeIndex]);
      return;
    }
  };

  const onListClick = (e: MouseEvent): void => {
    const li = (e.target as HTMLElement | null)?.closest<HTMLLIElement>('li[data-cmd-index]');
    if (!li) return;
    const idx = Number(li.dataset.cmdIndex);
    if (Number.isFinite(idx) && idx >= 0 && idx < currentResults.length) {
      executeEntry(currentResults[idx]);
    }
  };

  const onListPointerMove = (e: PointerEvent): void => {
    const li = (e.target as HTMLElement | null)?.closest<HTMLLIElement>('li[data-cmd-index]');
    if (!li) return;
    const idx = Number(li.dataset.cmdIndex);
    if (Number.isFinite(idx) && idx !== activeIndex && idx >= 0 && idx < currentResults.length) {
      activeIndex = idx;
      syncSelection(false);
    }
  };

  const onFiltersClick = (e: MouseEvent): void => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-cmd-cat]');
    if (!btn?.dataset.cmdCat) return;
    activeCategory = btn.dataset.cmdCat as CommandCategory | 'all';
    activeIndex = 0;
    renderFilters();
    renderResults();
    input?.focus();
    opts.onSoundClick?.();
  };

  const onCloseClick = (): void => {
    close();
  };

  const onDialogClose = (): void => {
    cachedEntries = null;
    if (dialog) dialog.returnValue = '';
    if (!closingForExecution && lastTriggerWasPointer) {
      const focused = document.activeElement as HTMLElement | null;
      if (focused && focused.id === 'btn-command-palette') {
        focused.blur();
      }
    }
    lastTriggerWasPointer = false;
  };

  // Fallback light-dismiss when native `closedby="any"` is unavailable (e.g. Safari)
  let pressedOutside = false;
  const isOutsideDialog = (e: PointerEvent): boolean => {
    if (!dialog) return false;
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  const needsClosedByFallback =
    typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype);
  const onPointerDownBackdrop = (e: PointerEvent): void => {
    pressedOutside = isOutsideDialog(e);
  };
  const onPointerUpBackdrop = (e: PointerEvent): void => {
    if (pressedOutside && isOutsideDialog(e)) close();
    pressedOutside = false;
  };

  // Top-bar trigger button binding
  const triggerBtn = document.getElementById('btn-command-palette') as HTMLButtonElement | null;
  const onTriggerClick = (e: MouseEvent): void => {
    lastTriggerWasPointer = e.detail > 0;
    open();
  };

  renderFilters();
  input?.addEventListener('input', onInput);
  dialog?.addEventListener('keydown', onDialogKeydown);
  dialog?.addEventListener('close', onDialogClose);
  list?.addEventListener('click', onListClick);
  list?.addEventListener('pointermove', onListPointerMove);
  filtersEl?.addEventListener('click', onFiltersClick);
  closeBtn?.addEventListener('click', onCloseClick);
  triggerBtn?.addEventListener('click', onTriggerClick);
  if (needsClosedByFallback && dialog) {
    dialog.addEventListener('pointerdown', onPointerDownBackdrop);
    dialog.addEventListener('pointerup', onPointerUpBackdrop);
  }

  return {
    open,
    close,
    toggle,
    isOpen,
    refresh,
    runById,
    destroy: () => {
      input?.removeEventListener('input', onInput);
      dialog?.removeEventListener('keydown', onDialogKeydown);
      dialog?.removeEventListener('close', onDialogClose);
      list?.removeEventListener('click', onListClick);
      list?.removeEventListener('pointermove', onListPointerMove);
      filtersEl?.removeEventListener('click', onFiltersClick);
      closeBtn?.removeEventListener('click', onCloseClick);
      triggerBtn?.removeEventListener('click', onTriggerClick);
      if (needsClosedByFallback && dialog) {
        dialog.removeEventListener('pointerdown', onPointerDownBackdrop);
        dialog.removeEventListener('pointerup', onPointerUpBackdrop);
      }
    },
  };
}
