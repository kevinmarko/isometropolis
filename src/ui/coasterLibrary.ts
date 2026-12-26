/**
 * The Saved Coasters shelf: the player's own coaster designs, kept in this browser so they can be used again in any
 * city. Not part of the world save. No DOM, so it is unit-tested; the Coaster Designer draws the list.
 *
 * Nothing saved is ever thrown away: entries this game cannot read are written back untouched, a list from a newer
 * game is left alone, and a damaged one is copied aside (and the shelf says so) before a new one starts.
 */
import {
  CUSTOM_COASTER_ARCHETYPES,
  CUSTOM_COASTER_PRESETS,
  normalizeCustomCoasterDesign,
} from '../render3d/buildings/ridePaths.ts';
import type { CustomCoasterDesign } from '../types.ts';
import type { StorageLike } from './blueprintStorage.ts';

export const COASTER_LIBRARY_KEY = 'isometropolis.coasters';
export const COASTER_LIBRARY_FORMAT = 'isometropolis-coasters';
export const COASTER_LIBRARY_VERSION = 1;
export const MAX_SAVED_COASTERS = 30;
/** How many damaged lists are kept aside before the shelf stops writing over the current one. */
const MAX_SET_ASIDE = 5;

export interface SavedCoaster {
  id: string;
  name: string;
  savedAt: number;
  design: CustomCoasterDesign;
}

const NO_STORAGE = 'This browser is not letting the game save coasters. Allow storage for this site, then try again.';
const LOCKED_NEWER = 'Your saved coasters were made by a newer version of the game, so they are left untouched. Update the game to change them.';
const LOCKED_UNREAD = 'This browser is not letting the game read your saved coasters. Allow storage for this site, then open the designer again.';
const LOCKED_DAMAGED = 'Your saved coaster list is damaged and could not be copied aside, so it is left untouched and nothing new can be saved.';
const SET_ASIDE_NOTE = 'Your saved coaster list could not be read. A copy of it was set aside in this browser, and a new list starts here.';
const WRITE_FAILED = "Not saved: the browser's storage is full or blocked. Free up space or allow storage for this site, then try again.";
const SHELF_FULL = `Your shelf is full (${MAX_SAVED_COASTERS} coasters). Delete one you no longer need, then save again.`;

const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const flag = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);

/** One stored entry as a coaster, or null when this game cannot tell what it is. */
function readSaved(raw: unknown): SavedCoaster | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const entry = raw as Record<string, unknown>;
  if (typeof entry.design !== 'object' || entry.design === null) return null;
  const d = entry.design as Record<string, unknown>;
  // A type or layout this game has never heard of would quietly turn into another one, and be saved that way.
  if (!Object.hasOwn(CUSTOM_COASTER_ARCHETYPES, String(d.archetype))) return null;
  if (!Object.hasOwn(CUSTOM_COASTER_PRESETS, String(d.preset))) return null;
  const name = text(entry.name)?.trim().slice(0, 28) || undefined;
  const design = normalizeCustomCoasterDesign({
    name: name ?? text(d.name),
    archetype: d.archetype as CustomCoasterDesign['archetype'],
    preset: d.preset as CustomCoasterDesign['preset'],
    gridCode: text(d.gridCode),
    heightScale: typeof d.heightScale === 'number' ? d.heightScale : undefined,
    trackHex: text(d.trackHex),
    supportHex: text(d.supportHex),
    trainHex: text(d.trainHex),
    trainAccentHex: text(d.trainAccentHex),
    lightingMode: d.lightingMode as CustomCoasterDesign['lightingMode'],
    hasTunnel: flag(d.hasTunnel),
    hasSplashPool: flag(d.hasSplashPool),
    hasHeadchopper: flag(d.hasHeadchopper),
  });
  return {
    id: text(entry.id) ?? '',
    name: design.name,
    savedAt: Number.isFinite(entry.savedAt) ? (entry.savedAt as number) : 0,
    design,
  };
}

const copy = (c: SavedCoaster): SavedCoaster => ({ ...c, design: { ...c.design } });

export class CoasterLibrary {
  private items: SavedCoaster[] = [];
  /** Stored entries this game cannot show; written back with every change so they are never lost. */
  private unreadable: unknown[] = [];
  private lockReason = '';
  /** Something the player should know about the last load; empty when all was well. */
  public loadNotice = '';

  constructor(
    private readonly storage: StorageLike | null,
    private readonly key: string = COASTER_LIBRARY_KEY
  ) {}

  /** Why the shelf cannot be changed; empty when it can. */
  public get readOnlyReason(): string {
    return this.lockReason;
  }

  /** Read the shelf. Never throws. Returns how many entries could not be read (they are kept, not deleted). */
  public load(): number {
    this.items = [];
    this.unreadable = [];
    this.lockReason = '';
    this.loadNotice = '';
    if (!this.storage) return 0;
    let stored: string | null;
    try {
      stored = this.storage.getItem(this.key);
    } catch {
      this.lockReason = LOCKED_UNREAD;
      return 0;
    }
    if (!stored) return 0;
    type Stored = { format?: unknown; version?: unknown; coasters?: unknown } | null;
    let data: Stored;
    try {
      data = JSON.parse(stored) as Stored;
    } catch {
      data = null;
    }
    const ours = data?.format === COASTER_LIBRARY_FORMAT;
    if (ours && typeof data!.version === 'number' && data!.version > COASTER_LIBRARY_VERSION) {
      this.lockReason = LOCKED_NEWER;
      return 0;
    }
    if (!ours || !Array.isArray(data!.coasters)) {
      if (this.setAside(stored)) this.loadNotice = SET_ASIDE_NOTE;
      else this.lockReason = LOCKED_DAMAGED;
      return 0;
    }
    const taken = new Set<string>();
    for (const raw of data!.coasters) {
      const saved = readSaved(raw);
      if (!saved) {
        this.unreadable.push(raw);
        continue;
      }
      saved.id = freeId(saved.id || 'coaster', taken);
      taken.add(saved.id);
      this.items.push(saved);
    }
    return this.unreadable.length;
  }

  public list(): readonly SavedCoaster[] {
    return this.items.map(copy);
  }

  public add(design: CustomCoasterDesign): { ok: boolean; message: string } {
    // Read again first, so a coaster saved in another tab since then is not written over.
    this.load();
    if (this.lockReason) return { ok: false, message: this.lockReason };
    if (!this.storage) return { ok: false, message: NO_STORAGE };
    const clean = normalizeCustomCoasterDesign(design);
    const same = JSON.stringify(clean);
    const held = this.items.find((c) => JSON.stringify(c.design) === same);
    if (held) return { ok: true, message: `"${held.name}" is already on your shelf.` };
    if (this.items.length >= MAX_SAVED_COASTERS) return { ok: false, message: SHELF_FULL };
    const now = Date.now();
    const taken = new Set(this.items.map((c) => c.id));
    const saved: SavedCoaster = { id: freeId(`coaster-${now.toString(36)}`, taken), name: clean.name, savedAt: now, design: clean };
    if (!this.write([...this.items, saved])) return { ok: false, message: WRITE_FAILED };
    return { ok: true, message: `Saved "${saved.name}" to your shelf (${this.items.length} of ${MAX_SAVED_COASTERS}).` };
  }

  public rename(id: string, name: string): boolean {
    this.load();
    const clean = name.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 28);
    if (this.lockReason || !clean || !this.items.some((c) => c.id === id)) return false;
    return this.write(this.items.map((c) => (c.id === id ? { ...c, name: clean, design: { ...c.design, name: clean } } : c)));
  }

  public remove(id: string): boolean {
    this.load();
    if (this.lockReason || !this.items.some((c) => c.id === id)) return false;
    return this.write(this.items.filter((c) => c.id !== id));
  }

  /** Store `next` and take it as the shelf. False, leaving the shelf as it was, when the browser refuses. */
  private write(next: SavedCoaster[]): boolean {
    if (!this.storage) return false;
    try {
      this.storage.setItem(
        this.key,
        JSON.stringify({
          format: COASTER_LIBRARY_FORMAT,
          version: COASTER_LIBRARY_VERSION,
          coasters: [...next, ...this.unreadable],
        })
      );
    } catch {
      return false;
    }
    this.items = next;
    return true;
  }

  /** Copy a list that cannot be read to a spare key, never over another copy. True when it is safe there. */
  private setAside(stored: string): boolean {
    if (!this.storage) return false;
    try {
      for (let n = 1; n <= MAX_SET_ASIDE; n++) {
        const aside = n === 1 ? `${this.key}.unreadable` : `${this.key}.unreadable-${n}`;
        const held = this.storage.getItem(aside);
        if (held === stored) return true;
        if (held !== null) continue;
        this.storage.setItem(aside, stored);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }
}

function freeId(base: string, taken: ReadonlySet<string>): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}
