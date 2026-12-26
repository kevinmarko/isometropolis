/**
 * The resource strip in the top bar scrolls sideways when the window is too narrow for every chip. A 10 px fade at the
 * edge was the only sign that more chips (Gold, Lore, Pop) sit out of view, so two small arrow buttons now appear at
 * whichever end has more to show, and a click moves the strip by most of its width. The arrows float over the two
 * ends of the strip (they take no room of their own), because an arrow that took room would itself push the last chip
 * further out of view.
 */

/** Width of one arrow button, px; hudArt.css sets the same number. */
const ARROW_W = 18;

/** The three numbers of a scroll container that decide whether there is more to see on either side. */
export interface StripMetrics {
  scrollLeft: number;
  clientWidth: number;
  scrollWidth: number;
}

/**
 * The strip keeps 4 to 8 px of padding after its last chip, which counts as scrollable width. Rounding plus that padding
 * must not raise an arrow for a chip that is already fully in view.
 */
const SLACK = 8;

/** Which arrows to show: `before` when the strip is scrolled away from its start, `after` when chips lie beyond its end. */
export function overflowSides(m: StripMetrics): { before: boolean; after: boolean } {
  return { before: m.scrollLeft > SLACK, after: m.scrollLeft + m.clientWidth < m.scrollWidth - SLACK };
}

/** Where a click on an arrow scrolls to: most of one strip width (so one chip stays in view), kept inside the strip. */
export function pageTarget(m: StripMetrics, dir: -1 | 1): number {
  const step = Math.max(48, Math.round(m.clientWidth * 0.75));
  const max = Math.max(0, m.scrollWidth - m.clientWidth);
  return Math.min(max, Math.max(0, m.scrollLeft + dir * step));
}

function makeArrow(dir: -1 | 1): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.hidden = true;
  b.className = `metrics-arrow metrics-arrow-${dir < 0 ? 'before' : 'after'}`;
  b.textContent = dir < 0 ? '‹' : '›';
  b.setAttribute('aria-label', dir < 0 ? 'Show the earlier resources' : 'Show more resources');
  b.title = dir < 0 ? 'More resources to the left' : 'More resources: Gold, Lore and Pop may be out of view';
  return b;
}

/** Adds the two arrows next to the strip and keeps them in step with its size, its content and its scroll position. */
export function installMetricsOverflowArrows(strip: HTMLElement): void {
  const parent = strip.parentElement;
  if (!parent || parent.querySelector('.metrics-arrow')) return;
  const before = makeArrow(-1);
  const after = makeArrow(1);
  parent.insertBefore(before, strip);
  parent.insertBefore(after, strip.nextSibling);

  const sync = (): void => {
    before.style.left = `${strip.offsetLeft}px`;
    after.style.left = `${strip.offsetLeft + strip.offsetWidth - ARROW_W}px`;
    const sides = overflowSides(strip);
    if (before.hidden === sides.before) before.hidden = !sides.before;
    if (after.hidden === sides.after) after.hidden = !sides.after;
  };
  const go = (dir: -1 | 1): void => {
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    strip.scrollTo({ left: pageTarget(strip, dir), behavior: reduce ? 'auto' : 'smooth' });
  };
  before.addEventListener('click', () => go(-1));
  after.addEventListener('click', () => go(1));
  strip.addEventListener('scroll', sync, { passive: true });
  if (typeof ResizeObserver === 'function') {
    // The strip changes size with the window; its chips change size with their numbers and when Coal or Oil appear.
    const ro = new ResizeObserver(sync);
    ro.observe(strip);
    for (const chip of Array.from(strip.children)) ro.observe(chip);
  } else {
    window.addEventListener('resize', sync);
  }
  sync();
}
