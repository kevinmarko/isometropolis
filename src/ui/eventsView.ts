/**
 * HTML for city events (games, concerts, parades, exhibitions; sim/events.ts): the "Events" section of the City Hall
 * dialog, the HUD banner while an event is on, and the venue inspector line. Pure string builders, so they are testable
 * without a DOM. Buttons carry data attributes the host wires up:
 *   data-event-jump="x,y"   close the dialog and centre the camera on the venue
 *   data-event-dismiss="id" hide that event's HUD banner (hud.ts)
 */
import type { CityEvent, CityEventIssue, EventSurgeVenue } from '../types.ts';
import { EVENT_KIND_INFO, EVENT_PHASE_LABEL } from '../sim/events.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const ISSUE_ICON: Record<CityEventIssue['kind'], string> = {
  traffic: '🚗',
  transit: '🚇',
  crime: '🚨',
  litter: '🗑️',
  noise: '🔊',
  medical: '🚑',
  fire_risk: '🔥',
};

function fmt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

/** Events that are not over yet, soonest phase first (live and leaving before announced). */
export function activeEvents(events: ReadonlyArray<CityEvent> | undefined, civId: number): CityEvent[] {
  const order: Record<CityEvent['phase'], number> = { live: 0, egress: 1, arriving: 2, announced: 3, done: 4 };
  return (events ?? []).filter((e) => e.civId === civId && e.phase !== 'done').sort((a, b) => order[a.phase] - order[b.phase]);
}

/**
 * One-line banner for the HUD while an event is announced or on ("🏈 Friday night football at Grand Stadium - Live now").
 * `dismissedIds` are events the player closed with the x button: they are skipped, so "+N more" counts only the rest.
 * The banner is a container holding a jump button and a dismiss button side by side (buttons cannot nest).
 */
export function eventBannerHtml(
  events: ReadonlyArray<CityEvent> | undefined,
  civId: number,
  dismissedIds?: ReadonlySet<number>,
): string {
  const list = activeEvents(events, civId).filter((e) => !dismissedIds?.has(e.id));
  if (list.length === 0) return '';
  const ev = list[0];
  const worst = ev.issues[0];
  const more = list.length > 1 ? ` <span class="event-banner-more">+${list.length - 1} more</span>` : '';
  const cls = worst && worst.severity >= 70 ? ' event-banner-bad' : worst ? ' event-banner-warn' : '';
  return `<div class="event-banner${cls}">
    <button type="button" class="event-banner-jump" data-event-jump="${ev.x},${ev.y}" title="Centre the map on the event">
      <span class="event-banner-icon">${EVENT_KIND_INFO[ev.kind].icon}</span>
      <span class="event-banner-title">${esc(ev.title)}</span>
      <span class="event-banner-phase">${esc(EVENT_PHASE_LABEL[ev.phase])}${worst ? ` · ${ISSUE_ICON[worst.kind]} ${esc(worst.title)}` : ''}</span>${more}
    </button>
    <button type="button" class="event-banner-dismiss" data-event-dismiss="${ev.id}" aria-label="Dismiss" title="Hide this banner">×</button>
  </div>`;
}

function issueHtml(i: CityEventIssue): string {
  const cls = i.severity >= 70 ? 'event-issue-bad' : i.severity >= 40 ? 'event-issue-warn' : 'event-issue-mild';
  return `<li class="event-issue ${cls}"><strong>${ISSUE_ICON[i.kind]} ${esc(i.title)}</strong>
    <div class="insp-k">What to do: ${esc(i.fix)}</div></li>`;
}

function eventCardHtml(ev: CityEvent): string {
  const info = EVENT_KIND_INFO[ev.kind];
  const venue = STRUCTURE_DEFS[ev.venue]?.label ?? ev.venue.replace(/_/g, ' ');
  const pct = Math.round(ev.phaseProgress * 100);
  const crowdLine =
    ev.kind === 'parade'
      ? `${fmt(ev.attendance)} people along ${ev.route?.length ?? 0} street tiles`
      : `${fmt(ev.attendance)} expected · venue ${Math.round(ev.fill * 100)}% full`;
  const issues =
    ev.issues.length > 0
      ? `<ul class="event-issues">${ev.issues.map(issueHtml).join('')}</ul>`
      : ev.phase === 'announced'
        ? '<div class="insp-k">Nothing wrong yet. Make sure the streets, transit and police near it are ready.</div>'
        : '<div class="insp-k event-ok">Running smoothly: roads, transit and police are coping.</div>';
  return `<div class="event-card" data-event-id="${ev.id}">
    <div class="event-card-head">
      <strong>${info.icon} ${esc(ev.title)}</strong>
      <span class="event-chip">${esc(EVENT_PHASE_LABEL[ev.phase])}</span>
      <button type="button" class="mini-btn" data-event-jump="${ev.x},${ev.y}" title="Close this window and centre the map on the event">Show on map (${ev.x},${ev.y})</button>
    </div>
    <div class="insp-k">${esc(venue)} · ${crowdLine}</div>
    <div class="event-phase-bar" aria-hidden="true"><div style="width:${pct}%"></div></div>
    ${issues}
  </div>`;
}

function nextHtml(v: EventSurgeVenue): string {
  const venue = STRUCTURE_DEFS[v.structure]?.label ?? String(v.structure).replace(/_/g, ' ');
  return `<li class="event-next">Next event at <strong>${esc(venue)}</strong> (${v.x},${v.y}) in about ${Math.max(1, v.ticksRemaining)} ticks
    <button type="button" class="mini-btn" data-event-jump="${v.x},${v.y}">Show on map</button></li>`;
}

/** The "Events" section of the City Hall dialog: current events with their problems and fixes, then what is coming. */
export function renderEvents(
  events: ReadonlyArray<CityEvent> | undefined,
  venues: ReadonlyArray<EventSurgeVenue> | undefined,
  civId: number
): string {
  const list = activeEvents(events, civId);
  const upcoming = (venues ?? []).filter((v) => !v.eventPhase).sort((a, b) => a.ticksRemaining - b.ticksRemaining);
  const worst = list.flatMap((e) => e.issues).sort((a, b) => b.severity - a.severity)[0];
  const head =
    list.length === 0
      ? 'No events on right now. Stadiums, arenas, opera houses, amphitheaters and museums host games, concerts and shows; parades roll through town.'
      : worst
        ? `${worst.title}: ${worst.fix}`
        : `${list.length === 1 ? 'An event is' : `${list.length} events are`} running smoothly`;
  const ok = !worst;
  return `<div class="slider-header">
      <h3>🏟️ Events: games, concerts and parades</h3>
      <span class="insp-k">${list.length} on now</span>
    </div>
    <p class="event-headline ${ok ? 'event-headline-ok' : 'event-headline-bad'}">${ok ? '✅' : '⚠️'} ${esc(head)}</p>
    ${list.length > 0 ? `<div class="event-list">${list.map(eventCardHtml).join('')}</div>` : ''}
    ${upcoming.length > 0 ? `<ul class="event-upcoming">${upcoming.slice(0, 5).map(nextHtml).join('')}</ul>` : ''}
    <p class="city-subhint">A crowd needs streets, a station or garages, police and a hospital. A well-served event pays gold; a badly served one jams the neighbourhood.</p>`;
}

/**
 * Venue inspector lines: the running event with its problems and fixes, or when the next one comes. Divs of the
 * `insp-k` class, meant to sit inside the venue's inspector card.
 */
export function venueEventDetailHtml(ev: CityEvent | undefined, venue: EventSurgeVenue | undefined): string {
  if (ev && ev.phase !== 'done') {
    const info = EVENT_KIND_INFO[ev.kind];
    const issues = ev.issues
      .slice(0, 3)
      .map((i) => `<div class="insp-k event-insp-issue">⚠️ ${esc(i.title)}. ${esc(i.fix)}</div>`)
      .join('');
    return `<div class="insp-k"><strong>${info.icon} ${esc(ev.title)}</strong> · ${esc(EVENT_PHASE_LABEL[ev.phase])} · ${fmt(ev.attendance)} people</div>${
      issues || '<div class="insp-k event-ok">Running smoothly: roads, transit and police are coping.</div>'
    }`;
  }
  if (venue && !venue.eventPhase) {
    return `<div class="insp-k">🗓️ Next event in about ${Math.max(1, venue.ticksRemaining)} ticks</div>`;
  }
  return '';
}
