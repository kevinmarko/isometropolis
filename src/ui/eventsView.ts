/**
 * HTML for city events (games, concerts, parades, exhibitions; sim/events.ts): the "Events" section of the City Hall
 * dialog and the venue inspector line (live notices appear in the bottom Gazette ticker rather than a floating map
 * banner). Pure string builders, so they are testable without a DOM. Buttons carry:
 *   data-event-jump="x,y"   close the dialog and centre the camera on the venue
 *   data-spectacle="kind"   host that spectacle (parade, pride_parade, regatta, harbor_fireworks, drone_show); `data-spectacle-at="x,y"`
 *                           is the tile it is aimed at (the capital) and `data-spectacle-cost` the price on the button.
 *                           The click handler calls `hostSpectacleFromButton`.
 */
import type { CityEvent, CityEventIssue, CivicSpectacleKind, EventSurgeVenue, WorldContext } from '../types.ts';
import { EVENT_KIND_INFO, eventInfoOf, eventStageBeatLabel } from '../sim/events.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { SPECTACLE_COST, TRIGGERABLE_SPECTACLES, cachedSpectacleAvailability, spectacleCost, triggerSpectacle, type SpectacleKind } from '../sim/spectacles.ts';
import {
  CIVIC_SPECTACLE_DEFS,
  CIVIC_SPECTACLE_ORDER,
  CIVIC_SPECTACLE_STAGE_LABELS,
  evaluateSpectacleReadiness,
  getCivicSpectacleSubEventLabel,
  spectacleTierForScore,
} from '../sim/worldsFairGames.ts';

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

function issueHtml(i: CityEventIssue): string {
  const cls = i.severity >= 70 ? 'event-issue-bad' : i.severity >= 40 ? 'event-issue-warn' : 'event-issue-mild';
  return `<li class="event-issue ${cls}"><strong>${ISSUE_ICON[i.kind]} ${esc(i.title)}</strong>
    <div class="insp-k">What to do: ${esc(i.fix)}</div></li>`;
}

function eventCardHtml(ev: CityEvent): string {
  const info = eventInfoOf(ev);
  const venue = ev.kind === 'regatta' && ev.venue === 'none' ? 'Open water' : (STRUCTURE_DEFS[ev.venue]?.label ?? ev.venue.replace(/_/g, ' '));
  const pct = Math.round(ev.phaseProgress * 100);
  const crowdLine =
    ev.kind === 'parade'
      ? `${fmt(ev.attendance)} people along ${ev.route?.length ?? 0} street tiles`
      : ev.kind === 'regatta' || ev.kind === 'drone_show' || ev.kind === 'harbor_fireworks'
        ? `${fmt(ev.attendance)} spectators${ev.kind === 'regatta' ? ` · ${ev.course?.length ?? 0} buoys` : ''}`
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
      ${ev.isBlockbuster ? '<span class="event-chip">✨ Blockbuster Set</span>' : ''}
      <span class="event-chip">${esc(eventStageBeatLabel(ev))}</span>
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

const SPECTACLE_BLURB: Readonly<Record<SpectacleKind, string>> = {
  parade: 'Floats march down streets (+12% Tourism, +4 Mood, +5 Mayor Approval)',
  pride_parade: 'The LGBTQ+ community and friends march with a giant rainbow flag and floats (+18% Tourism, +6 Mood, +5 Mayor Approval)',
  regatta: 'Sailboats race between berths (+22% Tourism, +4 Mood, +4 Mayor Approval)',
  harbor_fireworks: 'Fireworks burst over harbor (+20% Tourism, +6 Mood, +5 Mayor Approval)',
  drone_show: 'Drones light up a landmark after dark (+32% Tourism, +7 Mood, +8 Mayor Approval)',
};

function spectacleButtonHtml(kind: SpectacleKind, cost: number, availability: ReturnType<typeof cachedSpectacleAvailability> | null, at: string): string {
  const info = EVENT_KIND_INFO[kind];
  const disabled = availability !== null && !availability.ok;
  const reason = availability && !availability.ok ? availability.reason : '';
  const title = disabled ? reason : SPECTACLE_BLURB[kind];
  return `<div class="spectacle-option">
      <button type="button" class="mini-btn" data-spectacle="${kind}" data-spectacle-cost="${cost}"${at ? ` data-spectacle-at="${at}"` : ''}${disabled ? ' disabled' : ''} title="${esc(title)}">${info.icon} ${esc(info.label)} · ${cost} gold</button>
      <div class="insp-k">${disabled ? `Not now: ${esc(reason)}` : esc(SPECTACLE_BLURB[kind])}</div>
    </div>`;
}

/**
 * The "Host a spectacle" row: a parade, Pride parade, regatta, harbor fireworks or drone show for gold. With the world (`ctx`) each
 * button knows whether it can run and says why not in plain words; without it they all show their cost.
 */
export function spectacleRowHtml(ctx: WorldContext | undefined, civId: number): string {
  const civ = ctx?.getCiv(civId);
  const at = civ?.capital ? `${civ.capital.x},${civ.capital.y}` : '';
  const py = ctx ? Math.max(1, Math.floor(Number.isFinite(ctx.paceYear) ? ctx.paceYear : 1)) : 1;
  const yearsUntil = Math.max(0, Math.ceil(py / 4) * 4 - py);
  const preElection = Boolean(ctx && yearsUntil <= 1);
  const buttons = TRIGGERABLE_SPECTACLES.map((k) =>
    spectacleButtonHtml(k, civ ? spectacleCost(civ, k) : SPECTACLE_COST[k], ctx && civ ? cachedSpectacleAvailability(ctx, civId, k, civ.capital?.x, civ.capital?.y) : null, at)
  ).join('');
  const afterglows = civ?.spectacleAfterglows?.filter((ag) => ag && ag.remainingTicks > 0) ?? [];
  const afterglowHtml =
    afterglows.length > 0
      ? `<div class="insp-k" style="margin-top:6px;">✨ <strong>Active Spectacle Afterglows:</strong> ${afterglows
          .map((ag) => {
            const info = EVENT_KIND_INFO[ag.kind];
            const effMayor = preElection && ag.mayorApprovalBonus > 0 ? Math.min(18, Math.round(ag.mayorApprovalBonus * 1.5)) : ag.mayorApprovalBonus;
            const label = ag.kind === 'exhibition' ? 'Blockbuster exhibition' : info.label;
            return `${info.icon} ${esc(label)} (${ag.remainingTicks}t · +${ag.tourismBoostPct}% Tour · +${ag.happinessBonus} Mood${effMayor > 0 ? ` · +${effMayor} Mayor${preElection ? ' (×1.5)' : ''}` : ''})`;
          })
          .join(' · ')}</div>`
      : '';
  return `<div class="spectacle-row">
    <div class="slider-header"><h3>🎉 Host a spectacle</h3><span class="insp-k">boosts Tourism, Happiness &amp; Mayor Approval${preElection ? ' (×1.5 Election-Year Approval!)' : ''}</span></div>
    <div class="insp-k">The fee rises as your city earns more from visitors, so hosting is for the crowds and goodwill, not for profit. Once shows are over, only the best one counts towards approval.</div>
    <div class="spectacle-options">${buttons}</div>
    ${afterglowHtml}
  </div>`;
}

/**
 * Click handler body for a `data-spectacle` button: starts the spectacle at the button's tile and returns the line to
 * show the player (the event's name, or the plain reason it could not run, with no gold spent).
 */
export function hostSpectacleFromButton(
  ctx: WorldContext,
  civId: number,
  data: { spectacle?: string; spectacleAt?: string; spectacleCost?: string }
): { ok: boolean; message: string } | null {
  const kind = data.spectacle as SpectacleKind | undefined;
  if (!kind || !(TRIGGERABLE_SPECTACLES as ReadonlyArray<string>).includes(kind)) return null;
  const civ = ctx.getCiv(civId);
  const [ax, ay] = (data.spectacleAt ?? '').split(',').map(Number);
  const x = Number.isFinite(ax) ? ax : (civ?.capital?.x ?? 0);
  const y = Number.isFinite(ay) ? ay : (civ?.capital?.y ?? 0);
  const res = triggerSpectacle(ctx, civId, kind, x, y, data.spectacleCost ? Number(data.spectacleCost) : undefined);
  if (!res.ok) return { ok: false, message: res.reason };
  return { ok: true, message: `${EVENT_KIND_INFO[kind].icon} ${res.event.title} is on (${res.event.paidGold} gold).` };
}

/**
 * The "Events" section of the City Hall dialog: current events with their problems and fixes, then what is coming, then
 * the "Host a spectacle" row. Pass the world as `ctx` so the row can tell which spectacles can run.
 */
export function civicSpectacleSectionHtml(ctx: WorldContext | undefined, civId: number): string {
  const civ = ctx?.getCiv(civId);
  if (!ctx || !civ || civId !== ctx.chosenCivId) return '';
  const active = ctx.activeCivicSpectacle ?? null;
  const completedCount = (ctx.completedCivicSpectacles ?? []).length;
  if (active) {
    const def = CIVIC_SPECTACLE_DEFS[active.kind];
    const tier = spectacleTierForScore(active.readinessScore);
    const stageLbl = CIVIC_SPECTACLE_STAGE_LABELS[active.stage];
    const beatLbl = getCivicSpectacleSubEventLabel(active);
    const canStageInvest = active.stage === 'bid_prep' || active.stage === 'buildout';
    const investAllowed = Boolean(ctx.infiniteMana) || (canStageInvest && active.investCount < 3);
    const goldDisabled = !canStageInvest || (!ctx.infiniteMana && (active.investCount >= 3 || civ.gold < def.investGoldCost));
    const faithDisabled = !canStageInvest || (!ctx.infiniteMana && (active.investCount >= 3 || ctx.faith < def.investFaithCost));
    const estMin = ((active.stageTicksLeft * 1.35) / 60).toFixed(1);
    const issuesHtml =
      active.issues.length > 0
        ? `<ul class="event-issues">${active.issues.map(issueHtml).join('')}</ul>`
        : '<div class="insp-k event-ok">Venues, transit and emergency preparedness look strong!</div>';
    return `<div class="spectacle-row" style="margin-top:10px;">
      <div class="slider-header">
        <h3>${def.icon} ${esc(def.title)} · ${esc(stageLbl)}${beatLbl ? ` (${esc(beatLbl)})` : ''}</h3>
        <span class="insp-k">Readiness <strong>${active.readinessScore}/100</strong> (${tier.toUpperCase()}) · ${active.stageTicksLeft}t (~${estMin}m) left</span>
      </div>
      <div class="insp-k">${esc(def.summary)} · Preparation Surges: ${active.investCount}/3${!investAllowed && !canStageInvest ? ' · Prep closed during event' : ''}</div>
      ${issuesHtml}
      <div class="spectacle-options" style="margin-top:6px;">
        <button type="button" class="secondary-btn" data-civic-spectacle-invest="gold" ${goldDisabled ? 'disabled' : ''}>🪙 Fund Pavilions (${def.investGoldCost}🪙 → +8 Readiness)</button>
        <button type="button" class="secondary-btn" data-civic-spectacle-invest="faith" ${faithDisabled ? 'disabled' : ''}>⚡ Inspire Volunteers (${def.investFaithCost}⚡ → +8 Readiness)</button>
      </div>
    </div>`;
  }
  const launchButtons = CIVIC_SPECTACLE_ORDER.map((kind: CivicSpectacleKind) => {
    const def = CIVIC_SPECTACLE_DEFS[kind];
    const readiness = evaluateSpectacleReadiness(ctx, civ, kind, 0);
    const eraOk = Boolean(ctx.infiniteMana) || civ.era >= def.minEra;
    const popOk = Boolean(ctx.infiniteMana) || civ.population >= def.minPop;
    const goldOk = Boolean(ctx.infiniteMana) || civ.gold >= def.launchGoldCost;
    const disabled = Boolean(ctx.activeCivicSpectacle) || !eraOk || !popOk || !goldOk;
    const reason = ctx.activeCivicSpectacle
      ? 'Another global event is already underway'
      : !eraOk
        ? `Requires Age ${def.minEra}+`
        : !popOk
          ? `Requires ${def.minPop}+ Pop`
          : !goldOk
            ? `Needs ${def.launchGoldCost}🪙`
            : `${def.summary} Current Readiness: ${readiness.score}/100`;
    return `<button type="button" class="secondary-btn" data-civic-spectacle-launch="${kind}" ${disabled ? 'disabled' : ''} title="${esc(reason)}">${def.icon} Host ${esc(def.title)} (${def.launchGoldCost}🪙 · Readiness ${readiness.score}%)</button>`;
  }).join('');
  return `<div class="spectacle-row" style="margin-top:10px;">
    <div class="slider-header"><h3>🌍 Global Multi-Stage Events</h3><span class="insp-k">4 stages · Hosted: ${completedCount}</span></div>
    <div class="spectacle-options">${launchButtons}</div>
  </div>`;
}

export function renderEvents(
  events: ReadonlyArray<CityEvent> | undefined,
  venues: ReadonlyArray<EventSurgeVenue> | undefined,
  civId: number,
  ctx?: WorldContext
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
    ${spectacleRowHtml(ctx, civId)}
    ${civicSpectacleSectionHtml(ctx, civId)}
    <p class="city-subhint">A crowd needs streets, a station or garages, police and a hospital. A well-served event pays gold; a badly served one jams the neighbourhood.</p>`;
}

/**
 * Venue inspector lines: the running event with its problems and fixes, or when the next one comes. Divs of the
 * `insp-k` class, meant to sit inside the venue's inspector card.
 */
export function venueEventDetailHtml(ev: CityEvent | undefined, venue: EventSurgeVenue | undefined): string {
  if (ev && ev.phase !== 'done') {
    const info = eventInfoOf(ev);
    const issues = ev.issues
      .slice(0, 3)
      .map((i) => `<div class="insp-k event-insp-issue">⚠️ ${esc(i.title)}. ${esc(i.fix)}</div>`)
      .join('');
    return `<div class="insp-k"><strong>${info.icon} ${esc(ev.title)}</strong>${ev.isBlockbuster ? ' ✨ Blockbuster Set' : ''} · ${esc(eventStageBeatLabel(ev))} · ${fmt(ev.attendance)} people</div>${
      issues || '<div class="insp-k event-ok">Running smoothly: roads, transit and police are coping.</div>'
    }`;
  }
  if (venue && !venue.eventPhase) {
    return `<div class="insp-k">🗓️ Next event in about ${Math.max(1, venue.ticksRemaining)} ticks</div>`;
  }
  return '';
}
