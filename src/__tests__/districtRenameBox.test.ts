/**
 * [review-fix] L1: Enter on an empty name used to keep the rename box open with only a thin red border. It now also shows
 * an inline message element (`.district-rename-msg`, role=alert). No DOM library in this repo's tests, so this runs
 * against a tiny stand-in for `document`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DISTRICT_RENAME_EMPTY_TEXT, closeDistrictRename, isDistrictRenameOpen, openDistrictRename } from '../ui/districtRenameBox.ts';

type Handler = (e: { key?: string; preventDefault(): void; stopPropagation(): void }) => void;

class FakeEl {
  tagName: string;
  className = '';
  id = '';
  type = '';
  value = '';
  maxLength = 0;
  title = '';
  hidden = false;
  textContent = '';
  style: Record<string, string> & { cssText?: string } = {};
  attrs = new Map<string, string>();
  handlers = new Map<string, Handler[]>();
  removed = false;
  classes = new Set<string>();
  classList = {
    add: (c: string) => this.classes.add(c),
    remove: (c: string) => this.classes.delete(c),
    contains: (c: string) => this.classes.has(c),
  };
  constructor(tag: string) {
    this.tagName = tag;
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  addEventListener(t: string, h: Handler) {
    this.handlers.set(t, [...(this.handlers.get(t) ?? []), h]);
  }
  remove() {
    this.removed = true;
  }
  focus() {}
  select() {}
  fire(t: string, e: Partial<{ key: string }> = {}) {
    for (const h of this.handlers.get(t) ?? []) h({ preventDefault() {}, stopPropagation() {}, ...e });
  }
}

describe('district rename box feedback', () => {
  let made: FakeEl[] = [];
  beforeEach(() => {
    made = [];
    vi.stubGlobal('document', {
      createElement: (tag: string) => {
        const el = new FakeEl(tag);
        made.push(el);
        return el;
      },
      body: { appendChild: () => undefined },
    });
  });
  afterEach(() => {
    closeDistrictRename();
    vi.unstubAllGlobals();
  });

  it('shows a visible message on Enter with an empty name, keeps the box open, and clears it when typing resumes', () => {
    const commit = vi.fn(() => false);
    const input = openDistrictRename({ x: 400, y: 300, width: 180, initial: 'Old', onCommit: commit }) as unknown as FakeEl;
    const msg = made.find((m) => m.className === 'district-rename-msg')!;
    expect(msg).toBeTruthy();
    expect(msg.attrs.get('role')).toBe('alert');
    expect(msg.hidden).toBe(true);
    input.value = '   ';
    input.fire('keydown', { key: 'Enter' });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(isDistrictRenameOpen()).toBe(true); // stays open
    expect(msg.hidden).toBe(false);
    expect(msg.textContent).toBe(DISTRICT_RENAME_EMPTY_TEXT);
    expect(msg.classes.has('is-visible')).toBe(true);
    expect(input.classes.has('is-invalid')).toBe(true);
    expect(input.attrs.get('aria-invalid')).toBe('true');
    input.value = 'N';
    input.fire('input');
    expect(msg.hidden).toBe(true);
    expect(input.attrs.has('aria-invalid')).toBe(false);
  });

  it('removes the message with the box (Esc, or a good name)', () => {
    const input = openDistrictRename({ x: 400, y: 300, width: 180, initial: 'Old', onCommit: () => true }) as unknown as FakeEl;
    const msg = made.find((m) => m.className === 'district-rename-msg')!;
    input.value = 'Harbor Row';
    input.fire('keydown', { key: 'Enter' });
    expect(msg.removed).toBe(true);
    expect(input.removed).toBe(true);
    expect(isDistrictRenameOpen()).toBe(false);

    made = [];
    const input2 = openDistrictRename({ x: 400, y: 300, width: 180, initial: 'Old', onCommit: () => false }) as unknown as FakeEl;
    const msg2 = made.find((m) => m.className === 'district-rename-msg')!;
    input2.fire('keydown', { key: 'Escape' });
    expect(msg2.removed).toBe(true);
    expect(isDistrictRenameOpen()).toBe(false);
  });
});
