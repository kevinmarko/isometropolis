import type { WorldState } from '../sim/engine.ts';
import type { ToolId } from '../types.ts';
import type { HistoryChartsDialog } from '../ui/historyCharts.ts';
import type { HudView } from '../ui/hud.ts';
import type { SoundEngine } from '../audio.ts';

export interface DialogsControllerDeps {
  getState: () => WorldState;
  hud: HudView;
  sound: SoundEngine;
  markUnsaved: () => void;
  refreshCityHallIfOpen: () => void;
  selectTool: (tool: ToolId) => void;
  activateSmartToolChoice: (tool: ToolId) => boolean;
  focusLot: (x: number, y: number, jump: boolean) => void;
}

export interface DialogsController {
  openHistoryCharts: () => void;
  openTreasurySinks: () => void;
  openCityArcs: () => void;
  openJointProjects: () => void;
  openArchitectureCatalog: (jump: boolean) => void;
  openLotDesignPicker: (x: number, y: number, onRefresh: () => void) => void;
  closeLotDesignPicker: (restore?: boolean) => void;
}

/**
 * Lazy-loads secondary dialogs and studios on first open so they stay out of the initial entry bundle.
 */
export function createDialogsController(deps: DialogsControllerDeps): DialogsController {
  const { getState, hud, sound, markUnsaved, refreshCityHallIfOpen, selectTool, activateSmartToolChoice, focusLot } = deps;

  let historyChartsDialog: HistoryChartsDialog | null = null;
  let historyChartsPromise: Promise<HistoryChartsDialog> | null = null;
  let treasuryMod: typeof import('../ui/treasurySinksPanel.ts') | null = null;
  let arcsMod: typeof import('../ui/arcsPanel.ts') | null = null;
  let jointMod: typeof import('../ui/jointProjectsPanel.ts') | null = null;
  let archMod: typeof import('../ui/architectureCatalog.ts') | null = null;
  let lotPickerMod: typeof import('../ui/lotDesignPicker.ts') | null = null;

  const ensureHistoryCharts = (): Promise<HistoryChartsDialog> => {
    if (historyChartsDialog) return Promise.resolve(historyChartsDialog);
    historyChartsPromise ??= import('../ui/historyCharts.ts')
      .then((m) => {
        historyChartsDialog = new m.HistoryChartsDialog();
        return historyChartsDialog;
      })
      .catch((err) => {
        historyChartsPromise = null;
        throw err;
      });
    return historyChartsPromise;
  };

  const openTreasuryWith = (m: typeof import('../ui/treasurySinksPanel.ts')): void => {
    const state = getState();
    m.openTreasurySinksDialog(state, {
      onSelectMonumentTool: () => selectTool('civ_sovereign_monument'),
      onSendForeignAid: (targetCivId, tier) => {
        const res = getState().sendForeignAid(targetCivId, tier);
        if (res.ok) {
          markUnsaved();
          hud.updateMetrics(getState(), true);
          refreshCityHallIfOpen();
          hud.announce(`Foreign aid (${tier}) dispatched!`, true);
          sound.playBlessing();
        } else {
          hud.announceFailure(res.reason ?? 'Foreign aid unavailable');
          sound.playAlert();
        }
        return res;
      },
      onCommissionDistrict: (districtId, commissionId) => {
        const res = getState().commissionDistrictUpgrade(districtId, commissionId);
        if (res.ok) {
          markUnsaved();
          hud.updateMetrics(getState(), true);
          refreshCityHallIfOpen();
          hud.announce(`District commission funded (${res.affectedTiles ?? 0} tiles)!`, true);
          sound.playBlessing();
        } else {
          hud.announceFailure(res.reason ?? 'Commission unavailable');
          sound.playAlert();
        }
        return res;
      },
    });
  };

  const openArcsWith = (m: typeof import('../ui/arcsPanel.ts')): void => {
    const state = getState();
    m.openCityArcsDialog(state, state.cityArcs, {
      onStartArc: (arcId) => {
        const res = getState().startCityArc(arcId);
        if (res.ok) {
          markUnsaved();
          hud.updateMetrics(getState(), true);
          refreshCityHallIfOpen();
          hud.announce(res.message, true);
          sound.playBlessing();
        } else {
          hud.announceFailure(res.message || 'Cannot start City Arc');
          sound.playAlert();
        }
        return res;
      },
      onAbandonArc: () => {
        const res = getState().abandonCityArc();
        if (res.ok) {
          markUnsaved();
          hud.updateMetrics(getState(), true);
          refreshCityHallIfOpen();
          hud.announce(res.message, true);
          sound.playClick();
        } else {
          hud.announceFailure(res.message || 'No active City Arc');
          sound.playAlert();
        }
        return res;
      },
    });
  };

  const openJointWith = (m: typeof import('../ui/jointProjectsPanel.ts')): void => {
    const state = getState();
    m.openJointProjectsDialog(state, {
      onPropose: (partnerCivId, type) => {
        const res = getState().proposeJointProject(partnerCivId, type);
        if (res.ok) {
          markUnsaved();
          hud.updateMetrics(getState(), true);
          refreshCityHallIfOpen();
          hud.announce('Joint international project proposed!', true);
          sound.playBlessing();
        } else {
          hud.announceFailure(res.reason ?? 'Cannot propose joint project');
          sound.playAlert();
        }
        return res;
      },
      onContribute: (projectId, goldAmount) => {
        const res = getState().contributeJointProject(projectId, goldAmount);
        if (res.ok) {
          markUnsaved();
          hud.updateMetrics(getState(), true);
          refreshCityHallIfOpen();
          hud.announce('Joint project funded!', true);
          sound.playBlessing();
        } else {
          hud.announceFailure(res.reason ?? 'Contribution failed');
          sound.playAlert();
        }
        return res;
      },
      onSabotage: (projectId) => {
        const res = getState().sabotageJointProject(projectId);
        if (res.ok) {
          markUnsaved();
          hud.updateMetrics(getState(), true);
          refreshCityHallIfOpen();
          hud.announce(`Joint infrastructure sabotaged (Integrity ${res.integrityAfter ?? 0}%)!`, true);
          sound.playAlert();
        } else {
          hud.announceFailure(res.reason ?? 'Sabotage unavailable');
          sound.playAlert();
        }
        return res;
      },
      onRepair: (projectId) => {
        const res = getState().repairJointProject(projectId);
        if (res.ok) {
          markUnsaved();
          hud.updateMetrics(getState(), true);
          refreshCityHallIfOpen();
          hud.announce('Joint infrastructure repaired!', true);
          sound.playBlessing();
        } else {
          hud.announceFailure(res.reason ?? 'Repair unavailable');
          sound.playAlert();
        }
        return res;
      },
    });
  };

  return {
    openHistoryCharts: () => {
      void ensureHistoryCharts()
        .then((dlg) => dlg.open(getState().cityHistory))
        .catch((err) => {
          console.error('[historyCharts] failed to load', err);
          hud.announceFailure('History charts failed to load.');
        });
    },
    openTreasurySinks: () => {
      if (treasuryMod) {
        openTreasuryWith(treasuryMod);
        return;
      }
      void import('../ui/treasurySinksPanel.ts')
        .then((m) => {
          treasuryMod = m;
          openTreasuryWith(m);
        })
        .catch((err) => {
          console.error('[treasurySinksPanel] failed to load', err);
          hud.announceFailure('Treasury Sinks panel failed to load.');
        });
    },
    openCityArcs: () => {
      if (arcsMod) {
        openArcsWith(arcsMod);
        return;
      }
      void import('../ui/arcsPanel.ts')
        .then((m) => {
          arcsMod = m;
          openArcsWith(m);
        })
        .catch((err) => {
          console.error('[arcsPanel] failed to load', err);
          hud.announceFailure('City Arcs panel failed to load.');
        });
    },
    openJointProjects: () => {
      if (jointMod) {
        openJointWith(jointMod);
        return;
      }
      void import('../ui/jointProjectsPanel.ts')
        .then((m) => {
          jointMod = m;
          openJointWith(m);
        })
        .catch((err) => {
          console.error('[jointProjectsPanel] failed to load', err);
          hud.announceFailure('Joint Projects panel failed to load.');
        });
    },
    openArchitectureCatalog: (jump: boolean) => {
      const openWith = (m: typeof import('../ui/architectureCatalog.ts')): void => {
        m.openArchitectureCatalog(
          getState(),
          (x, y) => focusLot(x, y, jump),
          (tool) => {
            if (!activateSmartToolChoice(tool)) selectTool(tool);
          }
        );
      };
      if (archMod) {
        openWith(archMod);
        return;
      }
      void import('../ui/architectureCatalog.ts')
        .then((m) => {
          archMod = m;
          openWith(m);
        })
        .catch((err) => {
          console.error('[architectureCatalog] failed to load', err);
          hud.announceFailure('Architecture Catalog failed to load.');
        });
    },
    openLotDesignPicker: (x: number, y: number, onRefresh: () => void) => {
      if (lotPickerMod) {
        lotPickerMod.openLotDesignPicker(getState, x, y, onRefresh);
        return;
      }
      void import('../ui/lotDesignPicker.ts')
        .then((m) => {
          lotPickerMod = m;
          m.openLotDesignPicker(getState, x, y, onRefresh);
        })
        .catch((err) => {
          console.error('[lotDesignPicker] failed to load', err);
          hud.announceFailure('Lot design picker failed to load.');
        });
    },
    closeLotDesignPicker: (restore = false) => {
      lotPickerMod?.closeLotDesignPicker(restore);
    },
  };
}
