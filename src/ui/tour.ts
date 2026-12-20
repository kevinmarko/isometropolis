/**
 * Guided tour of the showcase city (ux-tooling). Pure logic + data; the DOM card lives in uxTooling.ts and the
 * camera flights in main.ts. Shown once (localStorage flag), skippable at any step, replayable from the HUD.
 *
 * Tune: edit TOUR_STEPS (focus is tile coords + zoom; `rot` is an absolute camera heading 0..3; `dayTime` is a
 * visual-only preview; `overlays` temporarily force 3D data overlays; `anchor` is a CSS selector the callout points at).
 */
import type { DataOverlayFlags } from '../render3d/overlays3d.ts';

export const TOUR_SEEN_KEY = 'isometropolis_tour_seen_v1';

export interface TourStep {
  id: string;
  title: string;
  body: string;
  focus: { x: number; y: number; zoom: number };
  rot?: number;
  dayTime?: number | null;
  overlays?: Partial<DataOverlayFlags>;
  anchor?: string;
}

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'welcome',
    title: 'Welcome to Isometropolis',
    body: 'This is the showcase bay city. Drag to pan, scroll to zoom, Q and E to turn the view. This quick tour takes under a minute; skip it any time.',
    focus: { x: 128, y: 124, zoom: 0.62 },
    rot: 0,
  },
  {
    id: 'downtown',
    title: 'Click a building',
    body: 'Select the Inspect tool and click any building to see its details, with a 3D outline on the lot.',
    focus: { x: 120, y: 120, zoom: 1.4 },
    rot: 0,
    anchor: '#tool-palette, .tool-palette, [data-tool="inspect"]',
  },
  {
    id: 'life',
    title: 'The city is alive',
    body: 'Cars, buses and pedestrians go about their day. Click one to ride along with it; press Esc, or Follow in the View menu, to let go.',
    focus: { x: 116, y: 126, zoom: 1.3 },
    rot: 0,
    anchor: '#btn-follow-cam',
  },
  {
    id: 'rotate',
    title: 'Turn the city',
    body: 'Rotate in smooth 90 degree steps with Q and E, or the compass buttons, to look behind the towers.',
    focus: { x: 132, y: 120, zoom: 1.15 },
    rot: 1,
    anchor: '#btn-rot-right',
  },
  {
    id: 'time',
    title: 'Time of day',
    body: 'In the View menu, drag the time slider to move the sun, and pick a day speed. Night brings lit windows and traffic trails.',
    focus: { x: 116, y: 124, zoom: 1.4 },
    rot: 0,
    dayTime: 0.78,
    anchor: '#ux-time-slider',
  },
  {
    id: 'overlays',
    title: 'World overlays',
    body: 'Pick a layer from the Layers tab (Traffic, Land Val, Services and more) to read the city at a glance. Traffic paints the roads green, amber or red right in the 3D view.',
    focus: { x: 122, y: 122, zoom: 1.0 },
    rot: 0,
    dayTime: null,
    overlays: { traffic: true },
    anchor: '#overlay-toolbar',
  },
  {
    id: 'finish',
    title: 'Your turn',
    body: 'That is the tour. Build roads and zones from the tool palette, watch the numbers up top, and replay this tour from the Layers tab.',
    focus: { x: 124, y: 122, zoom: 0.9 },
    rot: 0,
    dayTime: null,
  },
];

/** What Escape does while the tour may be open: a live follow is released first (as the "life" step promises), else the tour skips. */
export function tourEscapeAction(tourActive: boolean, following: boolean): 'release-follow' | 'skip-tour' | 'none' {
  if (!tourActive) return 'none';
  return following ? 'release-follow' : 'skip-tour';
}

/** The tour's day-time preview pin for a step (null = unpinned). The slider handler clears the pin when the user drags. */
export function tourDayOverrideFor(step: TourStep | null): number | null {
  return step?.dayTime ?? null;
}

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function hasSeenTour(storage: StorageLike | null = defaultStorage()): boolean {
  try {
    return storage?.getItem(TOUR_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTourSeen(storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(TOUR_SEEN_KEY, '1');
  } catch {
    // storage unavailable: the tour simply may show again next time
  }
}

export interface TourCallbacks {
  onStep(step: TourStep, index: number, total: number): void;
  onEnd(completed: boolean): void;
}

export class TourController {
  public index = -1;
  constructor(
    private readonly cb: TourCallbacks,
    private readonly steps: readonly TourStep[] = TOUR_STEPS,
    private readonly storage: StorageLike | null = defaultStorage()
  ) {}

  public get active(): boolean {
    return this.index >= 0;
  }

  public get total(): number {
    return this.steps.length;
  }

  public start(): void {
    this.index = 0;
    this.cb.onStep(this.steps[0], 0, this.steps.length);
  }

  public next(): void {
    if (!this.active) return;
    if (this.index >= this.steps.length - 1) {
      this.end(true);
      return;
    }
    this.index++;
    this.cb.onStep(this.steps[this.index], this.index, this.steps.length);
  }

  public back(): void {
    if (!this.active || this.index === 0) return;
    this.index--;
    this.cb.onStep(this.steps[this.index], this.index, this.steps.length);
  }

  public skip(): void {
    if (this.active) this.end(false);
  }

  private end(completed: boolean): void {
    this.index = -1;
    markTourSeen(this.storage); // skipping counts as seen: never nag twice
    this.cb.onEnd(completed);
  }
}
