/**
 * Pure, DOM-free HTML renderer for City Hall's Tourism, Gateways, Nightlife & Artifact Curation section.
 */
import type { CitySystemsReport } from '../sim/citySystems.ts';
import type { ArtifactTheme, Civilization, Season, TransitLine } from '../types.ts';

function esc(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatArtifactThemeLabel(theme: ArtifactTheme | string): string {
  switch (theme) {
    case 'ancient_solar':
      return 'Ancient Solar';
    case 'sunken_maritime':
      return 'Sunken Maritime';
    case 'arcane_astral':
      return 'Arcane Astral';
    case 'imperial_civic':
      return 'Imperial Civic';
    default:
      return String(theme ?? 'Unknown');
  }
}

export interface CityTourismCurationViewInput {
  chosen: Civilization;
  sys?: CitySystemsReport;
  transitLines: ReadonlyArray<TransitLine>;
  season: Season;
}

export function renderCityTourismCurationHtml(input: CityTourismCurationViewInput): string {
  const { chosen, sys, transitLines, season } = input;
  const tour = chosen.tourism ?? sys?.tourism;
  const arch = chosen.archaeology ?? sys?.archaeology;
  const econ = tour?.economy;
  const gw = tour?.arrivalsByGateway ?? { ferry: 0, grandCentral: 0, highway: 0, airdock: 0, airport: 0, cruise: 0 };
  const activeTourBusLines =
    econ?.activeTourBusLines ?? transitLines.filter((l) => l.civId === chosen.id && l.mode === 'tour_bus').length;
  const activeAirports = econ?.activeAirports ?? 0;
  const activeCruiseShips = econ?.activeCruiseShips ?? 0;
  const transitReachMult = econ?.transitReachMult ?? 1;
  const spendQualityMult = econ?.spendQualityMult ?? 1;
  const seasonalMult = econ?.seasonalMult ?? 1;
  const lodgingCapacity = econ?.lodgingCapacity ?? 0;
  const hotelOccupancyPct = Math.round(econ?.hotelOccupancyPct ?? 0);
  const overnightVisitors = econ?.overnightVisitors ?? 0;
  const dayTripVisitors = econ?.dayTripVisitors ?? Math.max(0, (tour?.visitorsTotal ?? 0) - overnightVisitors);
  const lodgingGold = econ?.lodgingGold ?? 0;
  const sightseeingGold = econ?.sightseeingGold ?? tour?.leisureDistrictGold ?? 0;
  const sightseeingVisitors = econ?.sightseeingVisitors ?? 0;
  const themeParkGold = econ?.themeParkGold ?? chosen.themeParkSynergy?.tourismGoldBonus ?? 0;
  const themeParkVisitors = econ?.themeParkVisitors ?? 0;
  const nightlifeGold = econ?.nightlifeGold ?? tour?.nightlifeGold ?? 0;
  const nightlifeVisitors = econ?.nightlifeVisitors ?? 0;
  const retailTourismGold = econ?.retailTourismGold ?? 0;
  const retailBoostPct = Math.round(econ?.retailBoostPct ?? 0);
  const retailVisitors = econ?.retailVisitors ?? 0;
  const tourBusFareGold = econ?.tourBusFareGold ?? 0;
  const upkeepGold = econ?.infrastructureUpkeepGold ?? 0;
  const grossGold = econ?.grossTourismGold ?? tour?.totalTourismGold ?? 0;
  const netGold = econ?.netTourismGold ?? grossGold - upkeepGold;

  const formatVenueLabel = (st: string): string => {
    switch (st) {
      case 'stadium':
        return '🏟️ Stadium';
      case 'opera_house':
        return '🎼 Opera House';
      case 'arena':
        return '🏟️ Indoor Arena';
      case 'amphitheater':
        return '🎭 Amphitheater';
      case 'zoo':
        return '🦁 City Zoo';
      case 'museum':
        return '🏺 City Museum';
      case 'art_museum':
        return '🖼️ Art Gallery';
      case 'natural_history_museum':
        return '🦖 Nat. History';
      case 'theme_park_gate':
        return '🏰 Theme Park';
      default:
        return `🎪 ${st.replace(/_/g, ' ')}`;
    }
  };
  const formatCurationTitle = (st: 'museum' | 'art_museum' | 'natural_history_museum' | 'cathedral'): string => {
    switch (st) {
      case 'cathedral':
        return '⛪ Cathedral';
      case 'art_museum':
        return '🖼️ Art Gallery';
      case 'natural_history_museum':
        return '🦖 Nat. History Museum';
      default:
        return '🏛️ Museum';
    }
  };
  const formatCurationShort = (st: 'museum' | 'art_museum' | 'natural_history_museum' | 'cathedral'): string => {
    switch (st) {
      case 'cathedral':
        return 'Cathedral';
      case 'art_museum':
        return 'Art Gallery';
      case 'natural_history_museum':
        return 'Nat. History';
      default:
        return 'Museum';
    }
  };

  const surges = tour?.activeEventSurges ?? [];
  const surgeLinesHtml =
    surges.length > 0
      ? surges
          .map((v) => {
            const phaseLabel =
              v.phase === 'post_event_surge' ? 'Post-Event Surge' : v.phase === 'event' ? 'Event Live' : 'Idle';
            return `<div class="insp-k">${formatVenueLabel(v.structure)} (${v.x},${v.y}): <strong>${phaseLabel}</strong> (${v.ticksRemaining}t · +${v.roadSurgeLoad}% road · +${v.transitRidershipBoost} transit)</div>`;
          })
          .join('')
      : '<div class="insp-k">No active event surges right now.</div>';

  const artifacts = arch?.artifacts ?? [];
  const artById = new Map(artifacts.map((a) => [a.id, a]));
  const slots = arch?.slots ?? [];
  const openSlots = slots.filter((s) => s.slottedArtifactIds.length < s.capacity);
  const unslotted = artifacts.filter((a) => !a.slottedAt);

  const slotsHtml =
    slots.length > 0
      ? slots
          .map((s) => {
            const title = formatCurationTitle(s.structure);
            const itemsHtml =
              s.slottedArtifactIds.length > 0
                ? s.slottedArtifactIds
                    .map((id) => {
                      const a = artById.get(id);
                      const label = a ? `${a.name} (${formatArtifactThemeLabel(a.theme)})` : id;
                      return `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:3px;">
                          <span class="insp-k">• ${esc(label)}</span>
                          <button type="button" class="mini-btn" data-curation-unslot="${esc(id)}">Unslot</button>
                        </div>`;
                    })
                    .join('')
                : '<div class="insp-k">Empty — slot uncovered artifacts below.</div>';
            const setLabel =
              s.setBonusActive && s.activeThemeSet
                ? `✨ ${formatArtifactThemeLabel(s.activeThemeSet)} Set Bonus (+${s.tourismBonus} Tour · +${s.loreBonus} Lore · +${s.faithBonus} Faith · +${s.lvBonus} LV)`
                : `Bonus: +${s.tourismBonus} Tour · +${s.loreBonus} Lore · +${s.faithBonus} Faith · +${s.lvBonus} LV`;
            return `<div class="regional-card" style="${s.setBonusActive ? 'border-color:var(--gold);' : ''}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <strong>${title} (${s.x},${s.y})</strong>
                  <span style="display:inline-flex;align-items:center;gap:4px;">
                    <span class="insp-k">${s.slottedArtifactIds.length}/${s.capacity}</span>
                    <button type="button" class="mini-btn" data-curation-focus-x="${s.x}" data-curation-focus-y="${s.y}" title="Focus camera on landmark">🔍</button>
                  </span>
                </div>
                <div class="insp-k">${esc(setLabel)}</div>
                ${itemsHtml}
              </div>`;
          })
          .join('')
      : '<div class="insp-k">Build a City Museum, Art Gallery, Natural History Museum, or Cathedral to exhibit uncovered archaeological relics.</div>';

  const shownUnslotted = unslotted.slice(0, 12);
  const hiddenUnslottedCount = Math.max(0, unslotted.length - shownUnslotted.length);
  const unslottedHtml =
    shownUnslotted.length > 0
      ? shownUnslotted
          .map((a) => {
            const slotBtns =
              openSlots.length > 0
                ? openSlots
                    .map(
                      (s) =>
                        `<button type="button" class="mini-btn" data-curation-slot="${esc(a.id)}" data-slot-x="${s.x}" data-slot-y="${s.y}">Slot in ${esc(formatCurationShort(s.structure))} (${s.x},${s.y})</button>`
                    )
                    .join('')
                : '<span class="insp-k">No open slots</span>';
            return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;">
                <span class="insp-k">🏺 <strong>${esc(a.name)}</strong> (${esc(formatArtifactThemeLabel(a.theme))} · ${a.source === 'tunnel' ? '🚇 Tunnel' : '🏚️ Ruins'})</span>
                <div style="display:flex;gap:4px;flex-wrap:wrap;">${slotBtns}</div>
              </div>`;
          })
          .join('') +
        (hiddenUnslottedCount > 0
          ? `<div class="insp-k" style="margin-top:4px;">…plus ${hiddenUnslottedCount} more relic(s) in Vault (use ✨ Auto-Curate to slot best matches).</div>`
          : '')
      : artifacts.length > 0
        ? '<div class="insp-k">All discovered artifacts are currently exhibited!</div>'
        : '<div class="insp-k">Excavate ancient ruins or bore tunnels to uncover Relics &amp; Artifacts.</div>';

  return `
      <div class="tourism-summary-grid">
        <div class="regional-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <strong>🧳 Multi-Gateway Visitor Arrivals</strong>
            <button type="button" class="mini-btn" data-open-tour-bus-builder="1" title="Draw a sightseeing Tour Bus loop linking gateways, hotels &amp; attractions">🚍 + Tour Bus Loop</button>
          </div>
          <div class="insp-k">Visitors: <strong>${tour?.visitorsTotal ?? 0}</strong> · Cultural Appeal: <strong>${tour?.culturalAppealScore ?? 0}</strong> · Heritage: <strong>×${(tour?.heritageBoostMult ?? 1).toFixed(2)}</strong></div>
          <div class="insp-k" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 10px;">
            <span>✈️ Airports: <strong>${gw.airport ?? 0}</strong>${activeAirports > 0 ? ` (${activeAirports} active)` : ''}</span>
            <span>🛳️ Cruise Ships: <strong>${gw.cruise ?? 0}</strong>${activeCruiseShips > 0 ? ` (${activeCruiseShips} active)` : ''}</span>
            <span>⛴️ Ferries: <strong>${gw.ferry}</strong></span>
            <span>🚉 Rail: <strong>${gw.grandCentral}</strong></span>
            <span>🛣️ Highways: <strong>${gw.highway}</strong></span>
            <span>🎈 Skyport: <strong>${gw.airdock}</strong></span>
            ${gw.nature ? `<span>🌿 Nature reserves: <strong>${gw.nature}</strong></span>` : ''}
          </div>
          <div class="insp-k">
            🚍 <strong>×${transitReachMult.toFixed(2)} Reach</strong> · <strong>${activeTourBusLines}</strong> Tour Bus Loop${activeTourBusLines === 1 ? '' : 's'} · Spend Quality <strong>×${spendQualityMult.toFixed(2)}</strong> · Season <strong>×${seasonalMult.toFixed(2)}</strong>
          </div>
          ${
            tour?.seasonalWave
              ? `<div class="insp-k" style="margin-top:4px;padding-top:4px;border-top:1px solid var(--border-subtle);">
                  <strong>📅 ${esc(tour.seasonalWave.headline)}</strong> · Beach ×${tour.seasonalWave.beachBoardwalkMult.toFixed(2)} · Ski/Alpine ×${tour.seasonalWave.skiAlpineMult.toFixed(2)} · Gondola ×${tour.seasonalWave.gondolaScenicMult.toFixed(2)} · Nature ×${tour.seasonalWave.natureReserveMult.toFixed(2)}${tour.seasonalWave.seasonalOvernightDelta !== 0 ? ` · Overnight ${tour.seasonalWave.seasonalOvernightDelta >= 0 ? '+' : ''}${tour.seasonalWave.seasonalOvernightDelta}` : ''}${tour.seasonalWave.seasonalTransitBoostPct > 0 ? ` · Transit +${tour.seasonalWave.seasonalTransitBoostPct}%` : ''}
                </div>`
              : ''
          }
        </div>
        <div class="regional-card">
          <strong>🏨 Hospitality &amp; Lodging</strong>
          <div class="insp-k">Room Capacity: <strong>${lodgingCapacity}</strong> rooms · Occupancy: <strong>${hotelOccupancyPct}%</strong></div>
          <div class="insp-k">Guests: 🛏️ <strong>${overnightVisitors}</strong> Overnight vs. ☀️ <strong>${dayTripVisitors}</strong> Day-Trippers</div>
          <div class="insp-k">Hotel Room Tax: <strong style="color:#86efac;">+${lodgingGold.toFixed(1)}🪙/t</strong></div>
          <div class="insp-k">${lodgingCapacity === 0 ? 'Build a Grand Hotel (2×2) or Beach Resort to keep visitors overnight and boost dining, retail &amp; nightlife spend.' : hotelOccupancyPct >= 85 ? 'High hotel demand! Add Grand Hotels to capture more overnight visitors.' : 'Hotels are welcoming overnight travelers from your gateways.'}</div>
        </div>
        <div class="regional-card">
          <strong>💰 Tourism &amp; Sightseeing Economy P&amp;L</strong>
          <div class="insp-k">🏛️ Sightseeing &amp; Culture: <strong>+${sightseeingGold.toFixed(1)}🪙/t</strong> · ${sightseeingVisitors} visitors</div>
          <div class="insp-k">🎢 Theme Parks &amp; Resorts: <strong>+${themeParkGold.toFixed(1)}🪙/t</strong> · ${themeParkVisitors} visitors</div>
          <div class="insp-k">🌃 Nightlife &amp; Casinos: <strong>+${nightlifeGold.toFixed(1)}🪙/t</strong> · ${nightlifeVisitors} visitors · crime damping <strong>×${(tour?.crimeNightlifeDamping ?? 1).toFixed(2)}</strong></div>
          <div class="insp-k">🛍️ Retail &amp; Dining Spend: <strong>+${retailTourismGold.toFixed(1)}🪙/t</strong> · <strong>+${retailBoostPct}%</strong> retail lift · ${retailVisitors} shoppers</div>
          <div class="insp-k">🏨 Hotels &amp; Lodging: <strong>+${lodgingGold.toFixed(1)}🪙/t</strong> · 🚍 Tour Bus Passes: <strong>+${tourBusFareGold.toFixed(1)}🪙/t</strong></div>
          <div class="insp-k">🛠️ Gateway &amp; Hub Upkeep: <strong style="color:#fca5a5;">−${upkeepGold.toFixed(1)}🪙/t</strong></div>
          <div class="insp-k" style="margin-top:auto;padding-top:6px;border-top:1px solid var(--border-subtle);">
            Net Tourism Economy Profit: <strong style="color:${netGold >= 0 ? '#86efac' : '#fca5a5'};">${netGold >= 0 ? '+' : ''}${netGold.toFixed(1)}🪙/t</strong> (Gross +${grossGold.toFixed(1)}🪙/t)
          </div>
        </div>
        <div class="regional-card">
          <strong>🌙 Leisure, Nightlife &amp; Event Surges</strong>
          <div class="insp-k">Tourism Revenue: <strong>+${(tour?.totalTourismGold ?? 0).toFixed(1)}🪙/t</strong> (Leisure +${(tour?.leisureDistrictGold ?? 0).toFixed(1)} · Nightlife +${(tour?.nightlifeGold ?? 0).toFixed(1)})</div>
          ${chosen.themeParkSynergy && (chosen.themeParkSynergy.attractionsCount > 0 || chosen.themeParkMiniGame) ? `<div class="insp-k">🎢 Theme Park: <strong>${chosen.themeParkSynergy.attractionsCount > 0 ? `Tier ${chosen.themeParkSynergy.tier} (${esc(chosen.themeParkSynergy.tierLabel)})` : 'Mini-Park Ready'}</strong>${chosen.themeParkMiniGame ? ` · <strong>★${chosen.themeParkMiniGame.stars}</strong> (${chosen.themeParkMiniGame.rating}/100)` : ''} · ×${chosen.themeParkSynergy.attendanceMult.toFixed(2)} attendance${chosen.themeParkSynergy.seasonMult !== undefined && Math.abs(chosen.themeParkSynergy.seasonMult - 1) >= 0.005 ? ` (×${chosen.themeParkSynergy.seasonMult.toFixed(2)} ${esc(season.toLowerCase())})` : ''} (+${chosen.themeParkSynergy.tourismGoldBonus}🪙/t) <button type="button" class="mini-btn" data-open-theme-park-minigame="1">🎨 Studio</button></div>` : `<div class="insp-k">🎢 Mini-Park Studio: <button type="button" class="mini-btn" data-open-theme-park-minigame="1">🎨 Design Mini Theme Park</button></div>`}
          <div class="insp-k">Nightlife: <strong>${tour?.isNightlifeActive ? '🌙 Active' : '☀️ Daytime'}</strong> · Crime/Blight Damping: <strong>×${(tour?.crimeNightlifeDamping ?? 1).toFixed(2)}</strong></div>
          <div class="insp-k">Event Transit Boost: <strong>+${tour?.eventTransitRidershipBoost ?? 0}</strong> riders · Surge Roads: <strong>${tour?.eventSurgeCongestionTiles ?? 0}</strong></div>
          ${surgeLinesHtml}
        </div>
      </div>
      <div class="regional-card" style="margin-top:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong>🏺 Archaeology &amp; Museum/Cathedral Curation (${artifacts.length} Relics · ${arch?.activeSetCount ?? 0} Set Bonus(es))</strong>
          <button type="button" class="mini-btn" data-curation-auto="1" ${unslotted.length > 0 && openSlots.length > 0 ? '' : 'disabled'}>✨ Auto-Curate</button>
        </div>
        <div class="insp-k" style="margin-top:3px;">Active Curation Totals: +${arch?.totalTourismBonus ?? 0} Tourism · +${arch?.totalLoreBonus ?? 0} Lore · +${arch?.totalFaithBonus ?? 0} Faith · Supports City Museum, Art Gallery, Natural History Museum &amp; Cathedral</div>
        <div class="regional-grid" style="margin-top:6px;">${slotsHtml}</div>
        <div style="margin-top:6px;">
          <strong class="insp-k">Discovered Vault (${unslotted.length} unslotted):</strong>
          ${unslottedHtml}
        </div>
      </div>
    `;
}
