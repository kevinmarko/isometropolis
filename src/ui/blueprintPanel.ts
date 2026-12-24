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
  blueprintToJson,
  cloneBlueprint,
  parseBlueprint,
  stampCost,
  type Blueprint,
  type BlueprintAxis,
  type BlueprintCaptureResult,
} from '../sim/blueprints.ts';
import { wireDialogFallback } from './a11yFallbacks.ts';

/** The part of `Storage` the library uses. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const LIBRARY_STORAGE_KEY = 'isometropolis.blueprints';
export const LIBRARY_FORMAT = 'isometropolis-blueprints';
export const LIBRARY_VERSION = 1;
export const MAX_LIBRARY_SIZE = 60;
/**
 * Longest text the importer will read, set above what a full library of the largest blueprints exports, so that what
 * Export writes can always be imported again. Our own saved list has no limit at all.
 */
export const MAX_IMPORT_CHARS = 50_000_000;
/** How many damaged saved lists are kept aside before the library stops writing over the current one. */
const MAX_SET_ASIDE = 5;

/** `localStorage`, or null when the browser blocks it (reading the property itself can throw). */
export function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export interface LibraryParse {
  blueprints: Blueprint[];
  /** Entries that could not be used: damaged, from a newer game, or past the library limit. */
  rejected: number;
  /** Those same entries exactly as they were, so the library can write them back instead of deleting them. */
  unreadable: unknown[];
  /** The whole file was made by a newer version of the game, so nothing in it was read. */
  newerVersion: boolean;
  /** The whole file is not something this game can make sense of. */
  damaged?: boolean;
  /** Plain-language reason when nothing usable was found. */
  error?: string;
}

/** Read a library file (or one bare blueprint) from untrusted text. */
export function parseLibraryJson(text: string, maxChars: number = MAX_IMPORT_CHARS): LibraryParse {
  const nothing = (error: string): LibraryParse => ({ blueprints: [], rejected: 0, unreadable: [], newerVersion: false, damaged: true, error });
  if (text.length > maxChars) return nothing('That file is too big to be a blueprint library.');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return nothing('That is not a blueprint file (it is not valid JSON).');
  }
  if (typeof data !== 'object' || data === null) return nothing('That is not a blueprint file.');
  const rec = data as Record<string, unknown>;
  let rawList: unknown[];
  if (rec.format === LIBRARY_FORMAT) {
    if (typeof rec.version === 'number' && rec.version > LIBRARY_VERSION) {
      return { ...nothing('That file was made by a newer version of the game.'), newerVersion: true, damaged: false };
    }
    if (!Array.isArray(rec.blueprints)) return nothing('That blueprint file has no blueprints in it.');
    rawList = rec.blueprints;
  } else if ('cells' in rec) {
    rawList = [data];
  } else {
    return nothing('That is not a blueprint file.');
  }
  const out: Blueprint[] = [];
  const unreadable: unknown[] = [];
  let firstError: string | undefined;
  for (const raw of rawList) {
    const r = parseBlueprint(raw);
    if (r.ok && r.blueprint && out.length < MAX_LIBRARY_SIZE) out.push(r.blueprint);
    else {
      unreadable.push(raw);
      firstError ??= r.error;
    }
  }
  const result: LibraryParse = { blueprints: out, rejected: unreadable.length, unreadable, newerVersion: false };
  if (out.length === 0) result.error = firstError ?? 'There are no blueprints in that file.';
  return result;
}

const UNSAVED = 'Nothing you save here now will be kept after you close the game; use Export to keep it.';
const LOCKED_NEWER = `Your saved blueprints were made by a newer version of the game, so they are left untouched. ${UNSAVED}`;
const LOCKED_UNREAD = `This browser is not letting the game read your saved blueprints, so they are left untouched. ${UNSAVED}`;
const LOCKED_DAMAGED = `Your saved blueprint list is damaged and could not be copied aside, so it is left untouched. ${UNSAVED}`;
const SET_ASIDE_NOTE = 'Your saved blueprint list could not be read. A copy of it was set aside in this browser, and a new list starts here.';

/** The player's saved blueprints. */
export class BlueprintLibrary {
  private items: Blueprint[] = [];
  /** Saved entries this game cannot show; written back with every save so they are never deleted. */
  private unreadable: unknown[] = [];
  private lockReason = '';
  /** Something the player should know about the last load; empty when all was well. */
  public loadNotice = '';
  /** Why the last save failed (storage blocked or full); empty when it worked. */
  public lastSaveError = '';

  constructor(
    private readonly storage: StorageLike | null,
    private readonly key: string = LIBRARY_STORAGE_KEY
  ) {}

  /** Why nothing may be written over the saved library; empty when saving is allowed. */
  public get readOnlyReason(): string {
    return this.lockReason;
  }

  /** How many saved entries are being kept but cannot be shown. */
  public get unreadableCount(): number {
    return this.unreadable.length;
  }

  /** Read the saved library. Never throws. Returns how many entries could not be read (they are kept, not deleted). */
  public load(): number {
    this.items = [];
    this.unreadable = [];
    this.lockReason = '';
    this.loadNotice = '';
    if (!this.storage) return 0;
    let text: string | null = null;
    try {
      text = this.storage.getItem(this.key);
    } catch {
      this.lockReason = LOCKED_UNREAD;
      return 0;
    }
    if (!text) return 0;
    // No size limit here: this is what the game itself stored, and refusing it would lose it on the next save.
    const parsed = parseLibraryJson(text, Infinity);
    if (parsed.newerVersion) {
      this.lockReason = LOCKED_NEWER;
      return 0;
    }
    if (parsed.damaged) {
      if (this.setAside(text)) this.loadNotice = SET_ASIDE_NOTE;
      else this.lockReason = LOCKED_DAMAGED;
      return 0;
    }
    this.items = parsed.blueprints;
    this.unreadable = parsed.unreadable;
    return parsed.rejected;
  }

  /** Copy a saved list that cannot be read to a spare key, never over an older copy. True when it is safe there. */
  private setAside(text: string): boolean {
    if (!this.storage) return false;
    try {
      for (let n = 1; n <= MAX_SET_ASIDE; n++) {
        const aside = n === 1 ? `${this.key}.unreadable` : `${this.key}.unreadable-${n}`;
        const held = this.storage.getItem(aside);
        if (held === text) return true;
        if (held !== null) continue;
        this.storage.setItem(aside, text);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  /** Write the library. False (with `lastSaveError` set) when it is read-only or the browser refuses. */
  public save(): boolean {
    this.lastSaveError = '';
    if (this.lockReason) {
      this.lastSaveError = this.lockReason;
      return false;
    }
    if (!this.storage) {
      this.lastSaveError = 'This browser is not letting the game save blueprints. Use Export to keep them.';
      return false;
    }
    try {
      this.storage.setItem(this.key, this.exportJson());
      return true;
    } catch {
      this.lastSaveError = 'The browser could not store the blueprints (storage is full or blocked). Use Export to keep them.';
      return false;
    }
  }

  public list(): Blueprint[] {
    return this.items.map(cloneBlueprint);
  }

  public get(id: string): Blueprint | null {
    const bp = this.items.find((b) => b.id === id);
    return bp ? cloneBlueprint(bp) : null;
  }

  public get size(): number {
    return this.items.length;
  }

  private uniqueId(base: string): string {
    const taken = (id: string): boolean =>
      this.items.some((b) => b.id === id) || this.unreadable.some((u) => (u as { id?: unknown } | null)?.id === id);
    let id = base;
    for (let n = 2; taken(id); n++) id = `${base}-${n}`;
    return id;
  }

  /** Add a blueprint (its id is made unique). Returns null when the library is full. */
  public add(bp: Blueprint, createdAt?: number): Blueprint | null {
    if (this.items.length >= MAX_LIBRARY_SIZE) return null;
    const copy = cloneBlueprint(bp);
    copy.id = this.uniqueId(copy.id);
    if (createdAt !== undefined) copy.createdAt = createdAt;
    this.items.push(copy);
    this.save();
    return cloneBlueprint(copy);
  }

  public rename(id: string, name: string): boolean {
    const bp = this.items.find((b) => b.id === id);
    const clean = name.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
    if (!bp || !clean) return false;
    bp.name = clean;
    this.save();
    return true;
  }

  public remove(id: string): boolean {
    const i = this.items.findIndex((b) => b.id === id);
    if (i < 0) return false;
    this.items.splice(i, 1);
    this.save();
    return true;
  }

  /** The whole library (or the listed ids) as versioned JSON text. The whole library includes what cannot be shown. */
  public exportJson(ids?: readonly string[]): string {
    const chosen = ids ? this.items.filter((b) => ids.includes(b.id)) : this.items;
    return JSON.stringify({
      format: LIBRARY_FORMAT,
      version: LIBRARY_VERSION,
      blueprints: [...chosen.map((b) => JSON.parse(blueprintToJson(b)) as unknown), ...(ids ? [] : this.unreadable)],
    });
  }

  /** True when a saved blueprint has exactly this shape and contents (the name, id and date do not count). */
  // [review-fix] U1: importing the same export twice used to create a duplicate card
  public hasSameContent(bp: Blueprint): boolean {
    const sig = JSON.stringify(bp.cells);
    return this.items.some((b) => b.width === bp.width && b.height === bp.height && JSON.stringify(b.cells) === sig);
  }

  /**
   * Add the blueprints in `text` (a library file or one blueprint). Never throws; bad entries are counted.
   * A blueprint whose contents are already in the library is skipped and counted in `duplicates`.
   */
  public importJson(text: string): { added: number; rejected: number; duplicates: number; error?: string } {
    const parsed = parseLibraryJson(text);
    if (parsed.error) return { added: 0, rejected: parsed.rejected, duplicates: 0, error: parsed.error };
    let added = 0;
    let duplicates = 0;
    let rejected = parsed.rejected;
    for (const bp of parsed.blueprints) {
      if (this.hasSameContent(bp)) {
        duplicates++;
        continue;
      }
      if (this.add(bp)) added++;
      else rejected++;
    }
    return { added, rejected, duplicates };
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The dialog
// ---------------------------------------------------------------------------------------------------------------

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface BlueprintPanelDeps {
  library: BlueprintLibrary;
  /** The player picked "Capture area": close the panel and let them drag a rectangle on the map. */
  onStartCapture: () => void;
  /** The player picked a blueprint to stamp (optionally as a mirrored pair across `symmetry`). */
  onStartStamp: (bp: Blueprint, symmetry: BlueprintAxis | null) => void;
  /** Add a blueprint as unpaid ghost tiles in the Master Plan. */
  onStageToDraft?: (bp: Blueprint) => void;
  announce: (message: string) => void;
  playClick?: () => void;
}

export class BlueprintPanel {
  private dlg: HTMLDialogElement | null = null;
  private pending: BlueprintCaptureResult | null = null;
  private message = '';
  private editingBp: { id: string; mode: 'rename' | 'delete' } | null = null;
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
    d.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement | null;
      if (e.key === 'Enter' && target?.id === 'bp-name-input') {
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
    const cards = items
      .map((bp) => {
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
                 <button type="button" class="mini-btn" data-bp-action="delete" data-bp-id="${id}">Delete</button>`;
        return `<li class="ac-card bp-card" data-bp-id="${id}">
          <strong>${esc(bp.name)}</strong>
          <span>${bp.width} x ${bp.height} tiles, ${bp.cells.length} filled. About ${bits.length ? bits.join(', ') : 'nothing'} on open land.</span>
          <div class="bp-row">
            <button type="button" class="mini-btn" data-bp-action="stamp" data-bp-id="${id}">Stamp</button>
            <button type="button" class="mini-btn" data-bp-action="stage-draft" data-bp-id="${id}" title="Add as unpaid ghost tiles to the Master Plan">Stage in Master Plan</button>
            <button type="button" class="mini-btn" data-bp-action="stamp-x" data-bp-id="${id}" title="Stamp it together with its mirror image on the right">Mirrored pair (left-right)</button>
            <button type="button" class="mini-btn" data-bp-action="stamp-y" data-bp-id="${id}" title="Stamp it together with its mirror image below">Mirrored pair (top-bottom)</button>
            ${editControls}
          </div>
        </li>`;
      })
      .join('');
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
    const emptyText =
      lib.readOnlyReason || kept
        ? 'No blueprints to show. Capture an area to make one.'
        : 'No blueprints yet. Capture an area to make one.';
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
      <ul class="ac-grid" id="bp-list">${cards || `<li class="ac-empty">${emptyText}</li>`}</ul>
    </form>`;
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
        this.render();
        this.deps.announce(this.message);
        break;
      }
      case 'discard-pending':
        this.pending = null;
        this.message = '';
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
        this.deps.onStageToDraft?.(bp);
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
        this.render();
        break;
      }
      case 'delete': {
        if (!lib.get(id)) break;
        this.editingBp = { id, mode: 'delete' };
        this.render();
        break;
      }
      case 'delete-ok': {
        const bp = lib.get(id);
        this.editingBp = null;
        if (bp) {
          lib.remove(id);
          this.message = lib.lastSaveError ? `Deleted until you close the game. ${lib.lastSaveError}` : 'Deleted.';
        }
        this.render();
        break;
      }
      case 'edit-cancel':
        this.editingBp = null;
        this.render();
        break;
      case 'export': {
        const text = lib.exportJson();
        const box = this.dlg?.querySelector<HTMLTextAreaElement>('#bp-json-box');
        if (box) box.value = text;
        try {
          const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
          const a = document.createElement('a');
          a.href = url;
          a.download = 'isometropolis-blueprints.json';
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 2000);
        } catch {
          // Downloads can be blocked; the text box still holds the file.
        }
        this.say(`Exported ${lib.size} blueprint${lib.size === 1 ? '' : 's'}. The text is in the box below if the download was blocked.`);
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
