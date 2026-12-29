import type { BuildSfxMaterial, SoundEngine } from '../audio.ts';

const lineSfxMat = (mode: string): BuildSfxMaterial =>
  mode === 'bus' || mode === 'tour_bus' || mode === 'ferry' || mode === 'water_taxi' ? 'road' : 'metal';
import type { LineBuilderOverlayState } from '../render/sprites.ts';
import { TRANSIT_LINE_COLOR_SWATCHES, transitLineColor } from '../render3d/dynamic/transitService.ts';
import { getMultiTileSize, hubSupportsMode, isViaductStation } from '../sim/constants.ts';
import type { WorldState } from '../sim/engine.ts';
import { Coord, MAP_SIZE, StructureType, Tile, TransitMode, ViewLayerMode } from '../types.ts';
import type { HudView } from '../ui/hud.ts';
import type { UxHud } from '../ui/uxTooling.ts';

export interface LineBuilderSession {
  mode: TransitMode;
  editLineId: string | null;
  name: string;
  nameUserEdited: boolean;
  color: string;
  stops: Coord[];
  loop: boolean;
  previewPath: Coord[];
  legPaths: Coord[][];
  failedLeg: number;
  valid: boolean;
  reason?: string;
  candidateStations: Coord[];
  insertAt: number | null;
}

export function findLegIndexNearTile(
  legPaths: readonly (readonly Coord[])[],
  tile: Coord,
  maxDist = 1.0
): number {
  let bestLeg = -1;
  let bestDist = maxDist + 1e-6;
  for (let legIdx = 0; legIdx < legPaths.length; legIdx++) {
    const path = legPaths[legIdx];
    if (!path || path.length === 0) continue;
    for (let i = 0; i < path.length; i++) {
      const d = Math.hypot(path[i].x - tile.x, path[i].y - tile.y);
      if (d < bestDist) {
        bestDist = d;
        bestLeg = legIdx;
      }
    }
  }
  return bestLeg;
}

function modeDisplayLabel(mode: TransitMode): string {
  switch (mode) {
    case 'metro':
      return 'Subway';
    case 'ferry':
      return 'Ferry';
    case 'tour_bus':
      return 'Tour Bus';
    case 'el_rail':
      return 'El-Rail';
    case 'hsr':
      return 'HSR';
    case 'rail':
      return 'Rail';
    case 'tram':
      return 'Tram';
    case 'bus':
      return 'Bus';
    default:
      return mode.toUpperCase();
  }
}

function formatStopLabel(state: WorldState, st: Coord): string {
  const raw = state.tiles[st.y]?.[st.x];
  const anchor = raw?.multiTileOrigin
    ? state.tiles[raw.multiTileOrigin.y]?.[raw.multiTileOrigin.x] ?? raw
    : raw;
  switch (anchor?.structure) {
    case 'transit_hub':
      return 'Hub';
    case 'ferry_transit_hub':
      return 'Ferry Hub';
    case 'grand_central_hall':
    case 'grand_central':
      return 'Grand Central';
    case 'train_station':
      return 'Rail Stn';
    case 'metro_station':
      return 'Subway';
    case 'ferry_terminal':
      return 'Ferry Pier';
    case 'cruise_terminal':
      return 'Cruise Pier';
    case 'tour_bus_depot':
      return 'Tour Depot';
    case 'transit_depot':
      return 'Bus Depot';
    case 'regional_airport':
    case 'international_airport':
      return 'Airport';
    case 'airdock':
      return 'Skyport';
    default:
      return `(${st.x},${st.y})`;
  }
}

const TOUR_BUS_STOP_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'tour_bus_depot',
  'regional_airport',
  'international_airport',
  'cruise_terminal',
  'airdock',
  'grand_central',
  'ferry_terminal',
  'grand_hotel',
  'beach_resort',
  'museum',
  'art_museum',
  'natural_history_museum',
  'opera_house',
  'stadium',
  'arena',
  'zoo',
  'theme_park_gate',
  'roller_coaster',
  'ferris_wheel',
  'water_park',
  'neon_casino',
  'department_store',
  'boutique_arcade',
  'emporium',
  'market',
  'observation_tower',
  'cathedral',
  'botanical_dome',
  'wonder',
  'town_hall',
]);

export function isStationForBuilderMode(
  t: Tile | undefined,
  mode: TransitMode,
  civId: number,
  hasPortal = false
): boolean {
  if (!t) return false;
  if (t.ownerCivId !== null && t.ownerCivId !== civId) return false;
  if (hubSupportsMode(t.structure, mode)) return true;
  if (mode === 'ferry') {
    return (
      t.structure === 'ferry_terminal' ||
      t.structure === 'ferry_transit_hub' ||
      t.structure === 'cruise_terminal'
    );
  }
  if (mode === 'metro') {
    if (
      t.hasSubwayStation ||
      t.structure === 'metro_station' ||
      t.structure === 'grand_central' ||
      t.structure === 'grand_central_hall' ||
      t.structure === 'transit_hub' ||
      t.structure === 'transit_portal'
    ) {
      return true;
    }
    return hasPortal && (t.structure === 'train_station' || isViaductStation(t));
  }
  if (mode === 'rail' || mode === 'el_rail' || mode === 'hsr') {
    if (
      t.structure === 'train_station' ||
      t.structure === 'grand_central' ||
      t.structure === 'grand_central_hall' ||
      t.structure === 'transit_hub' ||
      t.structure === 'transit_portal' ||
      isViaductStation(t)
    ) {
      return true;
    }
    return hasPortal && Boolean(t.hasSubwayStation || t.structure === 'metro_station');
  }
  if (mode === 'tram') {
    return (
      t.manualStopKind === 'tram' ||
      t.structure === 'transit_depot' ||
      t.structure === 'train_station' ||
      t.structure === 'grand_central' ||
      t.structure === 'grand_central_hall'
    );
  }
  if (mode === 'tour_bus') {
    return Boolean(
      t.hasTourBusStop ||
        t.manualStopKind === 'tour_bus' ||
        TOUR_BUS_STOP_STRUCTURES.has(t.structure)
    );
  }
  if (mode === 'bus') {
    return Boolean(
      t.hasBusStop ||
        t.manualStopKind === 'bus' ||
        t.structure === 'transit_depot' ||
        t.structure === 'train_station' ||
        t.structure === 'grand_central' ||
        t.structure === 'grand_central_hall' ||
        t.structure === 'metro_station' ||
        t.structure === 'ferry_terminal' ||
        t.structure === 'town_hall'
    );
  }
  return false;
}

export interface LineBuilderDeps {
  getState: () => WorldState;
  getHoverTile: () => Coord | null;
  getViewLayer: () => ViewLayerMode;
  toggleUndergroundMode: (force?: ViewLayerMode) => void;
  getUx: () => UxHud;
  getHud: () => HudView;
  getSound: () => SoundEngine;
  markUnsaved: () => void;
  refreshInspector: () => void;
  onOpen?: () => void;
}

export function createLineBuilderController(deps: LineBuilderDeps) {
  let session: LineBuilderSession | null = null;
  let hoverKey = '';
  let hoverPreviewPath: Coord[] = [];

  function invalidateHoverCache(): void {
    hoverKey = '';
    hoverPreviewPath = [];
  }

  function civHasTransitPortal(civId: number): boolean {
    const state = deps.getState();
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = state.tiles[y];
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = row[x];
        if (t.structure === 'transit_portal' && (t.ownerCivId === null || t.ownerCivId === civId)) return true;
      }
    }
    return false;
  }

  function collectCandidateStations(mode: TransitMode): Coord[] {
    const state = deps.getState();
    const civId = state.chosenCivId;
    const hasPortal = (mode === 'metro' || mode === 'rail' || mode === 'el_rail') && civHasTransitPortal(civId);
    const out: Coord[] = [];
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = state.tiles[y];
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = row[x];
        if (!t || (t.multiTileOrigin && (t.multiTileOrigin.x !== x || t.multiTileOrigin.y !== y))) continue;
        if (isStationForBuilderMode(t, mode, civId, hasPortal)) out.push({ x, y });
      }
    }
    return out;
  }

  function findStationNear(tile: Coord | null, candidates: readonly Coord[]): Coord | null {
    if (!tile) return null;
    const state = deps.getState();
    const clicked = state.tiles[tile.y]?.[tile.x];
    const anchor = clicked?.multiTileOrigin ?? tile;
    let best: Coord | null = null;
    let bestD = 1.6;
    for (const c of candidates) {
      if (c.x === anchor.x && c.y === anchor.y) return c;
      const ct = state.tiles[c.y]?.[c.x];
      const { w: mw, h: mh } = ct ? getMultiTileSize(ct) : { w: 1, h: 1 };
      const distX = tile.x < c.x ? c.x - tile.x : tile.x >= c.x + mw ? tile.x - (c.x + mw - 1) : 0;
      const distY = tile.y < c.y ? c.y - tile.y : tile.y >= c.y + mh ? tile.y - (c.y + mh - 1) : 0;
      const d = Math.hypot(distX, distY);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  function suggestNameAndColor(mode: TransitMode): { name: string; color: string } {
    const state = deps.getState();
    const existing = state.transitLines.filter((l) => l.civId === state.chosenCivId && l.mode === mode);
    const used = new Set(existing.map((l) => (l.color ?? '').toLowerCase()));
    const swatch =
      TRANSIT_LINE_COLOR_SWATCHES.find((s) => !used.has(s.hex.toLowerCase())) ??
      TRANSIT_LINE_COLOR_SWATCHES[existing.length % TRANSIT_LINE_COLOR_SWATCHES.length];
    const prefix =
      mode === 'metro'
        ? 'M'
        : mode === 'rail'
          ? 'R'
          : mode === 'el_rail'
            ? 'E'
            : mode === 'hsr'
              ? 'H'
              : mode === 'tram'
                ? 'T'
                : mode === 'ferry'
                  ? 'F'
                  : mode === 'tour_bus'
                    ? 'TB'
                    : 'B';
    const suffix = mode === 'tour_bus' ? 'Sightseeing Loop' : 'Line';
    return { name: `${prefix}${existing.length + 1} ${swatch.name} ${suffix}`, color: swatch.hex };
  }

  function syncDom(): void {
    const bar = document.getElementById('line-builder-bar');
    if (!bar) return;
    const s = session;
    bar.hidden = !s;
    if (!s) return;
    const titleEl = document.getElementById('lb-title');
    if (titleEl) titleEl.textContent = s.editLineId ? '🗺️ Edit Transit Line' : '🗺️ Build Transit Line';
    for (const btn of bar.querySelectorAll<HTMLButtonElement>('.lb-mode-btn')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.lbMode === s.mode));
      btn.disabled = Boolean(s.editLineId);
    }
    const nameInput = document.getElementById('lb-name-input') as HTMLInputElement | null;
    if (nameInput && nameInput.value !== s.name) nameInput.value = s.name;

    const swWrap = document.getElementById('lb-color-swatches');
    if (swWrap) {
      if (swWrap.childElementCount === 0) {
        swWrap.innerHTML = TRANSIT_LINE_COLOR_SWATCHES.map(
          (sw) =>
            `<button type="button" class="lb-swatch" data-lb-color="${sw.hex}" style="background:${sw.hex}" title="${sw.name}" aria-label="${sw.name}" aria-pressed="false"></button>`
        ).join('');
      }
      for (const swBtn of swWrap.querySelectorAll<HTMLButtonElement>('.lb-swatch')) {
        swBtn.setAttribute('aria-pressed', String(swBtn.dataset.lbColor?.toLowerCase() === s.color.toLowerCase()));
      }
    }

    const loopBtn = document.getElementById('lb-loop-btn') as HTMLButtonElement | null;
    if (loopBtn) {
      loopBtn.setAttribute('aria-pressed', String(s.loop));
      loopBtn.textContent = s.loop ? '🔄 Circle Loop' : '⇄ End-to-End';
    }
    const undoBtn = document.getElementById('lb-undo-btn') as HTMLButtonElement | null;
    if (undoBtn) undoBtn.disabled = s.stops.length === 0;
    const saveBtn = document.getElementById('lb-save-btn') as HTMLButtonElement | null;
    if (saveBtn) {
      saveBtn.disabled = !s.valid || s.stops.length < 2;
      saveBtn.textContent = s.editLineId ? '✓ Update Line' : '✓ Save Line';
    }

    const stopsEl = document.getElementById('lb-stops-list');
    if (stopsEl) {
      const state = deps.getState();
      const parts: string[] = [];
      for (let idx = 0; idx < s.stops.length; idx++) {
        const st = s.stops[idx];
        const lbl = formatStopLabel(state, st);
        const canLeft = idx > 0;
        const canRight = idx < s.stops.length - 1;
        parts.push(
          `<span class="lb-chip" title="${lbl} (${st.x}, ${st.y})">` +
            `<span class="lb-chip-num" style="background:${s.color}">${idx + 1}</span>` +
            `<span class="lb-chip-lbl">${lbl}</span>` +
            `<button type="button" class="lb-chip-move" data-lb-move="${idx}:-1" aria-label="Move stop ${idx + 1} earlier"${canLeft ? '' : ' disabled'}>◀</button>` +
            `<button type="button" class="lb-chip-move" data-lb-move="${idx}:1" aria-label="Move stop ${idx + 1} later"${canRight ? '' : ' disabled'}>▶</button>` +
            `<button type="button" class="lb-chip-rm" data-lb-rm="${idx}" aria-label="Remove stop ${idx + 1}">✕</button>` +
          `</span>`
        );
        const showInsertAfter = idx < s.stops.length - 1 || (s.loop && s.stops.length >= 2);
        if (showInsertAfter) {
          const insIdx = idx + 1;
          const pressed = s.insertAt === insIdx;
          parts.push(
            `<button type="button" class="lb-insert-btn" data-lb-insert="${insIdx}" aria-pressed="${pressed}" title="Insert a stop after Stop ${idx + 1}" aria-label="Insert stop after stop ${idx + 1}">+</button>`
          );
        }
      }
      if (s.loop && s.stops.length >= 2) {
        const firstLbl = formatStopLabel(state, s.stops[0]);
        parts.push(
          `<span class="lb-chip"><span class="lb-chip-num" style="background:${s.color}">1</span>🔄 ${firstLbl}</span>`
        );
      }
      stopsEl.innerHTML = parts.join('');
    }

    const statusEl = document.getElementById('lb-status');
    if (statusEl) {
      statusEl.classList.remove('lb-err', 'lb-ok');
      if (s.candidateStations.length < 2) {
        statusEl.classList.add('lb-err');
        statusEl.textContent =
          s.mode === 'tour_bus'
            ? 'Build at least 2 Tour Bus stops, Gateways (Airports / Cruise Pier), Hotels, or Sightseeing landmarks connected by roads first.'
            : s.mode === 'ferry'
              ? 'Build at least 2 Ferry Piers, Ferry Transit Hubs, or Cruise Terminals connected by a navigable waterway first.'
              : `Build at least 2 ${modeDisplayLabel(s.mode)} stations connected by ${s.mode === 'metro' ? 'subway tunnels' : s.mode === 'bus' || s.mode === 'tram' ? 'roads' : 'tunnels/tracks'} first.`;
      } else if (s.insertAt !== null) {
        const prevNum = Math.max(1, s.insertAt);
        const nextNum = s.loop && s.insertAt >= s.stops.length ? 1 : Math.min(s.stops.length, s.insertAt + 1);
        statusEl.textContent = `Inserting stop between Stop ${prevNum} and Stop ${nextNum} — click a highlighted station (or press Esc to cancel).`;
      } else if (s.stops.length < 2) {
        statusEl.textContent =
          s.stops.length === 0
            ? `Click highlighted stations on the map in order (1 → 2 → 3...). ${s.candidateStations.length} stations found.`
            : 'Click the next station along the route...';
      } else if (!s.valid) {
        statusEl.classList.add('lb-err');
        statusEl.textContent = `⚠️ ${s.reason ?? 'Route disconnected'}`;
      } else {
        statusEl.classList.add('lb-ok');
        statusEl.textContent = `✅ ${s.stops.length} stops · ${s.previewPath.length} tiles${s.loop ? ' (Circle Loop)' : ''} — click a route leg to insert or Save Line`;
      }
    }
  }

  function refreshPreview(): void {
    const s = session;
    if (!s) return;
    invalidateHoverCache();
    s.candidateStations = collectCandidateStations(s.mode);
    const prev = deps.getState().previewTransitLineRoute(s.mode, s.stops, s.loop);
    s.previewPath = prev.path;
    s.legPaths = prev.legPaths;
    s.failedLeg = prev.failedLeg;
    s.valid = prev.valid;
    s.reason = prev.reason;
    syncDom();
  }

  function open(opts?: { mode?: TransitMode; editLineId?: string | null }): void {
    const state = deps.getState();
    const editLine = opts?.editLineId
      ? state.transitLines.find((l) => l.id === opts.editLineId) ?? null
      : null;
    const mode: TransitMode = editLine?.mode ?? opts?.mode ?? 'metro';
    const def = suggestNameAndColor(mode);
    const stops: Coord[] = editLine
      ? [{ ...editLine.from }, ...(editLine.stops ?? []).map((st) => ({ ...st })), { ...editLine.to }]
      : [];
    session = {
      mode,
      editLineId: editLine?.id ?? null,
      name: editLine?.name ?? def.name,
      nameUserEdited: Boolean(editLine?.name),
      color: editLine ? transitLineColor(editLine) : def.color,
      stops,
      loop: Boolean(editLine?.loop),
      previewPath: [],
      legPaths: [],
      failedLeg: -1,
      valid: false,
      candidateStations: [],
      insertAt: null,
    };
    invalidateHoverCache();
    deps.onOpen?.();
    if (mode === 'metro') {
      deps.toggleUndergroundMode('underground');
    } else {
      if (deps.getViewLayer() === 'underground') deps.toggleUndergroundMode('surface');
      deps.getUx().setOverlays({ transit: true });
    }
    refreshPreview();
    deps.getHud().announce(
      editLine
        ? `Editing ${editLine.name ?? editLine.id} — click stations on the map to add or adjust stops.`
        : `Line Builder (${mode.toUpperCase()}) — click stations on the map in order.`,
      true
    );
  }

  function close(): void {
    if (!session) return;
    session = null;
    invalidateHoverCache();
    syncDom();
  }

  function cancelInsertOrClose(): boolean {
    if (!session) return false;
    if (session.insertAt !== null) {
      session.insertAt = null;
      invalidateHoverCache();
      syncDom();
      deps.getHud().announce('Canceled stop insertion.');
      return true;
    }
    close();
    return true;
  }

  function getOverlayState(): LineBuilderOverlayState | null {
    const s = session;
    if (!s) return null;
    const hoverTile = deps.getHoverTile();
    const hoverStation = findStationNear(hoverTile, s.candidateStations);
    const hoverLegIdx =
      !hoverStation && hoverTile && s.stops.length >= 2
        ? findLegIndexNearTile(s.legPaths, hoverTile, 1.0)
        : -1;
    const state = deps.getState();
    const nextHoverKey = hoverStation
      ? `${state.renderDirtyVersion}|${s.mode}|${s.loop ? 1 : 0}|${s.insertAt ?? 'end'}|${hoverStation.x},${hoverStation.y}|${s.stops.map((st) => `${st.x},${st.y}`).join(';')}`
      : '';
    if (nextHoverKey !== hoverKey) {
      hoverKey = nextHoverKey;
      if (!hoverStation || s.stops.length === 0 || s.stops.some((st) => st.x === hoverStation.x && st.y === hoverStation.y)) {
        hoverPreviewPath = [];
      } else if (s.insertAt !== null) {
        const idx = Math.max(0, Math.min(s.stops.length, s.insertAt));
        const seg: Coord[] = [];
        if (idx > 0) seg.push(s.stops[idx - 1]);
        seg.push(hoverStation);
        if (idx < s.stops.length) seg.push(s.stops[idx]);
        else if (s.loop && s.stops.length >= 1) seg.push(s.stops[0]);
        hoverPreviewPath = seg.length >= 2 ? state.previewTransitLineRoute(s.mode, seg, false).path : [];
      } else if (!s.loop) {
        hoverPreviewPath = state.previewTransitLineRoute(s.mode, [s.stops[s.stops.length - 1], hoverStation], false).path;
      } else {
        hoverPreviewPath = [];
      }
    }
    return {
      mode: s.mode,
      color: s.color,
      stops: s.stops,
      loop: s.loop,
      previewPath: s.previewPath,
      legPaths: s.legPaths,
      failedLeg: s.failedLeg,
      hoverStation,
      candidateStations: s.candidateStations,
      hoverPreviewPath,
      insertAt: s.insertAt,
      hoverLegIndex: hoverLegIdx >= 0 ? hoverLegIdx : undefined,
    };
  }

  function handleMapClick(picked: Coord): boolean {
    const s = session;
    if (!s) return false;
    const hit = findStationNear(picked, s.candidateStations);
    const hud = deps.getHud();
    const sound = deps.getSound();
    if (!hit) {
      const legIdx = s.stops.length >= 2 ? findLegIndexNearTile(s.legPaths, picked, 1.0) : -1;
      if (legIdx >= 0) {
        const targetInsert = legIdx + 1;
        s.insertAt = s.insertAt === targetInsert ? null : targetInsert;
        invalidateHoverCache();
        syncDom();
        if (s.insertAt !== null) {
          const toStopNum = s.loop && legIdx === s.stops.length - 1 ? 1 : legIdx + 2;
          hud.announce(
            `Inserting stop between Stop ${legIdx + 1} and Stop ${toStopNum} — click a highlighted station (or press Esc to cancel).`,
            true
          );
        } else {
          hud.announce('Canceled stop insertion.', true);
        }
        sound.playClick();
        return true;
      }
      hud.announce(`Click a highlighted ${modeDisplayLabel(s.mode)} station to add it to ${s.name}.`, true);
      sound.playClick();
      return true;
    }
    const existingIdx = s.stops.findIndex((st) => st.x === hit.x && st.y === hit.y);
    if (s.insertAt !== null && existingIdx === -1) {
      const idx = Math.max(0, Math.min(s.stops.length, s.insertAt));
      s.stops.splice(idx, 0, { x: hit.x, y: hit.y });
      s.insertAt = null;
      refreshPreview();
      hud.announce(`Inserted stop at position ${idx + 1} in ${s.name}.`, true);
      sound.playPlace(1, lineSfxMat(s.mode));
      return true;
    }
    if (existingIdx === 0 && s.stops.length >= 3) {
      s.loop = !s.loop;
      s.insertAt = null;
      refreshPreview();
      hud.announce(s.loop ? `Closed ${s.name} into a 🔄 Circle Loop!` : `Switched ${s.name} to End-to-End.`, true);
      sound.playPlace(1, lineSfxMat(s.mode));
      return true;
    }
    if (existingIdx >= 0) {
      s.stops.splice(existingIdx, 1);
      if (s.stops.length < 3) s.loop = false;
      s.insertAt = null;
      refreshPreview();
      sound.playClick();
      return true;
    }
    s.stops.push({ x: hit.x, y: hit.y });
    refreshPreview();
    sound.playPlace(1, lineSfxMat(s.mode));
    return true;
  }

  function bindDomEvents(): void {
    document.getElementById('lb-mode-group')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.lb-mode-btn');
      const nextMode = (btn?.dataset.lbMode ?? btn?.dataset.lineMode) as TransitMode | undefined;
      if (!btn || !nextMode || !session || session.editLineId) return;
      session.mode = nextMode;
      session.stops = [];
      session.loop = false;
      session.insertAt = null;
      if (!session.nameUserEdited) {
        const def = suggestNameAndColor(nextMode);
        session.name = def.name;
        session.color = def.color;
      }
      if (nextMode === 'metro') deps.toggleUndergroundMode('underground');
      else {
        if (deps.getViewLayer() === 'underground') deps.toggleUndergroundMode('surface');
        deps.getUx().setOverlays({ transit: true });
      }
      refreshPreview();
      deps.getSound().playClick();
    });
    document.getElementById('lb-name-input')?.addEventListener('input', (e) => {
      if (!session) return;
      session.name = (e.target as HTMLInputElement).value;
      session.nameUserEdited = true;
    });
    document.getElementById('lb-color-swatches')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.lb-swatch');
      const col = btn?.dataset.lbColor;
      if (!col || !session) return;
      session.color = col;
      syncDom();
      deps.getSound().playClick();
    });
    document.getElementById('lb-loop-btn')?.addEventListener('click', () => {
      if (!session) return;
      session.loop = !session.loop;
      refreshPreview();
      deps.getSound().playClick();
    });
    document.getElementById('lb-undo-btn')?.addEventListener('click', () => {
      if (!session || session.stops.length === 0) return;
      session.stops.pop();
      session.insertAt = null;
      if (session.stops.length < 3) session.loop = false;
      refreshPreview();
      deps.getSound().playClick();
    });
    document.getElementById('lb-stops-list')?.addEventListener('click', (e) => {
      if (!session) return;
      const target = e.target as HTMLElement | null;
      const moveBtn = target?.closest<HTMLButtonElement>('.lb-chip-move');
      if (moveBtn && !moveBtn.disabled) {
        const [idxStr, dirStr] = (moveBtn.dataset.lbMove ?? '').split(':');
        const idx = Number(idxStr);
        const dir = Number(dirStr);
        const dest = idx + dir;
        if (
          Number.isFinite(idx) &&
          Number.isFinite(dir) &&
          (dir === -1 || dir === 1) &&
          idx >= 0 &&
          idx < session.stops.length &&
          dest >= 0 &&
          dest < session.stops.length
        ) {
          const tmp = session.stops[idx];
          session.stops[idx] = session.stops[dest];
          session.stops[dest] = tmp;
          session.insertAt = null;
          refreshPreview();
          deps.getSound().playClick();
        }
        return;
      }
      const insBtn = target?.closest<HTMLButtonElement>('.lb-insert-btn');
      if (insBtn) {
        const insIdx = Number(insBtn.dataset.lbInsert);
        if (Number.isFinite(insIdx) && insIdx >= 0 && insIdx <= session.stops.length) {
          session.insertAt = session.insertAt === insIdx ? null : insIdx;
          invalidateHoverCache();
          syncDom();
          if (session.insertAt !== null) {
            const toStopNum = session.loop && insIdx >= session.stops.length ? 1 : insIdx + 1;
            deps.getHud().announce(
              `Inserting stop between Stop ${Math.max(1, insIdx)} and Stop ${toStopNum} — click a highlighted station (or press Esc to cancel).`,
              true
            );
          } else {
            deps.getHud().announce('Canceled stop insertion.', true);
          }
          deps.getSound().playClick();
        }
        return;
      }
      const btn = target?.closest<HTMLButtonElement>('.lb-chip-rm');
      if (!btn) return;
      const idx = Number(btn.dataset.lbRm);
      if (Number.isFinite(idx) && idx >= 0 && idx < session.stops.length) {
        session.stops.splice(idx, 1);
        session.insertAt = null;
        if (session.stops.length < 3) session.loop = false;
        refreshPreview();
        deps.getSound().playClick();
      }
    });
    document.getElementById('lb-save-btn')?.addEventListener('click', () => {
      const s = session;
      if (!s || !s.valid || s.stops.length < 2) return;
      const state = deps.getState();
      const hud = deps.getHud();
      const from = s.stops[0];
      const to = s.stops[s.stops.length - 1];
      const midStops = s.stops.slice(1, -1);
      if (s.editLineId) {
        state.updateTransitLine(s.editLineId, {
          name: s.name.trim() || undefined,
          color: s.color,
          from,
          to,
          stops: midStops,
          loop: s.loop,
        });
        hud.announce(`Updated ${s.name} (${s.stops.length} stops${s.loop ? ', Circle Loop' : ''}).`, true);
      } else {
        state.createTransitLine({
          civId: state.chosenCivId,
          mode: s.mode,
          from,
          to,
          stops: midStops,
          loop: s.loop,
          name: s.name.trim() || undefined,
          color: s.color,
        });
        hud.announce(`Created ${s.name} (${s.stops.length} stops${s.loop ? ', Circle Loop' : ''})!`, true);
      }
      deps.markUnsaved();
      deps.getSound().playPlace(1, lineSfxMat(s.mode));
      close();
      hud.updateMetrics(state, true);
      deps.refreshInspector();
    });
    document.getElementById('lb-cancel-btn')?.addEventListener('click', () => {
      close();
      deps.getSound().playClick();
    });
  }

  return {
    getSession: () => session,
    isActive: () => session !== null,
    open,
    close,
    cancelInsertOrClose,
    refreshPreview,
    syncDom,
    getOverlayState,
    handleMapClick,
    bindDomEvents,
  };
}
