/**
 * City Pulse ("Chirper"-style) clickable citizen feed popover renderer.
 */
import type { CitizenPost, MayorReport } from '../types.ts';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function citizenFeedKey(posts: readonly CitizenPost[]): string {
  if (posts.length === 0) return 'empty';
  return posts.map((p) => `${p.id}:${p.paceYear}`).join('|');
}

export function renderCitizenFeedHtml(posts: readonly CitizenPost[], mayor?: MayorReport): string {
  const headerPill = mayor
    ? `<div class="pulse-mayor-strip">
        <span>🗳️ Mayor Approval: <strong>${mayor.approval}%</strong></span>
        <span class="pulse-term-badge status-${esc(mayor.termStatus)}">${
          mayor.termStatus === 'mandate'
            ? mayor.mandatePerk === 'civic_efficiency'
              ? 'Mandate (-14% upkeep)'
              : mayor.mandatePerk === 'transit_charter'
                ? 'Mandate (+8% growth)'
                : mayor.mandatePerk === 'cultural_renaissance'
                  ? 'Mandate (+18% faith/tourism)'
                  : 'Mandate (+6% tax)'
            : mayor.termStatus === 'probation'
              ? 'Probation (-5% tax)'
              : 'Serving'
        }</span>
      </div>`
    : '';

  if (posts.length === 0) {
    return `${headerPill}<div class="timelapse-empty">No citizen posts yet — advance a tick to hear from residents!</div>`;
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

  return `${headerPill}<div class="pulse-feed-list">${cards}</div>`;
}
