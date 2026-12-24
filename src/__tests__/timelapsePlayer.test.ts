/**
 * The Realm Chronicle's Timelapse tab keeps the player's place: a new year must not throw the view to the end, stop
 * playback or replace the buttons they are using. The panel is a stand-in element (no DOM here).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TimelapsePlayer, resolveTimelapseIndex } from '../ui/timelapsePlayer.ts';
import type { TimelapseFrame } from '../types.ts';

class FakeEl {
  textContent = '';
  innerHTML = '';
  value = '';
  max = '';
  attrs = new Map<string, string>();
  listeners = new Map<string, Array<() => void>>();
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }
  addEventListener(type: string, fn: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  dispatch(type: string): void {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }
  getContext(): null {
    return null;
  }
}

/** A panel whose elements are rebuilt only when its innerHTML is written, like the real one. */
class FakePanel {
  private html = '';
  private els = new Map<string, FakeEl>();
  writes = 0;
  get innerHTML(): string {
    return this.html;
  }
  set innerHTML(v: string) {
    this.html = v;
    this.writes++;
    this.els = new Map();
    for (const m of v.matchAll(/ id="([^"]+)"/g)) this.els.set(`#${m[1]}`, new FakeEl());
    if (v.includes('class="city-subhint"')) this.els.set('.city-subhint', new FakeEl());
  }
  querySelector(sel: string): FakeEl | null {
    return this.els.get(sel) ?? null;
  }
  el(sel: string): FakeEl {
    const e = this.els.get(sel);
    if (!e) throw new Error(`no ${sel}`);
    return e;
  }
}

const frame = (paceYear: number): TimelapseFrame => ({
  paceYear,
  population: paceYear * 10,
  gold: paceYear * 100,
  gridSize: 2,
  rle: '4g',
});
const years = (...ys: number[]): TimelapseFrame[] => ys.map(frame);

function rig(frames: TimelapseFrame[]) {
  const panel = new FakePanel();
  let visible = true;
  const player = new TimelapsePlayer(panel as unknown as HTMLElement, () => visible);
  player.sync(frames);
  const play = () => panel.el('#btn-timelapse-play').dispatch('click');
  const scrub = (i: number) => {
    const s = panel.el('#timelapse-scrubber');
    s.value = String(i);
    s.dispatch('input');
  };
  const at = () => Number(panel.el('#timelapse-scrubber').value);
  const button = () => panel.el('#btn-timelapse-play').textContent;
  return { panel, player, play, scrub, at, button, hide: () => (visible = false) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('resolveTimelapseIndex', () => {
  const viewing = (paceYear: number) => ({ paceYear, followLatest: false });

  it('keeps the year being viewed when a new year is recorded', () => {
    expect(resolveTimelapseIndex(years(1, 2, 3, 4), viewing(2))).toBe(1);
  });

  it('keeps the nearest year when the cap drops a frame', () => {
    expect(resolveTimelapseIndex(years(1, 3, 4, 5), viewing(2))).toBe(0);
    expect(resolveTimelapseIndex(years(1, 3, 4, 5), viewing(4))).toBe(2);
  });

  it('stays on the newest year if it was on it', () => {
    expect(resolveTimelapseIndex(years(1, 2, 3, 4), { paceYear: 3, followLatest: true })).toBe(3);
  });

  it('empty history gives index 0', () => {
    expect(resolveTimelapseIndex([], viewing(7))).toBe(0);
    expect(resolveTimelapseIndex([], { paceYear: null, followLatest: true })).toBe(0);
  });
});

describe('TimelapsePlayer', () => {
  it('a new year leaves the viewed year, the buttons and the focus where they are', () => {
    const frames = years(1, 2, 3);
    const r = rig(frames);
    expect(r.at()).toBe(2);
    r.scrub(1);
    const playBtn = r.panel.el('#btn-timelapse-play');

    frames.push(frame(4)); // the same array the world appends to
    r.player.sync(frames);

    expect(r.at()).toBe(1);
    expect(r.panel.el('#timelapse-readout').innerHTML).toContain('Year 2');
    expect(r.panel.el('#timelapse-scrubber').max).toBe('3');
    expect(r.panel.el('#timelapse-count').textContent).toBe('2/4');
    expect(r.panel.el('.city-subhint').innerHTML).toBe('4 annual snapshots recorded (Year 1–4).');
    expect(r.panel.writes).toBe(1);
    expect(r.panel.el('#btn-timelapse-play')).toBe(playBtn);
  });

  it('a player watching the newest year moves on to the new one', () => {
    const frames = years(1, 2, 3);
    const r = rig(frames);
    frames.push(frame(4));
    r.player.sync(frames);
    expect(r.at()).toBe(3);
    expect(r.panel.el('#timelapse-readout').innerHTML).toContain('Year 4');
  });

  it('playback carries on across a new year', () => {
    const frames = years(1, 2, 3, 4);
    const r = rig(frames);
    r.scrub(0);
    r.play();
    vi.advanceTimersByTime(700);
    expect(r.at()).toBe(1);

    frames.push(frame(5));
    r.player.sync(frames);
    expect(r.button()).toBe('⏸ Pause');
    expect(r.at()).toBe(1);

    vi.advanceTimersByTime(700 * 3);
    expect(r.at()).toBe(4); // on into the year that was recorded during playback
    vi.advanceTimersByTime(700);
    expect(r.button()).toBe('▶ Play');
  });

  it('keeps the year when the oldest years are dropped at the cap', () => {
    const frames = years(1, 2, 3, 4, 5);
    const r = rig(frames);
    r.scrub(3); // year 4
    frames.splice(1, 1);
    frames.push(frame(6));
    r.player.sync(frames);
    expect(r.at()).toBe(2);
    expect(r.panel.el('#timelapse-readout').innerHTML).toContain('Year 4');
  });

  it('Play from the newest year starts over, and the speed button keeps the place', () => {
    const r = rig(years(1, 2, 3, 4, 5));
    r.play();
    expect(r.at()).toBe(0);
    vi.advanceTimersByTime(700);
    r.panel.el('#btn-timelapse-speed').dispatch('click');
    expect(r.panel.el('#btn-timelapse-speed').textContent).toBe('2×');
    expect(r.at()).toBe(1);
    vi.advanceTimersByTime(350);
    expect(r.at()).toBe(2);
    r.play(); // pause
    vi.advanceTimersByTime(5000);
    expect(r.at()).toBe(2);
  });

  it('stops when the tab is put away, and keeps the year for next time', () => {
    const frames = years(1, 2, 3, 4);
    const r = rig(frames);
    r.scrub(0);
    r.play();
    r.hide();
    vi.advanceTimersByTime(700);
    expect(r.button()).toBe('▶ Play');
    expect(r.at()).toBe(0);
    r.player.stop();
    r.player.sync(frames);
    expect(r.at()).toBe(0);
  });

  it('another world starts on its newest year, with playback stopped', () => {
    const r = rig(years(1, 2, 3, 4));
    r.scrub(1);
    r.play();
    r.player.reset();
    r.player.sync(years(1, 2, 3, 4)); // same numbers, different world: it must still be redrawn
    expect(r.at()).toBe(3);
    expect(r.button()).not.toBe('⏸ Pause');
    vi.advanceTimersByTime(5000);
    expect(r.at()).toBe(3);
  });

  it('shows the empty note until the first year, then the controls', () => {
    const r = new FakePanel();
    const player = new TimelapsePlayer(r as unknown as HTMLElement, () => true);
    player.sync([]);
    expect(r.innerHTML).toContain('Play through your first year');
    player.sync(years(1));
    expect(r.el('#timelapse-count').textContent).toBe('1/1');
  });
});
