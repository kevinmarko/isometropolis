/**
 * City Pulse ("Chirper"-style) clickable citizen feed popover renderer.
 */
import type { CitizenPost, CivicDilemma, MayorReport } from '../types.ts';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function citizenFeedKey(posts: readonly CitizenPost[]): string {
  if (posts.length === 0) return 'empty';
  return posts.map((p) => `${p.id}:${p.paceYear}`).join('|');
}

export function renderCitizenFeedHtml(
  posts: readonly CitizenPost[],
  mayor?: MayorReport,
  activePetition?: CivicDilemma | null
): string {
  const headerPill = mayor
    ? `<div class="pulse-mayor-strip">
        <span>🗳️ Mayor Approval: <strong>${mayor.approval}%</strong></span>
        <span class="pulse-term-badge status-${esc(mayor.termStatus)}">${
          mayor.termStatus === 'mandate'
            ? mayor.mandatePerk === 'civic_efficiency'
              ? 'Mandate (-3% upkeep)'
              : mayor.mandatePerk === 'transit_charter'
                ? 'Mandate (+8% growth)'
                : mayor.mandatePerk === 'cultural_renaissance'
                  ? 'Mandate (+18% faith/tourism)'
                  : 'Mandate (+10% tax)'
            : mayor.termStatus === 'probation'
              ? 'Probation (-5% tax)'
              : 'Serving'
        }</span>
      </div>`
    : '';

  const petitionBanner =
    activePetition && activePetition.kind === 'neighborhood_petition'
      ? `<div class="pulse-post-card mood-warn" style="margin-bottom:8px;">
          <div class="pulse-post-head">
            <span class="pulse-avatar" aria-hidden="true">📣</span>
            <strong class="pulse-handle">${esc(activePetition.districtName ?? 'Neighborhood Petition')}</strong>
            <span class="pulse-tag">Petition</span>
          </div>
          <div class="pulse-post-text">${esc(activePetition.title)}</div>
          <div style="display:flex;gap:6px;margin-top:6px;">
            ${
              activePetition.focusTile
                ? `<button type="button" class="mini-btn" data-focus-x="${activePetition.focusTile.x}" data-focus-y="${activePetition.focusTile.y}">📍 Zoom</button>`
                : ''
            }
            <button type="button" class="mini-btn" data-open-dilemma="${esc(activePetition.id)}">📜 Decide</button>
          </div>
        </div>`
      : '';

  if (posts.length === 0) {
    return `${headerPill}${petitionBanner}<div class="timelapse-empty">No citizen posts yet — advance a tick to hear from residents!</div>`;
  }

  const cards = posts
    .map((p) => {
      const attrs = p.tile
        ? ` data-focus-x="${p.tile.x}" data-focus-y="${p.tile.y}" title="Click to jump camera to (${p.tile.x}, ${p.tile.y})"`
        : '';
      const locBadge = p.tile ? `<span class="pulse-jump-badge">📍 (${p.tile.x}, ${p.tile.y})</span>` : '';
      return `<button type="button" class="pulse-post-card mood-${esc(p.mood)}"${attrs}>
        <div class="pulse-post-head">
          <span class="pulse-avatar" aria-hidden="true">${esc(p.avatar)}</span>
          <strong class="pulse-handle">${esc(p.handle)}</strong>
          <span class="pulse-tag">${esc(p.tag)}</span>
          <span class="pulse-year">Yr ${p.paceYear}</span>
        </div>
        <div class="pulse-post-text">${esc(p.text)}</div>
        ${locBadge}
      </button>`;
    })
    .join('');

  return `${headerPill}${petitionBanner}<div class="pulse-feed-list">${cards}</div>`;
}
