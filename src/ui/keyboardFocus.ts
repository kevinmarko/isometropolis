/** Minimal element shape the focus helpers read (a real HTMLElement satisfies it; tests pass plain objects). */
export interface FocusTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
}

/**
 * True when the focused element is something R must never be taken from: a text/number/etc. INPUT, a TEXTAREA, a
 * SELECT or a contenteditable region. Buttons, summaries, links and toolbars are NOT blocked, so R keeps rotating the
 * armed building after the player clicked any of them.
 */
export function isRotateKeyBlockedTarget(el: FocusTargetLike | null | undefined): boolean {
  if (!el) return false;
  const tag = (el.tagName ?? '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}
