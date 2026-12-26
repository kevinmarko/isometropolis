/**
 * The Blueprints panel (top bar, "Blueprints"): the player's saved library of city blocks.
 *
 * - `BlueprintLibrary` is the storage: a list of blueprints kept in `localStorage` (every access wrapped in try/catch,
 *   because browsers can throw on it) and exported / imported as versioned JSON. No DOM, so it is unit-tested.
 * - `BlueprintPanel` is the dialog on top of it: capture a new block, name it, then stamp, rename, delete, export, import.
 *
 * The library is the player's own, not part of the world save (docs/features/blueprints.md).
 */
import {
  MAX_NAME_LENGTH,
  cloneBlueprint,
  stampCost,
  type Blueprint,
  type BlueprintAxis,
  type BlueprintCaptureResult,
} from '../sim/blueprints.ts';
import { wireDialogFallback } from './a11yFallbacks.ts';
import { blueprintThumbnailSvg, filterBlueprints } from './blueprintThumbnail.ts';
import {
  BlueprintLibrary,
  LIBRARY_FORMAT,
  LIBRARY_STORAGE_KEY,
  LIBRARY_VERSION,
  MAX_IMPORT_CHARS,
  MAX_LIBRARY_SIZE,
  browserStorage,
  parseLibraryJson,
  type LibraryParse,
  type StorageLike,
} from './blueprintStorage.ts';
export {
  BlueprintLibrary,
  LIBRARY_FORMAT,
  LIBRARY_STORAGE_KEY,
  LIBRARY_VERSION,
  MAX_IMPORT_CHARS,
  MAX_LIBRARY_SIZE,
  browserStorage,
  parseLibraryJson,
  type LibraryParse,
  type StorageLike,
};
// ---------------------------------------------------------------------------------------------------------------
// The dialog
// ---------------------------------------------------------------------------------------------------------------

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A value safe to put inside a quoted attribute selector. */
const cssValue = (s: string): string =>
  typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(s) : s.replace(/["\\]/g, '\\$&');

const button = (action: string, id?: string): string =>
  `[data-bp-action="${action}"]${id === undefined ? '' : `[data-bp-id="${cssValue(id)}"]`}`;

/** How to find an element again after the dialog is redrawn; empty when it has no lasting name. */
function selectorFor(el: HTMLElement): string {
  if (el.id) return `#${cssValue(el.id)}`;
  const action = el.dataset?.bpAction;
  return action ? button(action, el.dataset.bpId) : '';
}

export interface BlueprintPanelDeps {
  library: BlueprintLibrary;
  /** The player picked "Capture area": close the panel and let them drag a rectangle on the map. */
  onStartCapture: () => void;
  /** The player picked a blueprint to stamp (optionally as a mirrored pair across `symmetry`). */
  onStartStamp: (bp: Blueprint, symmetry: BlueprintAxis | null) => void;
  /** The player picked a blueprint to place, unpaid, in the Master Plan. */
  onStageToDraft?: (bp: Blueprint, symmetry: BlueprintAxis | null) => void;
  announce: (message: string) => void;
  playClick?: () => void;
}

export class BlueprintPanel {
  private dlg: HTMLDialogElement | null = null;
  private pending: BlueprintCaptureResult | null = null;
  private message = '';
  private editingBp: { id: string; mode: 'rename' | 'delete' } | null = null;
  /** What the search box holds; only cards matching it are listed. */
  private query = '';
  /** Selector of what should have the keyboard after the next redraw, when what had it is gone. */
  private focusNext = '';
  /** When the dialog last opened (`performance.now()`); clicks outside it are ignored for a moment after that. */
  private openedAt = 0;

  constructor(private readonly deps: BlueprintPanelDeps) {}

  private ensure(): HTMLDialogElement {
    if (this.dlg && document.body.contains(this.dlg)) return this.dlg;
    const d = document.createElement('dialog');
    d.id = 'blueprint-dialog';
    d.className = 'arch-catalog-dialog blueprint-dialog';
    d.setAttribute('aria-labelledby', 'blueprint-title');
    // [review-fix] U1: not closedby="any". The capture result opens from the pointerup/click that ended the drag, and the
    // browser treated the trailing click as a click outside and light-dismissed it at once. Esc still closes it
    // (closerequest); a click outside is handled below, and only once the dialog has been up for a moment.
    d.setAttribute('closedby', 'closerequest');
    d.addEventListener('click', (e) => this.onClick(e));
    // Only the cards are redrawn while typing, so the search box keeps the keyboard and the caret.
    d.addEventListener('input', (e) => {
      const target = e.target as HTMLInputElement | null;
      if (target?.id !== 'bp-search') return;
      this.search(target.value);
    });
    d.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement | null;
      if (target?.id === 'bp-search') {
        // Enter in a form's only search box would submit it, which closes the dialog. Escape clears the search first.
        if (e.key === 'Enter') e.preventDefault();
        else if (e.key === 'Escape' && this.query) {
          e.preventDefault();
          e.stopPropagation();
          (target as HTMLInputElement).value = '';
          this.search('');
        }
      } else if (e.key === 'Enter' && target?.id === 'bp-name-input') {
        e.preventDefault();
        d.querySelector<HTMLButtonElement>('[data-bp-action="save-pending"]')?.click();
      } else if (target?.dataset.bpRenameInput) {
        const bpId = target.dataset.bpRenameInput;
        if (e.key === 'Enter') {
          e.preventDefault();
          const okBtn = d.querySelector<HTMLButtonElement>(`[data-bp-action="rename-ok"][data-bp-id="${bpId}"]`);
          okBtn?.click();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this.editingBp = null;
          this.render();
          const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(bpId) : bpId.replace(/["\\]/g, '\\$&');
          d.querySelector<HTMLButtonElement>(`[data-bp-action="rename"][data-bp-id="${safeId}"]`)?.focus();
        }
      }
    });
    document.body.appendChild(d);
    wireDialogFallback(d);
    this.dlg = d;
    return d;
  }

  public open(): void {
    this.editingBp = null;
    const d = this.ensure();
    this.render();
    if (!d.open) {
      d.showModal();
      this.openedAt = performance.now();
    }
  }

  public close(): void {
    this.editingBp = null;
    this.dlg?.close();
  }

  /** Show a fresh capture so the player can name and keep it. */
  public showCapture(result: BlueprintCaptureResult): void {
    this.pending = result.ok ? result : null;
    this.message = result.ok ? '' : result.summary;
    this.open();
  }

  private render(): void {
    const d = this.ensure();
    const lib = this.deps.library;
    const items = lib.list();
    const pending = this.pending;
    const pendingHtml =
      pending && pending.blueprint
        ? `<section class="bp-pending" aria-label="New blueprint">
            <p class="ac-note">${esc(pending.summary)}</p>
            <div class="bp-row">
              <label for="bp-name-input">Name</label>
              <input id="bp-name-input" type="text" maxlength="${MAX_NAME_LENGTH}" value="${esc(pending.blueprint.name)}" />
              <button type="button" class="mini-btn" data-bp-action="save-pending">Save to library</button>
              <button type="button" class="mini-btn" data-bp-action="discard-pending">Discard</button>
            </div>
          </section>`
        : '';
    const kept = lib.unreadableCount;
    const warningsHtml = [
      lib.readOnlyReason,
      lib.loadNotice,
      kept
        ? `${kept} saved blueprint${kept === 1 ? '' : 's'} cannot be shown (damaged, from a newer version, or past the limit of ${MAX_LIBRARY_SIZE}). ${kept === 1 ? 'It is' : 'They are'} kept as saved.`
        : '',
    ]
      .filter(Boolean)
      .map((w) => `<p class="ac-note bp-warning">${esc(w)}</p>`)
      .join('');
    const active = document.activeElement as HTMLElement | null;
    const focused = this.focusNext || (active && d.contains?.(active) ? selectorFor(active) : '');
    this.focusNext = '';
    const searchHtml = items.length
      ? `<input type="search" id="bp-search" class="text-input bp-search" value="${esc(this.query)}" placeholder="Search by name or contents" aria-label="Search blueprints by name or contents" />`
      : '';
    d.innerHTML = `<form method="dialog">
      <div class="ac-head"><h2 id="blueprint-title">Blueprints</h2><button type="button" data-bp-action="close" autofocus aria-label="Close blueprints">✕</button></div>
      <p class="ac-note">Copy a block of your own city, keep it, and stamp copies elsewhere. While stamping: Q and E turn it, X and Y flip it, M stamps it with its mirror image, click builds, Esc cancels. One Undo reverses a whole stamp.</p>
      <div class="bp-row">
        <button type="button" class="mini-btn" data-bp-action="capture">Capture an area</button>
        <button type="button" class="mini-btn" data-bp-action="export">Export all</button>
        <button type="button" class="mini-btn" data-bp-action="import">Import text</button>
        <input type="file" id="bp-file-input" accept="application/json,.json" hidden />
      </div>
      ${warningsHtml}
      <p class="ac-note" id="bp-message" role="status">${esc(this.message)}</p>
      ${pendingHtml}
      <textarea id="bp-json-box" class="bp-json" rows="3" placeholder="Export puts your blueprints here as text. To import, paste a blueprint file here and press Import text, or pick a file." aria-label="Blueprint file text"></textarea>
      ${searchHtml}
      <ul class="ac-grid" id="bp-list">${this.listHtml()}</ul>
    </form>`;
    if (focused) d.querySelector<HTMLElement>(focused)?.focus();
    const file = d.querySelector<HTMLInputElement>('#bp-file-input');
    if (file) {
      file.onchange = () => {
        const f = file.files?.[0];
        if (!f) return;
        if (f.size > MAX_IMPORT_CHARS) {
          this.say('That file is too big to be a blueprint library.');
          return;
        }
        f.text().then(
          (text) => this.doImport(text),
          () => this.say('That file could not be read.')
        );
      };
    }
  }

  private search(query: string): void {
    this.query = query;
    const list = this.dlg?.querySelector<HTMLElement>('#bp-list');
    if (list) list.innerHTML = this.listHtml();
  }

  /** The cards that match the search, or a line saying why there are none. */
  private listHtml(): string {
    const lib = this.deps.library;
    const all = lib.list();
    const shown = filterBlueprints(all, this.query);
    if (shown.length) return shown.map((bp) => this.cardHtml(bp)).join('');
    const empty = all.length
      ? `No blueprint matches "${this.query.trim()}". Try part of its name, or something in it such as "school" or "rail".`
      : lib.readOnlyReason || lib.unreadableCount
        ? 'No blueprints to show. Capture an area to make one.'
        : 'No blueprints yet. Capture an area to make one.';
    return `<li class="ac-empty">${esc(empty)}</li>`;
  }

  private cardHtml(bp: Blueprint): string {
    const cost = stampCost(bp);
    const bits = [
      cost.gold ? `${cost.gold} gold` : '',
      cost.stone ? `${cost.stone} stone` : '',
      cost.wood ? `${cost.wood} wood` : '',
    ].filter(Boolean);
    const id = esc(bp.id);
    const editMode = this.editingBp?.id === bp.id ? this.editingBp.mode : null;
    const editControls =
      editMode === 'rename'
        ? `<div class="bp-row">
            <input type="text" class="text-input" data-bp-rename-input="${id}" maxlength="${MAX_NAME_LENGTH}" value="${esc(bp.name)}" aria-label="New blueprint name" />
            <button type="button" class="mini-btn" data-bp-action="rename-ok" data-bp-id="${id}">Save</button>
            <button type="button" class="mini-btn" data-bp-action="edit-cancel" data-bp-id="${id}">Cancel</button>
          </div>`
        : editMode === 'delete'
          ? `<button type="button" class="mini-btn danger-btn" data-bp-action="delete-ok" data-bp-id="${id}">Confirm Delete</button>
             <button type="button" class="mini-btn" data-bp-action="edit-cancel" data-bp-id="${id}">Cancel</button>`
          : `<button type="button" class="mini-btn" data-bp-action="rename" data-bp-id="${id}">Rename</button>
             <button type="button" class="mini-btn" data-bp-action="export-one" data-bp-id="${id}" title="Save just this blueprint as a file">Export</button>
             <button type="button" class="mini-btn" data-bp-action="delete" data-bp-id="${id}">Delete</button>`;
    const picture = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(blueprintThumbnailSvg(bp))}`;
    return `<li class="ac-card bp-card" data-bp-id="${id}">
      <img class="bp-thumb" src="${picture}" alt="Plan view of ${esc(bp.name)}" loading="lazy" decoding="async" />
      <strong>${esc(bp.name)}</strong>
      <span>${bp.width} x ${bp.height} tiles, ${bp.cells.length} filled. About ${bits.length ? bits.join(', ') : 'nothing'} on open land.</span>
      <div class="bp-row">
        <button type="button" class="mini-btn" data-bp-action="stamp" data-bp-id="${id}">Stamp</button>
        <button type="button" class="mini-btn" data-bp-action="stage-draft" data-bp-id="${id}" title="Place it in the Master Plan: turn and flip it, then click. Nothing is built or paid until you commit.">Stage in Master Plan</button>
        <button type="button" class="mini-btn" data-bp-action="stamp-x" data-bp-id="${id}" title="Stamp it together with its mirror image on the right">Mirrored pair (left-right)</button>
        <button type="button" class="mini-btn" data-bp-action="stamp-y" data-bp-id="${id}" title="Stamp it together with its mirror image below">Mirrored pair (top-bottom)</button>
        ${editControls}
      </div>
    </li>`;
  }

  /** Put export text in the box and offer it as a file; downloads can be blocked, so the box is the fallback. */
  private deliver(text: string, fileName: string): void {
    const box = this.dlg?.querySelector<HTMLTextAreaElement>('#bp-json-box');
    if (box) box.value = text;
    try {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch {
      // Downloads can be blocked; the text box still holds the file.
    }
  }

  private say(msg: string): void {
    this.message = msg;
    const el = this.dlg?.querySelector<HTMLElement>('#bp-message');
    if (el) el.textContent = msg;
    this.deps.announce(msg);
  }

  private doImport(text: string): void {
    const res = this.deps.library.importJson(text);
    if (res.error) {
      this.say(res.error);
      return;
    }
    // [review-fix] U1: say when copies were skipped because the library already holds them
    const dupNote = res.duplicates
      ? res.added === 0
        ? ` ${res.duplicates === 1 ? 'That blueprint is' : `Those ${res.duplicates} blueprints are`} already in your library, so nothing new was added.`
        : ` ${res.duplicates} already in your library ${res.duplicates === 1 ? 'was' : 'were'} skipped.`
      : '';
    this.message = `Imported ${res.added} blueprint${res.added === 1 ? '' : 's'}.${dupNote}${res.rejected ? ` ${res.rejected} could not be used.` : ''}${
      this.deps.library.lastSaveError ? ` ${this.deps.library.lastSaveError}` : ''
    }`;
    this.render();
    this.deps.announce(this.message);
  }

  private onClick(e: MouseEvent): void {
    // [review-fix] U1: a click on the backdrop (outside the box) closes the dialog, but never within 400 ms of it opening
    const d = this.dlg;
    if (d && e.target === d) {
      const r = d.getBoundingClientRect();
      const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      if (outside && performance.now() - this.openedAt > 400) this.close();
      return;
    }
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-bp-action]');
    if (!btn) return;
    const action = btn.dataset.bpAction;
    const id = btn.dataset.bpId ?? '';
    const lib = this.deps.library;
    this.deps.playClick?.();
    switch (action) {
      case 'close':
        this.close();
        break;
      case 'capture':
        this.close();
        this.deps.onStartCapture();
        break;
      case 'save-pending': {
        const pending = this.pending?.blueprint;
        if (!pending) break;
        const input = this.dlg?.querySelector<HTMLInputElement>('#bp-name-input');
        const name = (input?.value ?? pending.name).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
        const saved = lib.add({ ...cloneBlueprint(pending), name: name || pending.name }, Date.now());
        if (!saved) {
          this.say('The library is full. Delete a blueprint first.');
          break;
        }
        this.pending = null;
        // A read-only library already explains itself above the list, so only a storage failure repeats its reason here.
        this.message = lib.lastSaveError
          ? `"${saved.name}" was not saved; it stays in this list until you close the game.${lib.readOnlyReason ? '' : ` ${lib.lastSaveError}`}`
          : `Saved "${saved.name}".`;
        // An old search must not hide the card just made.
        this.query = '';
        this.focusNext = button('stamp', saved.id);
        this.render();
        this.deps.announce(this.message);
        break;
      }
      case 'discard-pending':
        this.pending = null;
        this.message = '';
        this.focusNext = button('capture');
        this.render();
        break;
      case 'stamp':
      case 'stamp-x':
      case 'stamp-y': {
        const bp = lib.get(id);
        if (!bp) break;
        this.close();
        this.deps.onStartStamp(bp, action === 'stamp-x' ? 'x' : action === 'stamp-y' ? 'y' : null);
        break;
      }
      case 'stage-draft': {
        const bp = lib.get(id);
        if (!bp) break;
        this.close();
        this.deps.onStageToDraft?.(bp, null);
        break;
      }
      case 'rename': {
        if (!lib.get(id)) break;
        this.editingBp = { id, mode: 'rename' };
        this.render();
        const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
        const inp = this.dlg?.querySelector<HTMLInputElement>(`[data-bp-rename-input="${safeId}"]`);
        inp?.focus();
        inp?.select();
        break;
      }
      case 'rename-ok': {
        const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
        const inp = this.dlg?.querySelector<HTMLInputElement>(`[data-bp-rename-input="${safeId}"]`);
        const next = inp?.value ?? '';
        this.editingBp = null;
        if (next.trim() && lib.rename(id, next)) {
          this.message = lib.lastSaveError ? `Renamed until you close the game. ${lib.lastSaveError}` : 'Renamed.';
        }
        this.focusNext = button('rename', id);
        this.render();
        break;
      }
      case 'delete': {
        if (!lib.get(id)) break;
        this.editingBp = { id, mode: 'delete' };
        // The keyboard lands on the safe choice.
        this.focusNext = button('edit-cancel', id);
        this.render();
        break;
      }
      case 'delete-ok': {
        const bp = lib.get(id);
        this.editingBp = null;
        if (bp) {
          const shown = filterBlueprints(lib.list(), this.query);
          const at = shown.findIndex((b) => b.id === id);
          const neighbour = shown[at + 1] ?? shown[at - 1];
          lib.remove(id);
          this.message = lib.lastSaveError ? `Deleted until you close the game. ${lib.lastSaveError}` : 'Deleted.';
          this.focusNext = neighbour ? button('stamp', neighbour.id) : button('capture');
        }
        this.render();
        break;
      }
      case 'edit-cancel':
        if (this.editingBp) this.focusNext = button(this.editingBp.mode, this.editingBp.id);
        this.editingBp = null;
        this.render();
        break;
      case 'export':
        this.deliver(lib.exportJson(), 'isometropolis-blueprints.json');
        this.say(`Exported ${lib.size} blueprint${lib.size === 1 ? '' : 's'}. The text is in the box below if the download was blocked.`);
        break;
      case 'export-one': {
        const bp = lib.get(id);
        if (!bp) break;
        const slug = bp.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'blueprint';
        this.deliver(lib.exportJson([id]), `blueprint-${slug}.json`);
        this.say(`Exported "${bp.name}". The text is in the box below if the download was blocked.`);
        break;
      }
      case 'import': {
        const box = this.dlg?.querySelector<HTMLTextAreaElement>('#bp-json-box');
        const text = box?.value.trim() ?? '';
        if (text) this.doImport(text);
        else this.dlg?.querySelector<HTMLInputElement>('#bp-file-input')?.click();
        break;
      }
      default:
        break;
    }
  }
}
