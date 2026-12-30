/**
 * Multiple saved games in browser storage.
 *
 * One small index key lists the slots (name, map, era, population, when, how big); each slot's serialized world
 * sits under its own key, so saving or deleting one city never rewrites the others. Pure logic over a Storage-like
 * object so it runs the same under test as in the browser. Nothing here throws: failures come back as
 * `{ ok: false, reason }` so the UI can say what happened (usually "browser storage is full").
 */

// [feat-worldgen-terraform]
import { NEW_MAP_PRESET_LABELS } from './mapPresetInfo.ts';
// [/feat-worldgen-terraform]

/** The single autosave slot older builds wrote. Migrated into a slot once, then removed. */
export const LEGACY_AUTOSAVE_KEY = 'isometropolis_autosave_v9';
export const SAVES_INDEX_KEY = 'isometropolis_saves_index_v1';
export const SAVE_SLOT_KEY_PREFIX = 'isometropolis_save_slot_v1:';
export const DEFAULT_MAX_SLOTS = 24;
export const MAX_NAME_LEN = 48;

/** Player-facing names for the generated map presets, shown beside each saved game. */
export const MAP_PRESET_LABELS: Readonly<Record<string, string>> = {
  living_pantheon: 'Pantheon Valley',
  archipelago_realms: 'Sunlit Archipelago',
  twin_continents: 'Twin Continents',
  volcanic_caldera: 'Caldera of Fire',
  // [feat-worldgen-terraform]
  ...NEW_MAP_PRESET_LABELS,
  // [/feat-worldgen-terraform]
  showcase: 'SimCity 3000 Showcase',
};
const DEFAULT_NAME = 'Saved city';

/** The slice of `Storage` this module needs (a `MemoryStorage` in tests, `localStorage` in the game). */
export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** What a slot remembers about its world, shown in the Saved Games list. All optional. */
export interface SlotMeta {
  /** MapPreset the world was generated from, or 'showcase' / 'scenario'. */
  mapKey?: string;
  /** Player-facing map name ("Sunlit Archipelago"). */
  mapLabel?: string;
  seed?: number;
  era?: number;
  population?: number;
  /** In-game year (pace clock). */
  year?: number;
}

export interface SaveSlotInfo extends SlotMeta {
  id: string;
  name: string;
  /** ms since epoch of the last save. */
  savedAt: number;
  /** Size of the serialized world in characters. */
  bytes: number;
}

export type SaveFailureReason = 'quota' | 'limit' | 'invalid' | 'missing' | 'unavailable';
export type SaveResult =
  | { ok: true; slot: SaveSlotInfo }
  | { ok: false; reason: SaveFailureReason; message: string };

export interface SaveSlotInput {
  /** Overwrite this slot. Omit (or pass an id that no longer exists) to create a new one. */
  id?: string | null;
  /** Omit when overwriting to keep the slot's current name (a rename in the list must survive autosaves). */
  name?: string;
  /** Name for a slot being created when `name` is omitted (the world's own name). */
  nameIfNew?: string;
  data: string;
  meta?: SlotMeta;
}

export interface SaveSlotsOptions {
  now?: () => number;
  newId?: () => string;
  maxSlots?: number;
}

export interface SaveSlots {
  /** Newest save first. Heals a corrupted index and drops entries whose data is gone. */
  list(): SaveSlotInfo[];
  get(id: string): SaveSlotInfo | null;
  load(id: string): string | null;
  saveSlot(input: SaveSlotInput): SaveResult;
  rename(id: string, name: string): SaveResult;
  duplicate(id: string, name?: string): SaveResult;
  remove(id: string): boolean;
  /** Record map facts on a slot (e.g. an older save that predates them) without rewriting its world data. */
  updateMeta(id: string, meta: SlotMeta): boolean;
  getActiveId(): string | null;
  setActiveId(id: string | null): void;
  /** Move an older single-slot autosave into a slot. Returns the new slot, or null when there was nothing to move. */
  migrateLegacy(legacyKey: string, opts: { name: string; meta?: SlotMeta }): SaveSlotInfo | null;
  /** Characters used by all saved worlds. */
  totalBytes(): number;
}

interface IndexFile {
  v: 1;
  activeId: string | null;
  slots: SaveSlotInfo[];
}

const slotKey = (id: string): string => SAVE_SLOT_KEY_PREFIX + id;

function cleanName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LEN);
}

function failReason(err: unknown): SaveFailureReason {
  const e = err as { name?: string; code?: number; message?: string } | null;
  if (
    e &&
    (e.name === 'QuotaExceededError' ||
      e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      e.code === 22 ||
      e.code === 1014 ||
      /quota/i.test(e.message ?? ''))
  ) {
    return 'quota';
  }
  return 'unavailable';
}

const FAILURE_TEXT: Record<SaveFailureReason, string> = {
  quota: 'Browser storage is full. Delete or export a saved game to make room.',
  limit: 'Too many saved games. Delete one first, or overwrite an existing save.',
  invalid: 'Nothing to save.',
  missing: 'That saved game no longer exists.',
  unavailable: 'Browser storage is unavailable (private window or blocked by settings).',
};

function fail(reason: SaveFailureReason): SaveResult {
  return { ok: false, reason, message: FAILURE_TEXT[reason] };
}

function isSlotInfo(x: unknown): x is SaveSlotInfo {
  const s = x as SaveSlotInfo | null;
  return (
    !!s &&
    typeof s.id === 'string' &&
    s.id.length > 0 &&
    typeof s.name === 'string' &&
    typeof s.savedAt === 'number' &&
    typeof s.bytes === 'number'
  );
}

export function createSaveSlots(storage: StorageLike, opts: SaveSlotsOptions = {}): SaveSlots {
  const now = opts.now ?? (() => Date.now());
  const maxSlots = opts.maxSlots ?? DEFAULT_MAX_SLOTS;
  let idCounter = 0;
  const newId =
    opts.newId ??
    (() => `${now().toString(36)}${(idCounter++).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`);

  /** Every slot key found in storage, for rebuilding a lost or corrupted index. */
  function scanSlotKeys(): string[] {
    const ids: string[] = [];
    try {
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k && k.startsWith(SAVE_SLOT_KEY_PREFIX)) ids.push(k.slice(SAVE_SLOT_KEY_PREFIX.length));
      }
    } catch {
      /* unreadable storage: no slots */
    }
    return ids;
  }

  function writeIndex(idx: IndexFile): boolean {
    try {
      storage.setItem(SAVES_INDEX_KEY, JSON.stringify(idx));
      return true;
    } catch {
      return false;
    }
  }

  function readData(id: string): string | null {
    try {
      return storage.getItem(slotKey(id));
    } catch {
      return null;
    }
  }

  function rebuildIndex(): IndexFile {
    const slots: SaveSlotInfo[] = [];
    for (const id of scanSlotKeys()) {
      const data = readData(id);
      if (data == null) continue;
      slots.push({ id, name: 'Recovered save', savedAt: 0, bytes: data.length });
    }
    const idx: IndexFile = { v: 1, activeId: null, slots };
    if (slots.length > 0) writeIndex(idx);
    return idx;
  }

  /** The index as stored, healed if corrupted. Does not check slot data (see `list`). */
  function readIndex(): IndexFile {
    let raw: string | null = null;
    try {
      raw = storage.getItem(SAVES_INDEX_KEY);
    } catch {
      return { v: 1, activeId: null, slots: [] };
    }
    if (raw == null) {
      // No index at all: slots written by a lost index still count.
      return scanSlotKeys().length > 0 ? rebuildIndex() : { v: 1, activeId: null, slots: [] };
    }
    try {
      const parsed = JSON.parse(raw) as Partial<IndexFile> | null;
      if (!parsed || !Array.isArray(parsed.slots)) throw new Error('bad index');
      const slots = parsed.slots.filter(isSlotInfo);
      const activeId = typeof parsed.activeId === 'string' ? parsed.activeId : null;
      return { v: 1, activeId, slots };
    } catch {
      return rebuildIndex();
    }
  }

  function list(): SaveSlotInfo[] {
    const idx = readIndex();
    const alive = idx.slots.filter((s) => readData(s.id) != null);
    if (alive.length !== idx.slots.length) {
      const activeId = alive.some((s) => s.id === idx.activeId) ? idx.activeId : null;
      writeIndex({ v: 1, activeId, slots: alive });
    }
    return [...alive].sort((a, b) => b.savedAt - a.savedAt);
  }

  function saveSlot(input: SaveSlotInput): SaveResult {
    if (!input.data) return fail('invalid');
    const idx = readIndex();
    const existing = input.id ? idx.slots.find((s) => s.id === input.id) : undefined;
    if (!existing && idx.slots.length >= maxSlots) return fail('limit');

    let id = existing?.id ?? '';
    if (!id) {
      do id = newId();
      while (idx.slots.some((s) => s.id === id));
    }
    // An overwrite keeps what the slot already knew about its map unless the caller has fresher facts.
    const { id: _i, name: _n, savedAt: _s, bytes: _b, ...oldMeta } = existing ?? ({} as Partial<SaveSlotInfo>);
    const info: SaveSlotInfo = {
      ...oldMeta,
      ...(input.meta ?? {}),
      id,
      name:
        cleanName(input.name ?? '') || existing?.name || cleanName(input.nameIfNew ?? '') || DEFAULT_NAME,
      savedAt: Math.max(now(), (existing?.savedAt ?? 0) + 1),
      bytes: input.data.length,
    };

    // Data first: if the write is refused, the index is untouched and still describes what is stored.
    try {
      storage.setItem(slotKey(id), input.data);
    } catch (err) {
      return fail(failReason(err));
    }
    const slots = existing ? idx.slots.map((s) => (s.id === id ? info : s)) : [...idx.slots, info];
    if (!writeIndex({ v: 1, activeId: idx.activeId, slots })) {
      // A brand-new slot with no index entry would be an orphan; an overwrite already replaced the data.
      if (!existing) {
        try {
          storage.removeItem(slotKey(id));
        } catch {
          /* nothing more to do */
        }
      }
      return fail('quota');
    }
    return { ok: true, slot: info };
  }

  function rename(id: string, name: string): SaveResult {
    const idx = readIndex();
    const slot = idx.slots.find((s) => s.id === id);
    if (!slot) return fail('missing');
    const next = cleanName(name);
    if (!next) return fail('invalid');
    const updated = { ...slot, name: next };
    const ok = writeIndex({ ...idx, slots: idx.slots.map((s) => (s.id === id ? updated : s)) });
    return ok ? { ok: true, slot: updated } : fail('quota');
  }

  function duplicate(id: string, name?: string): SaveResult {
    const slot = readIndex().slots.find((s) => s.id === id);
    const data = slot ? readData(id) : null;
    if (!slot || data == null) return fail('missing');
    const { id: _id, name: _name, savedAt: _savedAt, bytes: _bytes, ...meta } = slot;
    return saveSlot({ name: name ?? nextCopyName(slot.name), data, meta });
  }

  /** "Metro (copy)", then "Metro (copy 2)", ...; copying a copy counts from the original's name. */
  function nextCopyName(from: string): string {
    const base = from.replace(/ \(copy(?: \d+)?\)$/, '');
    const taken = new Set(readIndex().slots.map((s) => s.name));
    const fit = (n: number): string => {
      const suffix = n === 1 ? ' (copy)' : ` (copy ${n})`;
      return base.slice(0, MAX_NAME_LEN - suffix.length) + suffix;
    };
    let n = 1;
    while (taken.has(fit(n))) n++;
    return fit(n);
  }

  function updateMeta(id: string, meta: SlotMeta): boolean {
    const idx = readIndex();
    if (!idx.slots.some((s) => s.id === id)) return false;
    return writeIndex({ ...idx, slots: idx.slots.map((s) => (s.id === id ? { ...s, ...meta } : s)) });
  }

  function remove(id: string): boolean {
    const idx = readIndex();
    if (!idx.slots.some((s) => s.id === id)) return false;
    try {
      storage.removeItem(slotKey(id));
    } catch {
      return false;
    }
    writeIndex({
      v: 1,
      activeId: idx.activeId === id ? null : idx.activeId,
      slots: idx.slots.filter((s) => s.id !== id),
    });
    return true;
  }

  function getActiveId(): string | null {
    const idx = readIndex();
    return idx.activeId && idx.slots.some((s) => s.id === idx.activeId) ? idx.activeId : null;
  }

  function setActiveId(id: string | null): void {
    const idx = readIndex();
    const next = id && idx.slots.some((s) => s.id === id) ? id : null;
    if (next === idx.activeId) return;
    writeIndex({ ...idx, activeId: next });
  }

  function migrateLegacy(legacyKey: string, o: { name: string; meta?: SlotMeta }): SaveSlotInfo | null {
    let raw: string | null = null;
    try {
      raw = storage.getItem(legacyKey);
    } catch {
      return null;
    }
    if (!raw) return null;
    // A move, not a copy: a big city may not fit twice in the browser's quota. The data is held here, so the old
    // key is freed first and put back untouched if the slot cannot be written.
    try {
      storage.removeItem(legacyKey);
    } catch {
      return null;
    }
    const res = saveSlot({ name: o.name, data: raw, meta: o.meta });
    if (!res.ok) {
      try {
        storage.setItem(legacyKey, raw);
      } catch {
        /* it was there a moment ago; nothing better to do */
      }
      return null;
    }
    if (!getActiveId()) setActiveId(res.slot.id);
    return res.slot;
  }

  return {
    list,
    get: (id) => list().find((s) => s.id === id) ?? null,
    load: (id) => readData(id),
    saveSlot,
    rename,
    duplicate,
    remove,
    updateMeta,
    getActiveId,
    setActiveId,
    migrateLegacy,
    totalBytes: () => readIndex().slots.reduce((n, s) => n + s.bytes, 0),
  };
}
