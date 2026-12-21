/**
 * Adaptive resolution on `high` (docs/superpowers/plans/2026-12-21-crisp-clean-graphics.md, WS1).
 *
 * Why: `high` used to compose at device pixel ratio 1 even on a Retina screen (dpr 2), so every rendered pixel was
 * stretched over 2x2 screen pixels: the biggest single cause of the soft picture. Rendering at the real dpr costs up to
 * 4x the pixels, so a frame-time governor picks the resolution: the screen's own (up to 2) while frames are calm, one
 * step lower at a time (2 / 1.75 / 1.5 / 1.25 / 1) when they are slow, and back up when they calm down again.
 *
 * What it measures: the interval between two rendered frames (renderer3d.ts render(), one sample per call). That
 * includes GPU time and the display's vsync wait, unlike the CPU-only `lastFrameMs`, so a GPU-bound frame shows up.
 * Because a 60 Hz display never delivers intervals under 16.7 ms, "calm" is judged against the display's own refresh
 * period (estimated from the shortest intervals seen, at most 16.7 ms) as well as the configured `upMs`: calm is
 * under max(13 ms, 1.12 x refresh), i.e. 13 ms at 120 Hz and 18.7 ms at 60 Hz.
 *
 * Robustness (the governor must not flap):
 * - Samples are judged in blocks of `blockFrames` (45). A block averaging over `downMs` (20 ms, below 50 fps) steps
 *   down one step; calm blocks adding up to `upHoldMs` (3 s of frames) step up one step. Anything in between holds.
 * - A sample over `spikeMs` (250 ms: hidden tab coming back, a long GC, a shader compile) is dropped; the rest are
 *   clamped to `clampMs` (40 ms), so one chunk-rebuild burst cannot carry a whole block.
 * - After every change (and after `reset`) the first `settleFrames` (20) samples are ignored: they pay for the
 *   reallocated targets.
 * - No-gain check: when the block after a step down is not at least `gainRatio` (8%) faster than the block that
 *   triggered it and is still slow, resolution was not the bottleneck (a CPU-bound city): the step is undone and no
 *   step down is taken for `noGainLockMs` (20 s of frames). The picture is not blurred for nothing.
 * - Bounce backoff: a step up that has to be taken back within `bounceMs` (5 s) makes the next step up to that level
 *   wait `bounceFactor` (3x) longer, up to `maxHoldMs` (90 s), so a borderline machine settles instead of cycling.
 *
 * Pure and deterministic: all time comes from the samples themselves, no clock, no DOM. Unit tested with synthetic
 * frame times (src/__tests__/adaptiveResolution.test.ts).
 */

/** Resolution steps on `high`, highest first. */
export const RESOLUTION_STEPS: readonly number[] = [2, 1.75, 1.5, 1.25, 1];

/**
 * Maximum scene render-target pixel count (width * height * res^2) for 4x MSAA half-float on `high`.
 * Allows full 2x Retina up to ~1728x1000 (e.g. 1440x900@2x = 5.18M) while capping 4K/5K screens so
 * 4x MSAA + depth + ping-pong targets cannot exhaust GPU VRAM and trigger context loss.
 */
export const MAX_COMPOSER_PIXELS = 6_000_000;

/**
 * Effective upper pixel-ratio cap for the composer on `high`, clamped by both `min(dpr, 2)` and
 * `MAX_COMPOSER_PIXELS` across the current CSS viewport.
 */
export function pixelBudgetCap(
  vw: number,
  vh: number,
  dpr: number,
  maxPixels = MAX_COMPOSER_PIXELS,
): number {
  const safeDpr = Number.isFinite(dpr) ? Math.max(1, Math.min(2, dpr)) : 1;
  const area = Math.max(1, (Number.isFinite(vw) ? vw : 1) * (Number.isFinite(vh) ? vh : 1));
  const budget = Math.sqrt(Math.max(1, maxPixels) / area);
  return Math.max(1, Math.min(safeDpr, budget));
}

export interface ResolutionGovernorOptions {
  /** Highest first; the last is the floor. */
  steps: readonly number[];
  /** Samples per decision block. */
  blockFrames: number;
  /** A block averaging above this (ms) steps down. */
  downMs: number;
  /** A block averaging at or below max(upMs, refresh * calmRefreshRatio) is calm. */
  upMs: number;
  /** Calm relative to the estimated display refresh period (60 Hz vsync never gets under 16.7 ms). */
  calmRefreshRatio: number;
  /** The refresh estimate used for calm is capped here (a 60 Hz period), so steady slow frames that never vary
   *  (no vsync quantisation) are not mistaken for a slow display. */
  maxRefreshMs: number;
  /** Calm frame time (ms, summed sample time) needed before a step up. */
  upHoldMs: number;
  /** Samples over this are dropped (hidden tab, long GC). */
  spikeMs: number;
  /** Kept samples are clamped to this, so one burst cannot dominate a block. */
  clampMs: number;
  /** Samples under this are not frames (an extra render() inside the same frame, e.g. a postcard). */
  minMs: number;
  /** Samples ignored after every change or reset. */
  settleFrames: number;
  /** The block after a step down must be at least this much faster (ratio) or the step is undone. */
  gainRatio: number;
  /** After an undone (useless) step down, no step down for this long (ms of frames). */
  noGainLockMs: number;
  /** A step up taken back within this long (ms of frames) counts as a bounce. */
  bounceMs: number;
  /** Each bounce multiplies the hold before the next step up to that level. */
  bounceFactor: number;
  /** Ceiling of that hold. */
  maxHoldMs: number;
}

export const DEFAULT_RESOLUTION_OPTIONS: ResolutionGovernorOptions = {
  steps: RESOLUTION_STEPS,
  blockFrames: 45,
  downMs: 20,
  upMs: 13,
  calmRefreshRatio: 1.12,
  maxRefreshMs: 1000 / 60,
  upHoldMs: 3000,
  spikeMs: 250,
  clampMs: 40,
  minMs: 2,
  settleFrames: 20,
  gainRatio: 0.08,
  noGainLockMs: 20000,
  bounceMs: 5000,
  bounceFactor: 3,
  maxHoldMs: 90000,
};

export class ResolutionGovernor {
  readonly opts: ResolutionGovernorOptions;
  /** Wanted level (one of `steps`); `current()` caps it at the dpr cap. */
  private level: number;
  private capValue = Infinity;
  private settle = 0;
  private n = 0;
  private sum = 0;
  private blockMin = Infinity;
  private calmMs = 0;
  /** Estimated display refresh period (ms), from the shortest intervals. */
  private refreshMs = Infinity;
  private downLockMs = 0;
  /** Set right after a step down: the level to return to if the step bought nothing, and the triggering average. */
  private pendingGain: { from: number; trigger: number } | null = null;
  /** The level the last step up went to and the frame time spent there since. */
  private lastUp: { to: number; ms: number } | null = null;
  private readonly holdByLevel = new Map<number, number>();
  /** Average of the last full block (ms), for stats; 0 before the first. */
  lastBlockMs = 0;
  /** Number of resolution changes so far (stats / tests). */
  changes = 0;

  constructor(opts: Partial<ResolutionGovernorOptions> = {}) {
    this.opts = { ...DEFAULT_RESOLUTION_OPTIONS, ...opts };
    const s = [...this.opts.steps].filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => b - a);
    this.opts.steps = s.length > 0 ? s : [1];
    this.level = this.opts.steps[0];
  }

  /**
   * The highest resolution allowed: min(dpr, top step). The governor never goes over it, and a dpr between steps
   * (1.1, 1.6) is itself the top level.
   */
  cap(dpr: number): void {
    const top = this.opts.steps[0];
    const floor = this.opts.steps[this.opts.steps.length - 1];
    const c = Number.isFinite(dpr) ? Math.max(floor, Math.min(top, dpr)) : floor;
    if (c !== this.capValue) {
      this.capValue = c;
      this.restartBlock();
    }
  }

  /** The levels reachable under the current cap, highest first. */
  private levels(): number[] {
    const c = this.capValue;
    const out = this.opts.steps.filter((v) => v <= c + 1e-9);
    if (c !== Infinity && (out.length === 0 || out[0] < c - 1e-9)) out.unshift(c);
    return out;
  }

  /** The resolution (pixel ratio) to render at now. */
  current(): number {
    const lv = this.levels();
    for (const v of lv) if (v <= this.level + 1e-9) return v;
    return lv[lv.length - 1];
  }

  /** Forget the running block (quality switch, a resize from outside, a forced period ending); keeps the level. */
  reset(): void {
    this.restartBlock();
    this.calmMs = 0;
    this.pendingGain = null;
  }

  private restartBlock(): void {
    this.n = 0;
    this.sum = 0;
    this.blockMin = Infinity;
    this.settle = this.opts.settleFrames;
  }

  /** Hold before a step up into `to` (ms of calm frames), lengthened by earlier bounces off that level. */
  holdFor(to: number): number {
    return this.holdByLevel.get(to) ?? this.opts.upHoldMs;
  }

  /**
   * One frame interval (ms). Returns true when `current()` changed (the caller resizes once).
   */
  sample(frameMs: number): boolean {
    const o = this.opts;
    if (!Number.isFinite(frameMs) || frameMs < o.minMs || frameMs > o.spikeMs) return false;
    if (this.settle > 0) {
      this.settle--;
      return false;
    }
    const ms = Math.min(frameMs, o.clampMs);
    this.n++;
    this.sum += ms;
    if (frameMs < this.blockMin) this.blockMin = frameMs;
    if (this.n < o.blockFrames) return false;

    const avg = this.sum / this.n;
    const blockSum = this.sum;
    // Refresh estimate: the shortest interval, drifting up slowly so a move to a slower display is followed.
    this.refreshMs = Math.min(this.refreshMs === Infinity ? this.blockMin : this.refreshMs * 1.01, Math.max(4, this.blockMin));
    this.lastBlockMs = avg;
    this.n = 0;
    this.sum = 0;
    this.blockMin = Infinity;
    if (this.downLockMs > 0) this.downLockMs = Math.max(0, this.downLockMs - blockSum);
    if (this.lastUp) this.lastUp.ms += blockSum;

    const before = this.current();
    const pending = this.pendingGain;
    this.pendingGain = null;
    const slow = avg > o.downMs;

    if (pending && slow && avg > pending.trigger * (1 - o.gainRatio)) {
      // The step down bought (almost) nothing: resolution is not what makes the frame slow. Undo it, stop trying.
      this.level = pending.from;
      this.downLockMs = o.noGainLockMs;
      this.calmMs = 0;
      return this.changed(before);
    }
    if (slow) {
      this.calmMs = 0;
      if (this.downLockMs > 0) return false;
      const lv = this.levels();
      const i = lv.indexOf(before);
      if (i < 0 || i >= lv.length - 1) return false;
      const next = lv[i + 1];
      if (this.lastUp && this.lastUp.to === before && this.lastUp.ms <= o.bounceMs) {
        this.holdByLevel.set(before, Math.min(o.maxHoldMs, this.holdFor(before) * o.bounceFactor));
      }
      this.lastUp = null;
      this.level = next;
      this.pendingGain = { from: before, trigger: avg };
      return this.changed(before);
    }
    const calmLimit = Math.max(o.upMs, Math.min(this.refreshMs, o.maxRefreshMs) * o.calmRefreshRatio);
    if (avg > calmLimit) {
      this.calmMs = 0;
      return false;
    }
    this.calmMs += blockSum;
    const lv = this.levels();
    const i = lv.indexOf(before);
    if (i <= 0) {
      this.calmMs = 0;
      return false;
    }
    const up = lv[i - 1];
    if (this.calmMs < this.holdFor(up)) return false;
    this.calmMs = 0;
    this.level = up;
    this.lastUp = { to: up, ms: 0 };
    return this.changed(before);
  }

  private changed(before: number): boolean {
    const now = this.current();
    if (now === before) return false;
    this.changes++;
    this.restartBlock();
    return true;
  }
}

/** `window.__isoResForce`: a finite number pins the resolution on `high` (clamped to 1..cap); anything else is ignored. */
export function forcedResolution(force: unknown, cap: number): number | null {
  if (typeof force !== 'number' || !Number.isFinite(force)) return null;
  const c = Math.max(1, cap);
  return Math.max(1, Math.min(c, force));
}

/**
 * Sharpen strength at a resolution: the MSAA sharpen (postfx/sharpen.ts) was tuned at 1x, where a lit window is one
 * or two pixels. At 2x those details span twice the pixels and MSAA's softening is half as wide on screen, so the
 * same strength would over-sharpen: 0.4 at 1x, 0.2 at 2x.
 */
export function sharpenAtResolution(amount: number, resolution: number): number {
  return amount / Math.max(1, Number.isFinite(resolution) ? resolution : 1);
}
