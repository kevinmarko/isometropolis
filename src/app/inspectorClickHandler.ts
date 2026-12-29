/**
 * Extracted #tile-inspector delegated click handler from main.ts.
 */
import type { WorldState } from '../sim/engine.ts';
import type { OverlayMode, RoadModifierKind, ToolId, Coord, TransitMode } from '../types.ts';
import type { HudView } from '../ui/hud.ts';
import type { ModalsController } from '../ui/modals.ts';
import type { SoundEngine } from '../audio.ts';
import type { WatchCardsHud } from '../ui/watchCardsHud.ts';
import { MUSTER_ROLE_DEFS } from '../sim/constants.ts';
import { ROAD_MODIFIER_DEFS, toggleRoadModifier } from '../sim/roadModifiers.ts';

export interface InspectorClickDeps {
  getState: () => WorldState;
  getSelectedTile: () => Coord | null;
  getOverlay: () => OverlayMode;
  getRouteQueryActive: () => boolean;
  hud: HudView;
  modals: ModalsController;
  sound: SoundEngine;
  getWatchCardsHud: () => WatchCardsHud;
  coasterDesigner: { open: (coord: Coord | null) => void };
  themeParkStudio: { open: () => void };
  markUnsaved: () => void;
  openLineBuilder: (opts?: { mode?: TransitMode; editLineId?: string | null }) => void;
  refreshInspector: () => void;
  rideCoaster: (x: number, y: number) => void;
  selectTool: (tool: ToolId) => void;
  setRouteQuery: (on: boolean) => void;
  syncBuildingInspectCard: () => void;
  toggleFollowCam: (nearCoord?: Coord) => void;
}

export function installInspectorClickHandler(deps: InspectorClickDeps): void {
  document.getElementById('tile-inspector')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-inspector-action]');
  if (!btn) return;
  const action = btn.dataset.inspectorAction;
  if (action === 'district-manage') {
    const did = Number(btn.dataset.districtId);
    if (Number.isFinite(did) && did > 0) {
      deps.getState().selectActiveDistrict(did);
      deps.selectTool('paint_district');
      deps.hud.syncDistrictBrush(deps.getState());
      deps.hud.announce('District brush ready: paint to extend it, or edit its settings.');
      deps.sound.playClick();
    }
    return;
  }
  if (action === 'ride-coaster') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    if (tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty)) {
      deps.rideCoaster(tx, ty);
    }
    return;
  }
  if (action === 'watch-pin') {
    const wx = Number(btn.dataset.watchX ?? deps.getSelectedTile()?.x);
    const wy = Number(btn.dataset.watchY ?? deps.getSelectedTile()?.y);
    if (Number.isFinite(wx) && Number.isFinite(wy)) {
      deps.getWatchCardsHud().togglePin(wx, wy);
      deps.syncBuildingInspectCard();
      deps.sound.playClick();
    }
    return;
  }
  if (action === 'open-coaster-designer') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    deps.coasterDesigner.open(
      tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty) ? { x: tx, y: ty } : null
    );
    deps.sound.playClick();
    return;
  }
  if (action === 'open-theme-park-minigame') {
    deps.themeParkStudio.open();
    deps.sound.playClick();
    return;
  }
  if (action === 'new-tour-bus-line') {
    deps.openLineBuilder({ mode: 'tour_bus', editLineId: null });
    deps.sound.playClick();
    return;
  }
  if (action === 'open-deposits-ledger') {
    deps.modals.openCityHall();
    deps.modals.selectCityHallTab('economy', 'city-resources-ledger-section');
    deps.sound.playClick();
    return;
  }
  if (action === 'manage-aerial-line') {
    if (btn.dataset.lineId) deps.modals.openAerialLine(btn.dataset.lineId);
    deps.sound.playClick();
    return;
  }
  if (action === 'route-query') {
    deps.setRouteQuery(!deps.getRouteQueryActive());
    deps.hud.announce(deps.getRouteQueryActive() ? 'Route Query deps.getOverlay() enabled' : 'Route Query deps.getOverlay() hidden');
    deps.sound.playClick();
    return;
  }
  if (action === 'curate-here') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    if (tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty)) {
      const chosen = deps.getState().getChosenCiv();
      const arch = chosen.archaeology;
      const anchor = deps.getState().tiles[ty]?.[tx];
      const ax = anchor?.multiTileOrigin?.x ?? tx;
      const ay = anchor?.multiTileOrigin?.y ?? ty;
      const unslotted = (arch?.artifacts ?? []).filter((a) => !a.slottedAt);
      const slottedHere = (arch?.artifacts ?? []).filter(
        (a) => a.slottedAt && a.slottedAt.x === ax && a.slottedAt.y === ay
      );
      const preferredTheme = slottedHere[0]?.theme;
      const pick =
        (preferredTheme ? unslotted.find((a) => a.theme === preferredTheme) : undefined) ??
        unslotted[0];
      if (pick && deps.getState().slotArtifact(chosen.id, pick.id, ax, ay)) {
        deps.markUnsaved();
        deps.hud.updateMetrics(deps.getState(), true);
        deps.refreshInspector();
        deps.hud.announce(`Exhibited ${pick.name} at (${ax}, ${ay})`);
        deps.sound.playBlessing();
      }
    }
    return;
  }
  if (action === 'quick-muster') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    if (tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty)) {
      const res = deps.getState().applyToolToTiles('civ_muster', [{ x: tx, y: ty }]);
      if (res.appliedCount > 0) deps.markUnsaved();
      deps.hud.updateMetrics(deps.getState(), true);
      deps.refreshInspector();
      if (res.appliedCount > 0) {
        deps.hud.announce(`Mustered ${MUSTER_ROLE_DEFS[deps.getState().activeMusterRole].label} at (${tx}, ${ty})`);
        deps.sound.playBlessing();
      } else if (res.reason) {
        deps.getState().addChronicle(res.reason, 'warn');
        deps.hud.updateMetrics(deps.getState(), true);
        deps.hud.announceFailure(res.reason);
        deps.sound.playAlert();
      }
    }
    return;
  }
  if (action === 'reverse-oneway') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    if (tx !== undefined && ty !== undefined && deps.getState().reverseOneWayAt(tx, ty)) {
      deps.markUnsaved();
      deps.hud.updateMetrics(deps.getState(), true);
      deps.refreshInspector();
      deps.hud.announce(`Reversed lane direction at (${tx}, ${ty})`);
      deps.sound.playClick();
    }
    return;
  }
  if (action === 'upgrade-service') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    if (tx === undefined || ty === undefined) return;
    const res = deps.getState().upgradeServiceBuilding(tx, ty);
    if (res.ok) {
      deps.markUnsaved();
      deps.hud.updateMetrics(deps.getState(), true);
      deps.refreshInspector();
      deps.hud.announce(`Upgraded to level ${res.level} for ${res.cost} gold`);
      deps.sound.playClick();
    } else {
      deps.hud.announce(res.reason);
    }
    return;
  }
  if (action === 'upgrade-transit-station') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    if (tx === undefined || ty === undefined) return;
    const res = deps.getState().upgradeTransitBuilding(tx, ty);
    if (res.ok) {
      deps.markUnsaved();
      deps.hud.updateMetrics(deps.getState(), true);
      deps.refreshInspector();
      deps.hud.announce(`Upgraded transit hub to Level ${res.level} for ${res.cost} gold`);
      deps.sound.playBlessing();
    } else {
      deps.hud.announce(res.reason);
      deps.sound.playAlert();
    }
    return;
  }
  if (action === 'upgrade-corridor') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    if (tx === undefined || ty === undefined) return;
    const kindAttr = btn.dataset.corridorKind;
    const preferredKind =
      kindAttr === 'road' || kindAttr === 'rail_track' || kindAttr === 'el_rail' || kindAttr === 'subway'
        ? kindAttr
        : undefined;
    const res = deps.getState().upgradeCorridorCapacity(tx, ty, preferredKind);
    if (res.ok) {
      deps.markUnsaved();
      deps.hud.updateMetrics(deps.getState(), true);
      deps.refreshInspector();
      deps.hud.announce(`Upgraded corridor to Level ${res.level} for ${res.cost} gold`);
      deps.sound.playClick();
    } else {
      deps.hud.announce(res.reason);
      deps.sound.playAlert();
    }
    return;
  }
  if (action === 'upgrade-corridor-segment') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    const kindAttr = btn.dataset.corridorKind;
    if (
      tx === undefined ||
      ty === undefined ||
      (kindAttr !== 'rail_track' && kindAttr !== 'el_rail' && kindAttr !== 'subway')
    ) {
      return;
    }
    const res = deps.getState().upgradeCorridorSegment(tx, ty, kindAttr);
    if (res.ok) {
      deps.markUnsaved();
      deps.hud.updateMetrics(deps.getState(), true);
      deps.refreshInspector();
      deps.hud.announce(`Upgraded ${res.tiles} corridor tiles for ${res.cost} gold`);
      deps.sound.playClick();
    } else {
      deps.hud.announce(res.reason);
      deps.sound.playAlert();
    }
    return;
  }
  if (action === 'toggle-bus-lane' || action === 'toggle-bus-lane-block') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    if (tx !== undefined && ty !== undefined) {
      const state = deps.getState();
      const changed = state.toggleDedicatedBusLane(tx, ty, action === 'toggle-bus-lane-block');
      if (changed > 0) {
        deps.markUnsaved();
        deps.hud.updateMetrics(state, true);
        deps.refreshInspector();
        const nowOn = Boolean(state.tiles[ty]?.[tx]?.hasBusLane);
        deps.hud.announce(`${nowOn ? 'Dedicated bus lane enabled' : 'Dedicated bus lane removed'} on ${changed} tile${changed === 1 ? '' : 's'}.`);
        deps.sound.playClick();
      }
    }
    return;
  }
  if (action === 'toggle-road-mod') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    const mod = btn.dataset.roadMod as RoadModifierKind | undefined;
    if (
      tx !== undefined &&
      ty !== undefined &&
      (mod === 'trees' ||
        mod === 'wide_sidewalks' ||
        mod === 'sound_barriers' ||
        mod === 'bike_lane' ||
        mod === 'bus_lane' ||
        mod === 'truck_ban')
    ) {
      const state = deps.getState();
      const res = toggleRoadModifier(state, [{ x: tx, y: ty }], mod) as
        | number
        | { appliedCount?: number; changed?: number; reason?: string; message?: string };
      const changed = typeof res === 'number' ? res : (res.appliedCount ?? res.changed ?? 0);
      if (changed > 0) {
        deps.markUnsaved();
        deps.hud.updateMetrics(state, true);
        deps.refreshInspector();
        const label = ROAD_MODIFIER_DEFS[mod]?.label ?? mod.replace(/_/g, ' ');
        const msg =
          typeof res === 'object' && (res.message || res.reason)
            ? (res.message ?? res.reason!)
            : `Updated ${label} on ${changed} tile${changed === 1 ? '' : 's'}.`;
        deps.hud.announce(msg);
        deps.sound.playClick();
      } else {
        const failMsg =
          typeof res === 'object' && (res.reason || res.message)
            ? (res.reason ?? res.message!)
            : 'This road cannot take that upgrade.';
        deps.hud.announceFailure(failMsg);
        deps.sound.playAlert();
      }
    }
    return;
  }
  if (action === 'toggle-no-parking' || action === 'toggle-no-parking-block') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    if (tx !== undefined && ty !== undefined) {
      const state = deps.getState();
      const changed = state.toggleNoStreetParking(tx, ty, action === 'toggle-no-parking-block');
      if (changed > 0) {
        deps.markUnsaved();
        deps.hud.updateMetrics(state, true);
        deps.refreshInspector();
        const nowOn = Boolean(state.tiles[ty]?.[tx]?.noStreetParking);
        deps.hud.announce(`${nowOn ? 'No-street-parking rule enabled (+18% capacity)' : 'Street parking allowed'} on ${changed} tile${changed === 1 ? '' : 's'}.`);
        deps.sound.playClick();
      }
    }
    return;
  }
  if (action === 'set-parking-fee') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    const raw = btn.dataset.parkingFee ?? 'auto';
    const fee: 0 | 1 | 2 | 4 | undefined =
      raw === '0' ? 0 : raw === '1' ? 1 : raw === '2' ? 2 : raw === '4' ? 4 : undefined;
    if (tx !== undefined && ty !== undefined && deps.getState().setGarageParkingFee(tx, ty, fee)) {
      deps.markUnsaved();
      deps.hud.updateMetrics(deps.getState(), true);
      deps.refreshInspector();
      deps.hud.announce(fee === undefined ? 'Parking garage fee reset to district default.' : `Parking garage fee set to ${fee}🪙.`);
      deps.sound.playClick();
    }
    return;
  }
  if (action === 'set-intersection-control') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    const mode = (btn.dataset.signalMode ?? 'auto') as import('../types.ts').IntersectionControlMode;
    if (tx !== undefined && ty !== undefined && deps.getState().setIntersectionControl(tx, ty, mode)) {
      deps.markUnsaved();
      deps.hud.updateMetrics(deps.getState(), true);
      deps.refreshInspector();
      deps.hud.announce(`Intersection timing set to ${mode.replace('_', ' ')}.`);
      deps.sound.playClick();
    }
    return;
  }
  if (action === 'set-toll') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    const fee = Number(btn.dataset.tollFee) as 1 | 2 | 4;
    if (tx !== undefined && ty !== undefined && (fee === 1 || fee === 2 || fee === 4) && deps.getState().setTollFee(tx, ty, fee)) {
      deps.markUnsaved();
      deps.hud.updateMetrics(deps.getState(), true);
      deps.refreshInspector();
      deps.hud.announce(`Toll fee set to ${fee} gold`);
      deps.sound.playClick();
    }
    return;
  }
  if (action === 'follow-unit') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    if (tx !== undefined && ty !== undefined) {
      deps.toggleFollowCam({ x: tx, y: ty });
    }
    return;
  }
  if (action === 'cemetery-transfer') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    if (tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty)) {
      const res = deps.getState().toggleCemeteryTransfer(tx, ty);
      if (res.ok) deps.markUnsaved();
      deps.hud.updateMetrics(deps.getState(), true);
      deps.refreshInspector();
      if (res.ok) {
        deps.hud.announce(res.message);
        deps.sound.playClick();
      } else {
        deps.hud.announceFailure(res.message);
      }
    }
    return;
  }
  if (action === 'cemetery-consecrate') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    if (tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty)) {
      const res = deps.getState().consecrateCemeteryMemorial(tx, ty);
      if (res.ok) {
        deps.markUnsaved();
        deps.hud.syncHistoryButtons(deps.getState());
        deps.sound.playBlessing();
        deps.hud.announce(res.message);
      } else {
        deps.hud.announceFailure(res.message);
      }
      deps.hud.updateMetrics(deps.getState(), true);
      deps.refreshInspector();
    }
    return;
  }
  if (action === 'ruins-dig') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    if (tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty)) {
      const res = deps.getState().fundRuinsDig(tx, ty);
      if (res.ok) {
        deps.markUnsaved();
        deps.hud.syncHistoryButtons(deps.getState());
        deps.sound.playBlessing();
      }
      deps.hud.updateMetrics(deps.getState(), true);
      deps.refreshInspector();
      deps.hud.announce(res.message);
    }
    return;
  }
  if (action === 'ruins-preserve') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    if (tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty)) {
      const res = deps.getState().preserveArchaeologicalPark(tx, ty);
      if (res.ok) {
        deps.markUnsaved();
        deps.hud.syncHistoryButtons(deps.getState());
        deps.sound.playBlessing();
      }
      deps.hud.updateMetrics(deps.getState(), true);
      deps.refreshInspector();
      deps.hud.announce(res.message);
    }
    return;
  }
  if (action === 'toggle-historic') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : deps.getSelectedTile()?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : deps.getSelectedTile()?.y;
    if (tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty)) {
      const nextVal = deps.getState().toggleTileHistoric(tx, ty);
      if (nextVal !== null) {
        deps.markUnsaved();
        deps.hud.syncHistoryButtons(deps.getState());
        deps.hud.updateMetrics(deps.getState(), true);
        deps.refreshInspector();
        deps.hud.announce(
          nextVal
            ? 'Designated Historic Landmark (+6 Land Value, protected from redevelopment)'
            : 'Removed Historic Landmark lock'
        );
        deps.sound.playBlessing();
      }
    }
  }
});
}
