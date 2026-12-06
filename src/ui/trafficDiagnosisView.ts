/**
 * HTML for the Traffic Diagnosis card (a pure string builder, so it is testable without a DOM).
 *
 * Sections: a one-line headline, "Why people travel" (one row per trip purpose with distance, time and mode), "Through
 * the day" (the mix of trips in each phase as a stacked bar, the current phase marked) and "Hard spots" (each with who
 * is stuck in it, the likely cause and what to build). Buttons carry data attributes the host wires up:
 *   data-diag-jump="x,y"          centre the camera on the spot
 *   data-diag-lens="purpose"      show only that purpose on the traffic heatmap ("all" resets)
 */
import { TRIP_PURPOSES, TRIP_PURPOSE_DEFS } from '../sim/tripPurposes.ts';
import { causeTitle, type TrafficDiagnosis, type TrafficHotspot } from '../sim/trafficDiagnosis.ts';
import type { TripPurpose } from '../types.ts';

const LEVEL_LABEL: Record<TrafficHotspot['level'], string> = { jam: 'Jammed', heavy: 'Heavy', watch: 'Busiest' };
const FIX_ICON: Record<string, string> = {
  transit: '🚇',
  widen: '↔️',
  bypass: '🛣️',
  garage: '🅿️',
  walkbike: '🚲',
  zoning: '🏘️',
  pricing: '🪙',
};

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** A stacked bar: one coloured segment per purpose, widths from the values (empty segments dropped). */
export function stackedBar(values: Readonly<Record<TripPurpose, number>>, extraClass = ''): string {
  const total = TRIP_PURPOSES.reduce((a, p) => a + values[p], 0);
  if (total <= 0) return `<div class="diag-bar ${extraClass}"></div>`;
  const segs = TRIP_PURPOSES.filter((p) => values[p] > 0)
    .map((p) => {
      const def = TRIP_PURPOSE_DEFS[p];
      const pct = (values[p] / total) * 100;
      return `<span style="width:${pct.toFixed(1)}%;background:${def.color}" title="${esc(def.label)} ${Math.round(pct)}%"></span>`;
    })
    .join('');
  return `<div class="diag-bar ${extraClass}">${segs}</div>`;
}

function modeChips(r: { carSharePct: number; activeSharePct: number; transitSharePct: number }): string {
  return `🚗 ${r.carSharePct}% · 🚶 ${r.activeSharePct}% · 🚇 ${r.transitSharePct}%`;
}

function hotspotHtml(h: TrafficHotspot): string {
  const dom = TRIP_PURPOSE_DEFS[h.dominant];
  const mixLegend = TRIP_PURPOSES.filter((p) => h.mix[p] >= 5)
    .map((p) => `${TRIP_PURPOSE_DEFS[p].icon} ${h.mix[p]}%`)
    .join(' · ');
  const fixes = h.fixes.map((f) => `<li>${FIX_ICON[f.kind] ?? '🔧'} ${esc(f.text)}</li>`).join('');
  const transit = h.transitNearby ? '' : ' · no transit nearby';
  return `<div class="diag-spot diag-${h.level}">
    <div class="diag-spot-head">
      <span class="diag-level">${LEVEL_LABEL[h.level]}</span>
      <strong>${esc(causeTitle(h.cause))}</strong>
      <button type="button" class="mini-btn" data-diag-jump="${h.x},${h.y}" title="Centre the map on this spot">(${h.x},${h.y})</button>
      <button type="button" class="mini-btn" data-diag-lens="${h.dominant}" title="Show only ${esc(dom.label.toLowerCase())} traffic on the heatmap">${dom.icon} only</button>
    </div>
    <div class="insp-k">${Math.round(h.vcRatio * 100)}% of capacity · +${h.delaySec}s a car · ${h.tiles} tile${h.tiles === 1 ? '' : 's'} · ${esc(h.roadKind)}${transit}</div>
    ${stackedBar(h.mix, 'diag-bar-sm')}
    <div class="insp-k">${mixLegend}</div>
    <ul class="diag-fixes">${fixes}</ul>
  </div>`;
}

export function renderTrafficDiagnosis(d: TrafficDiagnosis): string {
  if (d.empty) return `<p class="insp-k">${esc(d.headline)}</p>`;
  const purposeRows = d.purposes
    .map((r) => {
      const def = TRIP_PURPOSE_DEFS[r.purpose];
      const live = r.intensity >= 0.5 ? ' diag-live' : '';
      return `<div class="diag-row${live}">
        <span class="diag-dot" style="background:${r.color}"></span>
        <div class="diag-row-main">
          <div><strong>${r.icon} ${esc(r.label)}</strong> <span class="insp-k">${r.dailyTrips} trips/day · ${r.tripSharePct}%</span></div>
          <div class="insp-k">${esc(def.plain)} · avg ${r.avgDistTiles} tiles, ${r.avgMin} min · ${modeChips(r)}</div>
        </div>
        <button type="button" class="mini-btn" data-diag-lens="${r.purpose}" title="Show only ${esc(r.label.toLowerCase())} on the traffic heatmap">Map</button>
      </div>`;
    })
    .join('');
  const profileRows = d.profile
    .map((ph) => {
      const cur = ph.phase === d.phase ? ' diag-now' : '';
      return `<div class="diag-phase${cur}"><span class="diag-phase-label">${esc(ph.label)}${ph.phase === d.phase ? ' ◀' : ''}</span>${stackedBar(ph.trips)}<span class="insp-k diag-phase-n">${ph.total}</span></div>`;
    })
    .join('');
  const legend = TRIP_PURPOSES.map((p) => `<span><i style="background:${TRIP_PURPOSE_DEFS[p].color}"></i>${TRIP_PURPOSE_DEFS[p].label}</span>`).join('');
  const spots =
    d.hotspots.length > 0
      ? d.hotspots.map(hotspotHtml).join('')
      : '<p class="insp-k">No hard spots right now. Scrub the time of day to check the rush hours.</p>';
  return `<p class="diag-headline">${esc(d.headline)}</p>
    <div class="diag-section"><h3>Why people travel</h3>${purposeRows}
      <div class="insp-k">Short trips (under 8 tiles) <strong>${d.shortTripSharePct}%</strong> · long trips <strong>${d.longTripSharePct}%</strong></div>
    </div>
    <div class="diag-section"><h3>Through the day <span class="insp-k">trips on the road</span></h3>${profileRows}<div class="diag-legend">${legend}</div></div>
    <div class="diag-section"><h3>Hard spots</h3>${spots}</div>`;
}

export const DIAG_CSS = `
#ux-traffic-diag .diag-headline{margin:0 0 6px;font-size:12px;color:var(--text-main)}
#ux-traffic-diag .diag-section{margin-top:8px}
#ux-traffic-diag .diag-section h3{margin:0 0 4px;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:var(--gold)}
#ux-traffic-diag .diag-row{display:flex;align-items:flex-start;gap:6px;padding:3px 0;opacity:.7}
#ux-traffic-diag .diag-row.diag-live{opacity:1}
#ux-traffic-diag .diag-row-main{flex:1;min-width:0}
#ux-traffic-diag .diag-dot{width:8px;height:8px;border-radius:50%;margin-top:5px;flex:none}
#ux-traffic-diag .diag-bar{display:flex;height:9px;border-radius:999px;overflow:hidden;background:rgba(255,255,255,.07);flex:1}
#ux-traffic-diag .diag-bar span{display:block;height:100%}
#ux-traffic-diag .diag-bar-sm{height:6px;margin:3px 0}
#ux-traffic-diag .diag-phase{display:flex;align-items:center;gap:6px;margin:2px 0;opacity:.75}
#ux-traffic-diag .diag-phase.diag-now{opacity:1}
#ux-traffic-diag .diag-phase-label{width:84px;font-size:11px;color:var(--text-muted);flex:none}
#ux-traffic-diag .diag-phase.diag-now .diag-phase-label{color:var(--text-main)}
#ux-traffic-diag .diag-phase-n{width:34px;text-align:right;font-variant-numeric:tabular-nums}
#ux-traffic-diag .diag-legend{display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:3px;font-size:10px;color:var(--text-muted)}
#ux-traffic-diag .diag-legend i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:3px}
#ux-traffic-diag .diag-spot{margin:6px 0;padding:6px 8px;border-radius:8px;border:1px solid var(--border-subtle);background:rgba(255,255,255,.03)}
#ux-traffic-diag .diag-spot.diag-jam{border-color:#ef4444}
#ux-traffic-diag .diag-spot.diag-heavy{border-color:#eab308}
#ux-traffic-diag .diag-spot-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
#ux-traffic-diag .diag-level{font-size:10px;padding:1px 6px;border-radius:999px;background:rgba(255,255,255,.1)}
#ux-traffic-diag .diag-jam .diag-level{background:#ef4444;color:#fff}
#ux-traffic-diag .diag-heavy .diag-level{background:#eab308;color:#111}
#ux-traffic-diag .diag-fixes{margin:4px 0 0;padding-left:0;list-style:none;font-size:11px;color:var(--text-muted)}
#ux-traffic-diag .diag-fixes li{margin:2px 0}
#ux-traffic-diag .ux-lens{display:flex;flex-wrap:wrap;gap:3px;margin:2px 0 8px}
#ux-traffic-diag .ux-lens[hidden]{display:none}
#ux-traffic-diag .ux-lens button{font-size:11px;padding:2px 6px}
#ux-traffic-diag .ux-lens-title{width:100%;font-size:10px;letter-spacing:.04em;text-transform:uppercase;color:var(--gold)}
#ux-traffic-diag .ux-lens-peak{display:flex;align-items:center;gap:4px;font-size:10px;color:var(--text-muted);width:100%}
`;
