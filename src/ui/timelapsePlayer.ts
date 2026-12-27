/**
 * Play, speed and scrubber of the Realm Chronicle's Timelapse tab.
 *
 * The controls are written once and then only updated, so a new year arriving mid-replay keeps the buttons (and their
 * focus), keeps playback going and keeps the viewer on their year. The place is remembered as a year, not a frame
 * number, because the frame cap drops old frames and shifts the numbers.
 */
import type { TimelapseFrame } from '../types.ts';
import { buildGrowthStripCanvas, paintTimelapseCanvas, renderTimelapsePanelHtml, timelapseKey } from './timelapseView.ts';

/** Which frame to show: the year being viewed, or whatever is newest. */
export interface TimelapsePosition {
  paceYear: number | null;
  followLatest: boolean;
}

export function resolveTimelapseIndex(
  frames: readonly Pick<TimelapseFrame, 'paceYear'>[],
  pos: TimelapsePosition
): number {
  if (frames.length === 0) return 0;
  const { paceYear } = pos;
  if (pos.followLatest || paceYear === null) return frames.length - 1;
  let best = 0;
  for (let i = 1; i < frames.length; i++) {
    if (Math.abs(frames[i].paceYear - paceYear) < Math.abs(frames[best].paceYear - paceYear)) best = i;
  }
  return best;
}

interface Controls {
  canvas: HTMLCanvasElement | null;
  readout: HTMLElement | null;
  scrubber: HTMLInputElement | null;
  count: HTMLElement | null;
  summary: HTMLElement | null;
  play: HTMLButtonElement | null;
  speed: HTMLButtonElement | null;
  exportBtn: HTMLButtonElement | null;
}

const FRAME_MS = 700;
const newestYear = (): TimelapsePosition => ({ paceYear: null, followLatest: true });

export class TimelapsePlayer {
  private readonly panel: HTMLElement;
  private readonly isVisible: () => boolean;
  private frames: readonly TimelapseFrame[] = [];
  private controls: Controls | null = null;
  private lastKey = '';
  private position = newestYear();
  private index = 0;
  private speed: 1 | 2 | 4 = 1;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(panel: HTMLElement, isVisible: () => boolean) {
    this.panel = panel;
    this.isVisible = isVisible;
  }

  /** Brings the panel up to date with the recorded years. Cheap when nothing changed. */
  sync(frames: readonly TimelapseFrame[]): void {
    this.frames = frames;
    const key = timelapseKey(frames);
    if (key === this.lastKey) return;
    this.lastKey = key;
    if (frames.length === 0) {
      this.stop();
      this.controls = null;
      this.panel.innerHTML = renderTimelapsePanelHtml(frames, this.speed);
      return;
    }
    if (this.controls) this.updateRange(this.controls);
    else this.controls = this.build();
    this.show(resolveTimelapseIndex(frames, this.position));
  }

  /** Pauses playback. The viewed year is kept. */
  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.labelPlay(false);
  }

  /** Another world was loaded: forget the viewed year and draw the panel afresh. */
  reset(): void {
    this.stop();
    this.position = newestYear();
    this.controls = null;
    this.lastKey = '';
  }

  private build(): Controls {
    this.panel.innerHTML = renderTimelapsePanelHtml(this.frames, this.speed);
    const q = <T extends Element>(sel: string): T | null => this.panel.querySelector<T>(sel);
    const controls: Controls = {
      canvas: q<HTMLCanvasElement>('#timelapse-canvas'),
      readout: q<HTMLElement>('#timelapse-readout'),
      scrubber: q<HTMLInputElement>('#timelapse-scrubber'),
      count: q<HTMLElement>('#timelapse-count'),
      summary: q<HTMLElement>('.city-subhint'),
      play: q<HTMLButtonElement>('#btn-timelapse-play'),
      speed: q<HTMLButtonElement>('#btn-timelapse-speed'),
      exportBtn: q<HTMLButtonElement>('#btn-timelapse-export'),
    };
    this.updateRange(controls);
    controls.play?.addEventListener('click', () => {
      if (this.timer !== null) this.stop();
      else this.start();
    });
    controls.speed?.addEventListener('click', () => {
      this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 4 : 1;
      if (controls.speed) controls.speed.textContent = `${this.speed}×`;
      if (this.timer !== null) this.start();
    });
    controls.scrubber?.addEventListener('input', () => {
      this.stop();
      this.show(Number(controls.scrubber?.value));
    });
    controls.exportBtn?.addEventListener('click', () => {
      const strip = buildGrowthStripCanvas(this.frames);
      if (!strip) return;
      const a = document.createElement('a');
      a.download = `isometropolis-growth-y${this.frames[this.frames.length - 1]?.paceYear ?? 1}.png`;
      a.href = strip.toDataURL('image/png');
      a.click();
    });
    return controls;
  }

  /** The scrubber's length and the line under it, which grow with each recorded year. */
  private updateRange(controls: Controls): void {
    if (controls.scrubber) controls.scrubber.max = String(this.frames.length - 1);
    const summary = /<p class="city-subhint">([\s\S]*?)<\/p>/.exec(renderTimelapsePanelHtml(this.frames, this.speed))?.[1];
    if (controls.summary && summary !== undefined) controls.summary.innerHTML = summary;
  }

  private show(index: number): void {
    const last = this.frames.length - 1;
    if (last < 0) return;
    const i = Math.max(0, Math.min(last, index));
    this.index = i;
    const frame = this.frames[i];
    this.position = { paceYear: frame.paceYear, followLatest: i === last };
    const c = this.controls;
    if (!c) return;
    if (c.canvas) paintTimelapseCanvas(c.canvas, frame);
    if (c.readout) {
      c.readout.innerHTML = `<strong>Year ${frame.paceYear}</strong> · Pop ${frame.population.toLocaleString()} · ${frame.gold.toLocaleString()}🪙`;
    }
    if (c.scrubber) c.scrubber.value = String(i);
    if (c.count) c.count.textContent = `${i + 1}/${this.frames.length}`;
  }

  private start(): void {
    this.stop();
    if (this.index >= this.frames.length - 1) this.show(0);
    this.labelPlay(true);
    this.timer = setInterval(() => {
      if (!this.isVisible() || this.index >= this.frames.length - 1) this.stop();
      else this.show(this.index + 1);
    }, Math.round(FRAME_MS / this.speed));
  }

  private labelPlay(playing: boolean): void {
    const play = this.controls?.play;
    if (!play) return;
    play.textContent = playing ? '⏸ Pause' : '▶ Play';
    play.setAttribute('aria-pressed', String(playing));
  }
}
