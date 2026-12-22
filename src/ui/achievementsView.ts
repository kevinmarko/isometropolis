/**
 * City Hall Trophy Room (Achievements) HTML builder + unlock toast helper.
 * Pure string builder so unit tests run in Node without a DOM.
 */
import {
  ACHIEVEMENT_DEFS,
  type AchievementCategory,
  type AchievementUnlock,
} from '../sim/achievements.ts';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const CATEGORY_LABELS: Record<AchievementCategory, string> = {
  growth: '🏙️ City Growth',
  civic: '🏛️ Civic Craft',
  resilience: '🛡️ Resilience',
  mastery: '🏆 Mastery',
};

const CATEGORY_ORDER: readonly AchievementCategory[] = ['growth', 'civic', 'resilience', 'mastery'];

export function renderAchievementsSection(unlocked: ReadonlyMap<string, AchievementUnlock>): string {
  const total = ACHIEVEMENT_DEFS.length;
  const count = unlocked.size;
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;

  const groupsHtml = CATEGORY_ORDER.map((cat) => {
    const items = ACHIEVEMENT_DEFS.filter((a) => a.category === cat);
    if (items.length === 0) return '';
    const cardsHtml = items
      .map((a) => {
        const u = unlocked.get(a.id);
        const cls = u ? 'achievement-card unlocked' : 'achievement-card locked';
        const statusText = u
          ? `Earned Yr ${u.paceYear} · ${esc(u.cityName)}`
          : 'Locked';
        return `<div class="${cls}" data-achievement-id="${esc(a.id)}">
          <span class="achievement-icon" aria-hidden="true">${a.icon}</span>
          <div class="achievement-body">
            <div class="achievement-title">${esc(a.title)}</div>
            <div class="achievement-desc">${esc(a.description)}</div>
            <div class="achievement-meta">${statusText}</div>
          </div>
        </div>`;
      })
      .join('');
    return `<div class="achievement-group">
      <h4 class="achievement-cat-title">${CATEGORY_LABELS[cat]}</h4>
      <div class="achievement-grid">${cardsHtml}</div>
    </div>`;
  }).join('');

  return `<div class="slider-header">
      <h3>🏆 Trophy Room &amp; Achievements</h3>
      <span class="tax-output">${count} / ${total} (${pct}%)</span>
    </div>
    <p class="city-subhint">Cross-save trophies earned across all your cities.</p>
    <details class="achievement-fold"${count > 0 ? ' open' : ''}>
      <summary>View All ${total} Trophies (${count} unlocked)</summary>
      ${groupsHtml}
    </details>`;
}

export function formatAchievementToastText(unlocks: readonly AchievementUnlock[]): string {
  if (unlocks.length === 0) return '';
  const first = ACHIEVEMENT_DEFS.find((d) => d.id === unlocks[0].id);
  if (!first) return '';
  if (unlocks.length === 1) {
    return `${first.icon} Achievement Unlocked: ${first.title} — ${first.description}`;
  }
  return `${first.icon} Achievement Unlocked: ${first.title} (+${unlocks.length - 1} more)`;
}
