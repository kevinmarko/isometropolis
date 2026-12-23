/**
 * HTML for the "What citizens want" section of the City Hall dialog (a pure string builder, so it is testable
 * without a DOM).
 *
 * Reading order: the overall mood with a face, the three biggest unmet wants (what to build and where, with a
 * "Show on map" button), then the list of what is going well. Buttons carry the same data attribute as the supply
 * chain section, which the City Hall click handler already wires to the camera:
 *   data-supply-jump="x,y"   close the dialog and centre the camera on the spot
 */
import type { HappinessNeed, HappinessReport } from '../sim/happiness.ts';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const NEED_ICON: Record<string, string> = {
  safety: '🚓',
  health: '🏥',
  jobs: '💼',
  homes: '🏠',
  commute: '🚌',
  air: '🌫️',
  green: '🌳',
  culture: '🏛️',
  fun: '🏟️',
};

/** One-line summary under the face. */
export function moodHeadline(r: HappinessReport): string {
  if (r.topWants.length === 0) return 'Citizens are content: nothing pressing is missing.';
  const names = r.topWants.map((n) => (n.id === 'bills' ? 'city finances' : n.label.toLowerCase()));
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `Citizens are asking for better ${list}.`;
}

function wantHtml(n: HappinessNeed): string {
  const jump =
    n.x !== undefined && n.y !== undefined
      ? `<button type="button" class="mini-btn" data-supply-jump="${n.x},${n.y}" title="Close this window and centre the map on a good place to act">Show on map (${n.x},${n.y})</button>`
      : '';
  const sev = n.score < 35 ? 'want-bad' : 'want-warn';
  return `<div class="want-card ${sev}" data-want="${n.id}">
    <div class="want-head">
      <strong>${NEED_ICON[n.id] ?? '•'} ${esc(n.label)}</strong>
      <span class="want-score">${n.score}/100</span>
      ${jump}
    </div>
    <div class="want-bar"><div class="want-fill" style="width:${n.score}%"></div></div>
    <div class="insp-k">${esc(n.detail)}</div>
    <div class="insp-k want-fix"><strong>What to do:</strong> ${esc(n.fix)}</div>
  </div>`;
}

function happyHtml(n: HappinessNeed): string {
  return `<li data-happy="${n.id}">${NEED_ICON[n.id] ?? '•'} <strong>${esc(n.label)}</strong> <span class="insp-k">${n.score}/100 · ${esc(n.detail)}</span></li>`;
}

export function renderHappiness(r: HappinessReport): string {
  const wants =
    r.topWants.length > 0
      ? `<div class="want-list">${r.topWants.map(wantHtml).join('')}</div>`
      : '<p class="city-subhint">No unmet wants right now. Keep the basics going as the city grows.</p>';
  const happy =
    r.happy.length > 0
      ? `<div class="want-title">Going well</div><ul class="happy-list">${r.happy.map(happyHtml).join('')}</ul>`
      : '';
  const events =
    r.eventNotes.length > 0
      ? `<div class="insp-k want-events">🎟️ ${r.eventNotes.map(esc).join(' · ')}</div>`
      : '';
  return `<div class="slider-header">
      <h3>${r.face} What citizens want</h3>
      <span class="insp-k">Mood <strong>${r.score}/100</strong> · ${esc(r.moodLabel)}</span>
    </div>
    <p class="want-headline want-${r.mood}">${esc(moodHeadline(r))}</p>
    ${events}
    ${wants}
    ${happy}`;
}
