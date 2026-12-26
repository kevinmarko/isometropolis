/**
 * Lazy wrapper for `src/ui/sculptMode.ts` so the Year 0 Pre-Game Sculpt studio stays out of the initial entry chunk
 * until the player enters Sculpt Mode.
 */
import type { MapSeedConfig } from '../sim/seedCodes.ts';
import type { Coord } from '../types.ts';
import type {
  SculptBrushDef,
  SculptBrushResult,
  SculptModeController,
  SculptModeControllerDeps,
} from '../ui/sculptMode.ts';

export interface LazySculptMode {
  isActive(): boolean;
  isStrokeDragging(): boolean;
  getSavedInfiniteMana(): boolean;
  getBrushDef(): SculptBrushDef;
  getBrushSize(): number;
  getFootprint(center: Coord, brushSize?: number): Coord[];
  setSeedConfig(config: MapSeedConfig | null): void;
  enter(opts?: { seedConfig?: MapSeedConfig }): Promise<{ active: boolean; shareCode: string }>;
  exit(opts?: { startYear1?: boolean; silent?: boolean }): { active: boolean; simSpeed: 0 | 1 | 2 | 4 };
  forceAbortForWorldSwap(): void;
  beginStroke(coord: Coord): SculptBrushResult | null;
  continueStroke(coord: Coord): SculptBrushResult | null;
  endStroke(): void;
}

export function createLazySculptMode(deps: SculptModeControllerDeps): LazySculptMode {
  let inst: SculptModeController | null = null;
  let footprintFn: ((center: Coord, brushSize?: number) => Coord[]) | null = null;
  let loading: Promise<SculptModeController> | null = null;
  let pendingSeedConfig: MapSeedConfig | null = null;

  const ensureLoaded = (): Promise<SculptModeController> => {
    if (inst) return Promise.resolve(inst);
    if (!loading) {
      loading = import('../ui/sculptMode.ts')
        .then((mod) => {
          footprintFn = mod.getSculptFootprint;
          inst = new mod.SculptModeController(deps);
          if (pendingSeedConfig !== null) {
            inst.setSeedConfig(pendingSeedConfig);
          }
          return inst;
        })
        .catch((err) => {
          loading = null;
          console.error('[sculptMode] failed to load', err);
          deps.onAnnounce?.('Pre-Game Sculpt failed to load. Please retry.', true);
          throw err;
        });
    }
    return loading;
  };

  return {
    isActive: () => inst?.isActive() ?? false,
    isStrokeDragging: () => inst?.isStrokeDragging() ?? false,
    getSavedInfiniteMana: () => inst?.getSavedInfiniteMana() ?? false,
    getBrushDef: () => inst!.getBrushDef(),
    getBrushSize: () => inst?.getBrushSize() ?? 1,
    getFootprint: (center, brushSize = 1) => (footprintFn ? footprintFn(center, brushSize) : []),
    setSeedConfig: (config) => {
      pendingSeedConfig = config;
      inst?.setSeedConfig(config);
    },
    enter: async (opts) => {
      if (opts?.seedConfig !== undefined) pendingSeedConfig = opts.seedConfig;
      const ctrl = await ensureLoaded();
      return ctrl.enter(opts);
    },
    exit: (opts) => inst?.exit(opts) ?? { active: false, simSpeed: deps.getSimSpeed() },
    forceAbortForWorldSwap: () => {
      inst?.forceAbortForWorldSwap();
    },
    beginStroke: (coord) => inst?.beginStroke(coord) ?? null,
    continueStroke: (coord) => inst?.continueStroke(coord) ?? null,
    endStroke: () => {
      inst?.endStroke();
    },
  };
}
