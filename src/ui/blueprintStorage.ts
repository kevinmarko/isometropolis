/**
 * Lightweight Blueprint storage & localStorage helpers (DOM-free), split from blueprintPanel.ts
 * so startup code (hud.ts, stampSessions.ts) does not eagerly bundle BlueprintPanel UI code.
 */
import {
  MAX_NAME_LENGTH,
  blueprintToJson,
  cloneBlueprint,
  parseBlueprint,
  type Blueprint,
} from '../sim/blueprints.ts';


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
  /** The saved list as this copy last read or wrote it; anything else in storage is another tab's save. */
  private storedText: string | null = null;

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
    this.storedText = text;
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
      const text = this.exportJson();
      this.storage.setItem(this.key, text);
      this.storedText = text;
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

  /** Read the list again when another tab has saved it since, so the next save does not write over that tab's blueprints. */
  private readOtherTabs(): void {
    if (!this.storage || this.lockReason) return;
    try {
      if (this.storage.getItem(this.key) === this.storedText) return;
    } catch {
      return;
    }
    this.load();
  }

  /** Add a blueprint (its id is made unique). Returns null when the library is full. */
  public add(bp: Blueprint, createdAt?: number): Blueprint | null {
    this.readOtherTabs();
    if (this.items.length >= MAX_LIBRARY_SIZE) return null;
    const copy = cloneBlueprint(bp);
    copy.id = this.uniqueId(copy.id);
    if (createdAt !== undefined) copy.createdAt = createdAt;
    this.items.push(copy);
    this.save();
    return cloneBlueprint(copy);
  }

  public rename(id: string, name: string): boolean {
    this.readOtherTabs();
    const bp = this.items.find((b) => b.id === id);
    const clean = name.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
    if (!bp || !clean) return false;
    bp.name = clean;
    this.save();
    return true;
  }

  public remove(id: string): boolean {
    this.readOtherTabs();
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

