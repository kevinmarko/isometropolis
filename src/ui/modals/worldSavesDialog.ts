/**
 * Extracted World picker and Saved Games dialog handlers from modals.ts.
 */
import type { ModalsDependencies } from '../modals.ts';
import { SCENARIO_DEFS } from '../../sim/scenarios.ts';
import type { SaveResult, SaveSlotInfo } from '../../sim/saveSlots.ts';
import { CALENDAR_DEFAULTS, presetForYearLength, setYearLengthPreference } from '../../sim/calendar.ts';
import { createShowcaseMetropolis } from '../../sim/showcaseCity.ts';
import { WorldState } from '../../sim/engine.ts';
import {
  getNewWorldSetup,
  renderPlayModePickerHtml,
  toWorldOptions,
  wirePlayModePicker,
} from '../newWorldSetup.ts';
import { CRISIS_DEFS, CRISIS_KINDS } from '../../sim/crisisSettings.ts';
import { MapPreset, ScenarioId } from '../../types.ts';
import { closeTopLayer } from '../a11yFallbacks.ts';
import { renderWorldViewHtml } from '../pantheonModalView.ts';

export interface WorldSavesHost {
  deps: ModalsDependencies;
  worldDialog: HTMLDialogElement;
  worldBody: HTMLElement;
  savesEditing: { id: string; mode: 'rename' | 'delete' | 'overwrite' } | null;
  savesNote: string;
  savesNoteBad: boolean;
  saveNameDirty: boolean;
  renderPresetCards: () => string;
  paintPresetThumbs: (root: ParentNode, isOpen?: () => boolean) => void;
  getPickerSeed: () => number;
  rerollPickerSeed: () => void;
}

function formatSavedAt(ms: number): string {
  if (!ms) return 'time unknown';
  const secs = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (secs < 60) return 'saved just now';
  if (secs < 3600) return `saved ${Math.round(secs / 60)} min ago`;
  if (secs < 86_400) return `saved ${Math.round(secs / 3600)} h ago`;
  return `saved ${new Date(ms).toLocaleDateString()}`;
}

function esc(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * The city power panel's battery bar: how much energy the grid's battery parks hold. Empty text when the city has no
 * finished battery park, so the panel stays as it was. Pure; the caller puts the markup in the panel.
 */

export function openWorldImpl(
  host: WorldSavesHost): void {
    host.saveNameDirty = false;
    renderWorldImpl(host);
    if (!host.worldDialog.open) host.worldDialog.showModal();
    if (host.deps.saveSlots?.unsavedSwap?.problem()) {
      host.worldBody.querySelector<HTMLButtonElement>('[data-unsaved-act="export"]')?.focus();
    }
  }

export function renderWorldImpl(
  host: WorldSavesHost): void {
    const state = host.deps.getState();

    host.worldBody.innerHTML = renderWorldViewHtml({
      state,
      savedGamesHtml: renderSavedGamesSectionImpl(host, state),
      playModePickerHtml: renderPlayModePickerHtml('world', getNewWorldSetup()),
      presetCardsHtml: host.renderPresetCards(),
    });

    const commitWorldRename = (): void => {
      const inp = document.getElementById('world-name-input') as HTMLInputElement | null;
      const val = inp?.value.trim() ?? '';
      if (val) {
        state.worldName = val;
        const saveInp = document.getElementById('save-new-name') as HTMLInputElement | null;
        if (saveInp && !host.saveNameDirty) saveInp.value = val;
        host.deps.onStateMutated(`World renamed to ${val}`, 'click');
      }
    };
    document.getElementById('btn-rename-world')?.addEventListener('click', commitWorldRename);
    const worldNameInp = document.getElementById('world-name-input') as HTMLInputElement | null;
    worldNameInp?.addEventListener('input', () => {
      const saveInp = document.getElementById('save-new-name') as HTMLInputElement | null;
      if (saveInp && !host.saveNameDirty) saveInp.value = worldNameInp.value;
    });
    worldNameInp?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        commitWorldRename();
      }
    });

    host.worldBody
      .querySelectorAll<HTMLButtonElement>('[data-world-pacing-mode]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const mode = btn.dataset.worldPacingMode as import('../../types.ts').WarfarePacingMode;
          state.setWarfarePacingMode(mode);
          host.deps.onStateMutated(
            `Warfare pacing set to ${WorldState.WARFARE_PACING_DEFS[mode].label}`,
            'click'
          );
          renderWorldImpl(host);
        });
      });

    host.worldBody.querySelectorAll<HTMLButtonElement>('[data-crisis-master]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = state.setCrisisSettings({ enabled: !state.getCrisisSettings().enabled });
        host.deps.onStateMutated(next.enabled ? 'Crises switched back on' : 'Crises off — relaxed mode', 'click');
        renderWorldImpl(host);
      });
    });

    host.worldBody.querySelectorAll<HTMLButtonElement>('[data-crisis-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.crisisKind as (typeof CRISIS_KINDS)[number];
        if (!CRISIS_KINDS.includes(kind)) return;
        const next = state.setCrisisSettings({ [kind]: !state.getCrisisSettings()[kind] });
        host.deps.onStateMutated(
          `${CRISIS_DEFS[kind].label} ${next[kind] ? 'on' : 'off'}${next.enabled ? '' : ' (master switch is off)'}`,
          'click'
        );
        renderWorldImpl(host);
      });
    });

    host.worldBody.querySelectorAll<HTMLButtonElement>('[data-year-length]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ticks = Number(btn.dataset.yearLength);
        const preset = presetForYearLength(ticks);
        if (!preset || state.activeScenario) return;
        state.setYearLengthTicks(ticks);
        setYearLengthPreference(ticks); // the player's choice wins over a save's (CALENDAR_DEFAULTS)
        host.deps.onStateMutated(`Calendar pace set to ${preset.label} per season cycle`, 'click');
        renderWorldImpl(host);
      });
    });

    // New worlds use the player's calendar pace (not the current world's, which is Classic during a scenario).
    const keepYearLength = CALENDAR_DEFAULTS.playerYearLengthTicks ?? CALENDAR_DEFAULTS.yearLengthTicks;

    wirePlayModePicker(host.worldBody, 'world', () => {
      host.deps.onUiFeedback?.(undefined, 'click');
    });

    host.worldBody.querySelectorAll<HTMLButtonElement>('[data-scenario-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.scenarioId as ScenarioId;
        const scDef = SCENARIO_DEFS[sid];
        const next = new WorldState(scDef.preset, scDef.seed);
        next.startScenario(sid); // runs on the Classic year whatever the player's pace
        if (host.deps.replaceState(next, scDef.preset, scDef.title) === false) return;
        void closeTopLayer(host.worldDialog);
      });
    });

    document.getElementById('btn-load-sc3k-showcase')?.addEventListener('click', () => {
      const next = createShowcaseMetropolis();
      next.setYearLengthTicks(keepYearLength);
      if (host.deps.replaceState(next, 'living_pantheon', 'SimCity 3000 Showcase') === false) return;
      void closeTopLayer(host.worldDialog);
    });

    host.worldBody.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.preset as MapPreset;
        const seed = host.getPickerSeed(); // [feat-worldgen-terraform] the seed the thumbnail showed
        const next = new WorldState(preset, seed, false, toWorldOptions(getNewWorldSetup()));
        next.setYearLengthTicks(keepYearLength);
        host.rerollPickerSeed(); // [feat-worldgen-terraform] next time the picker opens it shows fresh shapes
        if (host.deps.replaceState(next, preset) === false) return;
        void closeTopLayer(host.worldDialog);
      });
    });

    // [feat-worldgen-terraform]
    host.paintPresetThumbs(host.worldBody, () => host.worldDialog.open);
    document.getElementById('btn-reroll-world-seed')?.addEventListener('click', () => {
      host.rerollPickerSeed();
      host.paintPresetThumbs(host.worldBody, () => host.worldDialog.open);
    });
    document.getElementById('btn-open-map-studio')?.addEventListener('click', () => {
      const openStudio = host.deps.openMapGenerator;
      if (!openStudio) return;
      void closeTopLayer(host.worldDialog).then(() => {
        openStudio();
      });
    });
    // [/feat-worldgen-terraform]

    wireSavedGamesImpl(host);
  }

  // ---- Saved Games (several saves in browser storage) ----

export function renderSavedGamesSectionImpl(
  host: WorldSavesHost,state: WorldState): string {
    const api = host.deps.saveSlots;
    if (!api) {
      return `<section class="modal-section">
        <h3>Save &amp; Restore</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" id="btn-save-local" class="primary-btn">Save to Browser</button>
          <button type="button" id="btn-load-local" class="secondary-btn">Load Browser Save</button>
        </div>
      </section>`;
    }
    const slots = api.list();
    const activeId = api.activeId();
    const usedMb = api.totalBytes() / 1_000_000;
    const rows = slots.map((slot) => renderSavedGameRowImpl(host, slot, slot.id === activeId)).join('');
    return `<section class="modal-section" id="saved-games-section" aria-labelledby="saved-games-title">
      <h3 id="saved-games-title">💾 Saved Games</h3>
      <div class="insp-k">Each saved game keeps its own map and city. Your city autosaves into the slot marked Playing; starting a new world or loading another save never overwrites it.
        <kbd>Ctrl/⌘+S</kbd> saves now.</div>
      ${renderUnsavedSwapHtml(api.unsavedSwap?.problem() ?? null, state.worldName)}
      <div class="save-new-row">
        <label for="save-new-name" class="sr-only">Name for a new saved game</label>
        <input type="text" id="save-new-name" class="text-input" maxlength="48" value="${esc(state.worldName)}" autocomplete="off" />
        <button type="button" id="btn-save-new" class="primary-btn">Save as new</button>
        <button type="button" id="btn-import-save" class="secondary-btn" title="Load a saved game from a .json file you exported">Import file…</button>
        <input type="file" id="save-import-file" accept=".json,application/json" hidden />
      </div>
      <div id="save-slots-note" class="save-slots-note${host.savesNoteBad ? ' save-slots-note-bad' : ''}" role="status" aria-live="polite">${esc(host.savesNote)}</div>
      ${
        rows
          ? `<ul class="save-slot-list" aria-label="Saved games">${rows}</ul>`
          : `<p class="insp-k">No saved games yet. Press <strong>Save as new</strong>, or just play: your city autosaves.</p>`
      }
      <div class="insp-k">Saved games use about ${usedMb.toFixed(1)} MB of your browser's storage (browsers allow roughly 5–10 MB). If it fills up, export a game to a file and delete it here.</div>
    </section>`;
  }

/** Shown when another world was asked for and this city could not be saved: nothing is lost until the player says so. */
function renderUnsavedSwapHtml(problem: string | null, cityName: string): string {
    if (!problem) return '';
    return `<div class="save-slot save-slot-active" role="group" aria-label="Your city is not saved">
        <span class="save-slot-main save-slot-warn"><strong>“${esc(cityName)}” could not be saved, so it is still open.</strong> ${esc(problem)}
          If you leave it now, whatever has not been saved is lost.</span>
        <div class="save-slot-actions">
          <button type="button" class="primary-btn" data-unsaved-act="export">Export this city to a file</button>
          <button type="button" class="danger-action-btn" data-unsaved-act="leave">Leave without saving</button>
          <button type="button" class="secondary-btn" data-unsaved-act="stay">Keep playing</button>
        </div>
      </div>`;
  }

export function renderSavedGameRowImpl(
  host: WorldSavesHost,slot: SaveSlotInfo, isActive: boolean): string {
    const editing = host.savesEditing?.id === slot.id ? host.savesEditing.mode : null;
    const ageRoman = slot.era ? ['I', 'II', 'III'][slot.era - 1] : undefined;
    const bits = [
      slot.mapLabel ? esc(slot.mapLabel) : null,
      slot.seed != null ? `seed ${slot.seed}` : null,
      ageRoman ? `Age ${ageRoman}` : null,
      slot.population != null ? `${slot.population.toLocaleString()} pop` : null,
      slot.year != null ? `Year ${slot.year}` : null,
      formatSavedAt(slot.savedAt),
      `${(slot.bytes / 1_000_000).toFixed(1)} MB`,
    ].filter(Boolean);
    const nameEsc = esc(slot.name);
    const id = esc(slot.id);
    let body: string;
    if (editing === 'rename') {
      body = `<div class="save-slot-edit">
        <label for="save-rename-${id}" class="sr-only">New name for ${nameEsc}</label>
        <input type="text" id="save-rename-${id}" class="text-input" maxlength="48" value="${nameEsc}" data-save-rename-input="${id}" />
        <button type="button" class="primary-btn" data-save-act="rename-ok" data-slot-id="${id}">Rename</button>
        <button type="button" class="secondary-btn" data-save-act="cancel" data-slot-id="${id}">Cancel</button>
      </div>`;
    } else if (editing === 'delete') {
      body = `<div class="save-slot-edit">
        <span class="save-slot-warn">Delete “${nameEsc}”? This cannot be undone.${isActive ? ' The game you are playing stays open and will save to a new slot.' : ''}</span>
        <button type="button" class="danger-action-btn" data-save-act="delete-ok" data-slot-id="${id}">Delete</button>
        <button type="button" class="secondary-btn" data-save-act="cancel" data-slot-id="${id}">Keep it</button>
      </div>`;
    } else if (editing === 'overwrite') {
      body = `<div class="save-slot-edit">
        <span class="save-slot-warn">Replace “${nameEsc}” with the city you are playing now?</span>
        <button type="button" class="danger-action-btn" data-save-act="overwrite-ok" data-slot-id="${id}">Replace</button>
        <button type="button" class="secondary-btn" data-save-act="cancel" data-slot-id="${id}">Cancel</button>
      </div>`;
    } else {
      body = `<div class="save-slot-actions">
        ${isActive ? '' : `<button type="button" class="primary-btn" data-save-act="load" data-slot-id="${id}" aria-label="Load ${nameEsc}">Load</button>`}
        <button type="button" class="${isActive ? 'primary-btn' : 'secondary-btn'}" data-save-act="${isActive ? 'save-now' : 'overwrite'}" data-slot-id="${id}" aria-label="${isActive ? 'Save now to' : 'Save current city over'} ${nameEsc}">${isActive ? 'Save now' : 'Save here'}</button>
        <button type="button" class="secondary-btn" data-save-act="rename" data-slot-id="${id}" aria-label="Rename ${nameEsc}">Rename</button>
        <button type="button" class="secondary-btn" data-save-act="duplicate" data-slot-id="${id}" aria-label="Duplicate ${nameEsc}">Duplicate</button>
        <button type="button" class="secondary-btn" data-save-act="export" data-slot-id="${id}" aria-label="Export ${nameEsc} to a file">Export</button>
        <button type="button" class="secondary-btn" data-save-act="delete" data-slot-id="${id}" aria-label="Delete ${nameEsc}">Delete</button>
      </div>`;
    }
    return `<li class="save-slot${isActive ? ' save-slot-active' : ''}" data-slot-row="${id}">
      <div class="save-slot-main">
        <strong class="save-slot-name">${nameEsc}</strong>${isActive ? ' <span class="save-slot-badge">Playing</span>' : ''}
        <div class="insp-k">${bits.join(' · ')}</div>
      </div>
      ${body}
    </li>`;
  }

export function setSavesNoteImpl(
  host: WorldSavesHost,text: string, bad = false): void {
    host.savesNote = text;
    host.savesNoteBad = bad;
  }

export function applySaveResultImpl(
  host: WorldSavesHost,res: SaveResult, okText: string): boolean {
    if (res.ok) setSavesNoteImpl(host, okText);
    else setSavesNoteImpl(host, res.message, true);
    return res.ok;
  }

export function wireSavedGamesImpl(
  host: WorldSavesHost): void {
    const api = host.deps.saveSlots;
    if (!api) {
      document.getElementById('btn-save-local')?.addEventListener('click', () => {
        host.deps.saveToLocalStorage();
      });
      document.getElementById('btn-load-local')?.addEventListener('click', () => {
        if (host.deps.loadFromLocalStorage()) {
          void closeTopLayer(host.worldDialog);
        }
      });
      return;
    }

    const refocus = (selector: string): void => {
      renderWorldImpl(host);
      (host.worldBody.querySelector(selector) as HTMLElement | null)?.focus();
    };

    const saveNewInput = document.getElementById('save-new-name') as HTMLInputElement | null;
    saveNewInput?.addEventListener('input', () => {
      host.saveNameDirty = true;
    });
    saveNewInput?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        document.getElementById('btn-save-new')?.click();
      }
    });
    document.getElementById('btn-save-new')?.addEventListener('click', () => {
      const input = document.getElementById('save-new-name') as HTMLInputElement | null;
      const res = api.saveAsNew((input?.value ?? '').trim() || host.deps.getState().worldName);
      host.saveNameDirty = false;
      applySaveResultImpl(host, res, res.ok ? `Saved as “${res.slot.name}”.` : '');
      host.savesEditing = null;
      refocus('#btn-save-new');
    });

    const fileInput = document.getElementById('save-import-file') as HTMLInputElement | null;
    document.getElementById('btn-import-save')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      void api.importFromFile(file).then((res) => {
        applySaveResultImpl(host, res, res.ok ? `Imported “${res.slot.name}”. Press Load to play it.` : '');
        refocus('#btn-import-save');
      });
    });

    host.worldBody.querySelectorAll<HTMLButtonElement>('[data-unsaved-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const waiting = api.unsavedSwap;
        if (!waiting) return;
        if (btn.dataset.unsavedAct === 'export') {
          const ok = waiting.exportCity();
          setSavesNoteImpl(host, ok ? 'Exported this city to a file.' : 'Could not export this city.', !ok);
          refocus('[data-unsaved-act="export"]');
        } else if (btn.dataset.unsavedAct === 'leave') {
          if (waiting.leave()) void closeTopLayer(host.worldDialog);
          else refocus('#btn-save-new');
        } else {
          waiting.stay();
          renderWorldImpl(host);
          void closeTopLayer(host.worldDialog);
        }
      });
    });

    host.worldBody.querySelectorAll<HTMLButtonElement>('[data-save-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.slotId ?? '';
        const act = btn.dataset.saveAct;
        const slotBtn = `[data-slot-id="${id}"]`;
        const nameOf = (): string => api.list().find((x) => x.id === id)?.name ?? 'saved game';
        switch (act) {
          case 'load':
            if (api.load(id)) void closeTopLayer(host.worldDialog);
            return;
          case 'save-now': {
            const res = api.saveInto(id);
            applySaveResultImpl(host, res, res.ok ? `Saved “${res.slot.name}”.` : '');
            refocus(`[data-save-act="save-now"]${slotBtn}`);
            return;
          }
          case 'overwrite':
            host.savesEditing = { id, mode: 'overwrite' };
            refocus(`[data-save-act="overwrite-ok"]${slotBtn}`);
            return;
          case 'overwrite-ok': {
            const res = api.saveInto(id);
            host.savesEditing = null;
            applySaveResultImpl(host, res, res.ok ? `Replaced “${res.slot.name}” with your current city.` : '');
            refocus(`[data-save-act="save-now"]${slotBtn}`);
            return;
          }
          case 'rename':
            host.savesEditing = { id, mode: 'rename' };
            refocus(`[data-save-rename-input="${id}"]`);
            return;
          case 'rename-ok': {
            const input = host.worldBody.querySelector<HTMLInputElement>(`[data-save-rename-input="${id}"]`);
            const res = api.rename(id, input?.value ?? '');
            if (res.ok) host.savesEditing = null;
            applySaveResultImpl(host, res, res.ok ? `Renamed to “${res.slot.name}”.` : '');
            refocus(res.ok ? `[data-save-act="rename"]${slotBtn}` : `[data-save-rename-input="${id}"]`);
            return;
          }
          case 'duplicate': {
            const res = api.duplicate(id);
            applySaveResultImpl(host, res, res.ok ? `Duplicated as “${res.slot.name}”.` : '');
            refocus('#btn-save-new');
            return;
          }
          case 'export': {
            const ok = api.exportToFile(id);
            setSavesNoteImpl(host, ok ? `Exported “${nameOf()}”.` : 'Could not export that saved game.', !ok);
            refocus(`[data-save-act="export"]${slotBtn}`);
            return;
          }
          case 'delete':
            host.savesEditing = { id, mode: 'delete' };
            refocus(`[data-save-act="cancel"]${slotBtn}`);
            return;
          case 'delete-ok': {
            const name = nameOf();
            const gone = api.remove(id);
            host.savesEditing = null;
            setSavesNoteImpl(host, gone ? `Deleted “${name}”.` : 'That saved game was already gone.', !gone);
            refocus('#btn-save-new');
            return;
          }
          case 'cancel':
            host.savesEditing = null;
            refocus(`[data-save-act="rename"]${slotBtn}`);
            return;
        }
      });
    });
    host.worldBody.querySelectorAll<HTMLInputElement>('[data-save-rename-input]').forEach((inp) => {
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          host.worldBody.querySelector<HTMLButtonElement>('[data-save-act="rename-ok"]')?.click();
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          const slotId = host.savesEditing?.id ?? '';
          host.savesEditing = null;
          renderWorldImpl(host);
          if (slotId) {
            const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(slotId) : slotId.replace(/["\\]/g, '\\$&');
            host.worldBody.querySelector<HTMLButtonElement>(`[data-save-act="rename"][data-slot-id="${safeId}"]`)?.focus();
          }
        }
      });
    });
  }

