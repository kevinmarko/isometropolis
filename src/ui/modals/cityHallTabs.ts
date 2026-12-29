/**
 * Extracted City Hall tab renderers and history chart renderer from modals.ts.
 */
import { gridStorageBarHtml } from '../modals.ts';
import { CitySystemsReport } from '../../sim/citySystems.ts';
import { CONFIDENCE_CONCESSION_DEFS, MANDATE_PERK_DEFS, MANDATE_PERK_ORDER, challengerStandDownHint, evaluateMayorApproval } from '../../sim/mayor.ts';
import { mayorElectionCardHtml, pledgeLineHtml } from '../electionNotices.ts';
import { climateCauseLines, getSeaLevelSurgeProfile, stepSeaLevelTick } from '../../sim/seaLevel.ts';
import {
  GRID_PRIORITY_DEFS,
  GRID_PRIORITY_ORDER,
  evaluateUtilityPeakCrises,
  formatGridStatusLabel,
  formatWaterStatusLabel,
} from '../../sim/gridCrises.ts';
import { STRUCTURE_DEFS } from '../../sim/constants.ts';
import { BUSINESS_DEAL_DEFS, BUSINESS_DEAL_ORDER, computeActiveDealsEffects } from '../../sim/deals.ts';
import { FACTION_DEFS, FACTION_ORDER, createInitialFactions, formatFactionStatusLabel } from '../../sim/factions.ts';
import { canIssueDisasterReliefBond, getTotalBondDebt } from '../../sim/finance.ts';
import {
  RELIEF_CONFIG,
  activeReliefSitesForCiv,
  getRestorableDisasterLosses,
} from '../../sim/disasterRecovery.ts';
import {
  EMERGENCY_MODE_DEFS,
  EMERGENCY_MODE_ORDER,
  evaluateHazardResilience,
} from '../../sim/disasters.ts';
import { DISASTER_DEFS, hurricaneExposure, hurricaneExposureText } from '../../sim/telegraphedDisasters.ts';
import { ACHIEVEMENT_STORAGE_KEY, parseStoredAchievements } from '../../sim/achievements.ts';
import { renderAchievementsSection } from '../achievementsView.ts';
import { type HoverValues } from '../historyChartMath.ts';
import { renderCityWorkforceHtml } from '../cityHallOverviewView.ts';
import { renderCityTourismCurationHtml } from '../cityHallTourismView.ts';
import { buildCityHistoryChartView } from '../cityHallHistoryView.ts';
import { WorldState } from '../../sim/engine.ts';
import { getNightModifiers, getSeasonalModifiers } from '../../sim/seasons.ts';
import { evaluateSpatialSupplyChain } from '../../sim/supplyChain.ts';
import { renderSupplyChain } from '../supplyChainView.ts';
import { renderEvents } from '../eventsView.ts';
import { renderHappiness } from '../happinessView.ts';
import { renderMilestonesSection } from '../milestonesView.ts';
import { getMilestoneProgress } from '../../sim/milestones.ts';
import { computeHappiness } from '../../sim/happiness.ts';
import { HistorySample } from '../../types.ts';
import { buildAnnualGazetteReport, renderAnnualGazetteCardHtml } from '../../sim/annualGazette.ts';

export interface CityHallTabsHost {
  cityDialog: HTMLDialogElement;
  cityWorkforceBody: HTMLElement | null;
  cityTourismBody: HTMLElement | null;
  progPower: HTMLProgressElement;
  cityHistorySvg: SVGSVGElement;
  cityHistoryCaption: HTMLElement;
  cityHistoryTbody: HTMLElement;
  boundCurationContainers: WeakSet<object>;
  handleCurationClick: (e: Event) => boolean;
  visibleHistorySeries: Set<string>;
  lastHistorySamples: HistorySample[];
  historySvgKey: string;
  historyHover: {
    fallback: HoverValues;
    series: Map<string, { vals: number[]; max: number }>;
    cursor: SVGGElement | null;
    line: SVGLineElement | null;
    dots: Map<string, SVGCircleElement>;
    idx: number;
    baseCaption: string;
  } | null;
}

function esc(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * The city power panel's battery bar: how much energy the grid's battery parks hold. Empty text when the city has no
 * finished battery park, so the panel stays as it was. Pure; the caller puts the markup in the panel.
 */

export function renderCityWorkforceSectionImpl(
  host: CityHallTabsHost,
    state: WorldState,
    chosen = state.getChosenCiv(),
    sys?: CitySystemsReport
  ): void {
    let body = (host.cityWorkforceBody ?? document.getElementById('city-workforce-body')) as HTMLElement | null;
    if (!body && typeof document.createElement === 'function') {
      const section = document.createElement('section');
      section.id = 'city-workforce-section';
      section.className = 'modal-section';
      if (section.dataset) section.dataset.citySectionTab = 'economy';
      const inner = document.createElement('div');
      inner.id = 'city-workforce-body';
      if (typeof section.appendChild === 'function') {
        section.appendChild(inner);
        body = inner;
      } else {
        section.id = 'city-workforce-body';
        body = section;
      }
      const gridSection = document.getElementById('city-grid-priority-section');
      const transitSection = document.getElementById('city-transit-section');
      if (gridSection?.parentElement) {
        gridSection.parentElement.insertBefore(section, gridSection);
      } else if (transitSection?.parentElement) {
        transitSection.parentElement.insertBefore(section, transitSection);
      } else {
        const dlgBody =
          typeof host.cityDialog?.querySelector === 'function'
            ? host.cityDialog.querySelector('.dialog-body')
            : null;
        (dlgBody ?? host.cityDialog)?.appendChild?.(section);
      }
    }
    if (!body) return;
    host.cityWorkforceBody = body;
    body.innerHTML = renderCityWorkforceHtml(chosen, sys);
  }

export function renderCityTourismCurationSectionImpl(
  host: CityHallTabsHost,
    state: WorldState,
    chosen = state.getChosenCiv(),
    sys?: CitySystemsReport
  ): void {
    let body = (host.cityTourismBody ?? document.getElementById('city-tourism-curation-body')) as HTMLElement | null;
    if (!body && typeof document.createElement === 'function') {
      const section = document.createElement('section');
      section.id = 'city-tourism-curation-section';
      section.className = 'modal-section';
      if (section.dataset) section.dataset.citySectionTab = 'economy';
      const inner = document.createElement('div');
      inner.id = 'city-tourism-curation-body';
      if (typeof section.appendChild === 'function') {
        section.appendChild(inner);
        body = inner;
      } else {
        section.id = 'city-tourism-curation-body';
        body = section;
      }
      const transitSection = document.getElementById('city-transit-section');
      if (transitSection?.parentElement) {
        transitSection.parentElement.insertBefore(section, transitSection);
      } else {
        const dlgBody =
          typeof host.cityDialog?.querySelector === 'function'
            ? host.cityDialog.querySelector('.dialog-body')
            : null;
        (dlgBody ?? host.cityDialog)?.appendChild?.(section);
      }
    }
    if (!body) return;
    host.cityTourismBody = body;
    if (!host.boundCurationContainers.has(body) && typeof body.addEventListener === 'function') {
      body.addEventListener('click', host.handleCurationClick);
      host.boundCurationContainers.add(body);
    }
    body.innerHTML = renderCityTourismCurationHtml({
      chosen,
      sys,
      transitLines: state.transitLines,
      season: state.season,
    });
  }

export function renderGridPrioritySectionImpl(
  host: CityHallTabsHost,
    state: WorldState,
    chosen = state.getChosenCiv(),
    sys?: CitySystemsReport
  ): void {
    let section = document.getElementById('city-grid-priority-section') as HTMLElement | null;
    if (!section && typeof document.createElement === 'function') {
      section = document.createElement('section');
      section.id = 'city-grid-priority-section';
      section.className = 'modal-section';
      if (section.dataset) section.dataset.citySectionTab = 'transit';
      const metersEl =
        typeof host.progPower?.closest === 'function'
          ? host.progPower.closest('.city-meters-grid')
          : null;
      const metersSection =
        metersEl && typeof metersEl.closest === 'function' ? metersEl.closest('section') : null;
      const transitSection = document.getElementById('city-transit-section');
      if (metersSection?.parentElement) {
        metersSection.parentElement.insertBefore(section, metersSection.nextSibling);
      } else if (transitSection?.parentElement) {
        transitSection.parentElement.insertBefore(section, transitSection);
      } else {
        const dlgBody =
          typeof host.cityDialog.querySelector === 'function'
            ? host.cityDialog.querySelector('.dialog-body')
            : null;
        dlgBody?.appendChild(section);
      }
    }
    if (!section) return;

    const seasonMods = getSeasonalModifiers(state.season);
    const nightMods = getNightModifiers(state.dayTime);
    const peak =
      chosen.utilityPeakReport ??
      evaluateUtilityPeakCrises(state, chosen, {
        basePowerCapacity: sys?.powerCapacity ?? 0,
        powerDemand: sys?.powerDemand ?? 1,
        powerPlants: (sys?.powerCapacity ?? 0) > 0 ? 1 : 0,
        powerStageActive: sys?.powerStageActive ?? (chosen.era >= 2 && chosen.population >= 40),
        buildingsTotal: Math.max(1, chosen.cities.length),
      });

    const statusLabel = formatGridStatusLabel(peak.gridStatus);
    const statusColor =
      peak.gridStatus === 'nominal'
        ? '#4ade80'
        : peak.gridStatus === 'peaking_strain'
          ? '#fbbf24'
          : peak.gridStatus === 'rolling_brownouts'
            ? '#fb923c'
            : '#f87171';
    const waterLabel = formatWaterStatusLabel(peak.waterStatus);
    const waterColor =
      peak.waterStatus === 'pressurized'
        ? '#38bdf8'
        : peak.waterStatus === 'summer_drawdown'
          ? '#fbbf24'
          : '#f87171';
    const dayPhaseWord = nightMods.isNight
      ? 'Night'
      : nightMods.nightFactor > 0
        ? 'Dusk/Dawn'
        : 'Day';
    const curDef = GRID_PRIORITY_DEFS[peak.priorityMode];
    const modeBtnsHtml = GRID_PRIORITY_ORDER.map((mode) => {
      const def = GRID_PRIORITY_DEFS[mode];
      const active = mode === peak.priorityMode;
      return `<button type="button" class="${active ? 'primary-btn' : 'mini-btn'}" data-grid-priority="${mode}" aria-pressed="${active ? 'true' : 'false'}" title="${esc(def.summary)}">${esc(def.label)}</button>`;
    }).join('');

    section.innerHTML = `
      <div class="slider-header">
        <h3>⚡ Peak-Load Grid &amp; Seasonal Pressure</h3>
        <span class="tax-output" style="color:${statusColor};">${esc(statusLabel)} · ${peak.powerLoadPct}% Load</span>
      </div>
      <div class="regional-card" style="margin-top:6px;">
        <div class="insp-k">
          Grid Status: <strong style="color:${statusColor};">${esc(statusLabel)}</strong> (${(sys?.powerDemand ?? 0).toFixed(1)} / ${peak.effectivePowerCap.toFixed(1)} MW${peak.brownoutBuildingCount > 0 ? ` · ${peak.brownoutBuildingCount} brownouts` : ''}) · Multipliers: <strong>${esc(state.season)} ×${seasonMods.powerDemandMult.toFixed(2)} · ${dayPhaseWord} ×${nightMods.powerDemandMult.toFixed(2)}</strong>
        </div>
        <div class="insp-k" style="margin-top:4px;">
          Substation Buffer: <strong>+${peak.substationBufferBonusPct}%</strong> (${peak.substationCount} relay${peak.substationCount === 1 ? '' : 's'}) · Water Pressure: <strong style="color:${waterColor};">${esc(waterLabel)}</strong>${peak.lowPressureBuildingCount > 0 ? ` (${peak.lowPressureBuildingCount} bldgs · Water ×${seasonMods.waterDemandMult.toFixed(2)})` : ` (Water ×${seasonMods.waterDemandMult.toFixed(2)})`} · Peaking Fuel: <strong>${peak.peakingFuelCostGold > 0 ? `-${peak.peakingFuelCostGold}🪙/t` : '0🪙/t'}</strong>
        </div>
        <div class="insp-k" style="margin-top:4px;">
          Active Policy: <strong>${esc(curDef.label)}</strong> — Ind Output <strong>${Math.round(peak.industrialOutputMult * 100)}%</strong> · Res Health <strong>${peak.residentialHealthDelta >= 0 ? `+${peak.residentialHealthDelta}` : `${peak.residentialHealthDelta}`}</strong> · ${esc(curDef.summary)}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">${modeBtnsHtml}</div>
      </div>
      ${gridStorageBarHtml(state, chosen)}
      ${(() => {
        const haz = chosen.hazardReport ?? evaluateHazardResilience(state, chosen);
        const emDef = EMERGENCY_MODE_DEFS[haz.emergencyMode];
        const emBtns = EMERGENCY_MODE_ORDER.map((em) => {
          const d = EMERGENCY_MODE_DEFS[em];
          const isAct = em === haz.emergencyMode;
          return `<button type="button" class="${isAct ? 'primary-btn' : 'mini-btn'}" data-emergency-mode="${em}" aria-pressed="${isAct ? 'true' : 'false'}" title="${esc(d.summary)}">${esc(d.shortLabel)}</button>`;
        }).join('');
        return `<div class="regional-card" style="margin-top:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong>🌊 Flood Resilience &amp; Emergency Dispatch</strong>
            <span class="insp-k">Flood Shield: <strong>${haz.floodResiliencePct}%</strong> (${haz.seawallProtectedTiles}/${haz.vulnerableLowlandTiles} shore) · Epidemic Risk: <strong>${haz.epidemicRiskPct}%</strong>${haz.substationOutageTicks > 0 ? ` · ⚠️ Fire Outage ${haz.substationOutageTicks}t` : ''}</span>
          </div>
          <div class="insp-k" style="margin-top:4px;">
            Active Dispatch: <strong>${esc(emDef.label)}</strong> (${haz.mobilizationUpkeepGold > 0 ? `-${haz.mobilizationUpkeepGold}🪙/t` : '0🪙/t'}) — ${esc(emDef.summary)}
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">${emBtns}</div>
        </div>
        ${(() => {
          const restorable = getRestorableDisasterLosses(state, chosen.id);
          const reliefs = activeReliefSitesForCiv(state, chosen.id);
          const canReliefBond = canIssueDisasterReliefBond(state, chosen);
          if (restorable.length === 0 && reliefs.length === 0 && !canReliefBond) return '';
          const reliefRows = reliefs
            .map(
              (r) =>
                `<div class="insp-k" style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:3px;"><span>${r.kind === 'field_hospital' ? '🏥 Field Hospital' : '⛺ Temporary Shelter'} (${r.x},${r.y}) · ${r.ticksRemaining}t left</span><button type="button" class="mini-btn" data-relief-standdown="${r.id}">Stand Down</button></div>`
            )
            .join('');
          return `<div class="regional-card" style="margin-top:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>🛠️ Post-Disaster Recovery</strong>
              <span class="insp-k">${restorable.length} damaged tile${restorable.length === 1 ? '' : 's'} · ${reliefs.length} active relief site${reliefs.length === 1 ? '' : 's'}</span>
            </div>
            ${(() => {
              const ev = chosen.evacuationReport;
              const evOn = Boolean(chosen.evacuationActive && state.crisisSettings?.enabled !== false && state.crisisSettings?.disasters !== false);
              return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px;padding-bottom:6px;border-bottom:1px solid var(--border-subtle);">
                <span class="insp-k">🛡️ Shelters: <strong>${(ev?.shelterBeds ?? 0).toLocaleString()}</strong> beds (${ev?.shelterCoveragePct ?? 0}% pop) · 📡 ${ev?.radarCount ?? 0} radar · 🛟 ${ev?.buoyCount ?? 0} buoy (+${ev?.warningBonusTicks ?? 0}t warning)</span>
                <button type="button" class="${evOn ? 'primary-btn' : 'mini-btn'}" data-evacuate-toggle="1">${evOn ? '✅ All Clear' : '🚨 Evacuate City'}</button>
              </div>`;
            })()}
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
              ${restorable.length > 0 ? `<button type="button" class="primary-btn" data-recovery-action="stage-rebuild">🏗️ Rebuild Damaged Area (${restorable.length})</button>` : ''}
              ${canReliefBond ? `<button type="button" class="mini-btn" data-recovery-action="relief-bond">💸 Relief Bond (+600🪙 · 2%)</button>` : ''}
              <button type="button" class="mini-btn" data-recovery-action="deploy-shelter">⛺ Temp Shelter (${RELIEF_CONFIG.temp_shelter.deployCostGold}🪙)</button>
              <button type="button" class="mini-btn" data-recovery-action="deploy-field-hospital">🏥 Field Hospital (${RELIEF_CONFIG.field_hospital.deployCostGold}🪙)</button>
            </div>
            ${reliefRows}
          </div>`;
        })()}
        ${(() => {
          const dis = state.activeDisaster;
          if (!dis || dis.targetCivId !== chosen.id) {
            return `<div class="insp-k" style="margin-top:6px;">🌦️ Weather &amp; Hazard Forecast: Clear — major storms and extremes are forecast before they hit, with response options.</div>`;
          }
          const dDef = DISASTER_DEFS[dis.kind];
          const stageLabel =
            dis.stage === 'warning'
              ? `⚠️ Early Warning (${dis.ticksRemainingInStage}t until impact)`
              : dis.stage === 'impact'
                ? `🚨 Active Impact (${dis.ticksRemainingInStage}t left)`
                : `🛠️ Recovery (${dis.ticksRemainingInStage}t left)`;
          const priorCost = dis.responseCostGold ?? 0;
          const choiceBtns = dDef.choices
            .map((ch) => {
              const selected = dis.chosenResponse === ch.id;
              const netCost = Math.max(0, ch.costGold - priorCost);
              const disabled = dis.stage !== 'warning' || (netCost > chosen.gold && !state.infiniteMana && !selected);
              return `<button type="button" class="${selected ? 'primary-btn' : 'mini-btn'}" data-disaster-choice="${ch.id}" ${disabled ? 'disabled' : ''} title="${esc(ch.proSummary)} | ${esc(ch.conSummary)}">${esc(ch.label)}${ch.costGold > 0 ? ` (${ch.costGold}🪙)` : ' (Free)'}</button>`;
            })
            .join('');
          const chosenOpt = dDef.choices.find((c) => c.id === dis.chosenResponse);
          const surgeInfo = dis.kind === 'hurricane' ? getSeaLevelSurgeProfile(state.seaLevelCm ?? 0) : null;
          return `<div class="regional-card" style="margin-top:8px;border-color:${dis.stage === 'impact' ? '#f87171' : '#fbbf24'};">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>${dDef.icon} ${esc(dDef.title)} · ${esc(stageLabel)}</strong>
              <span class="insp-k">Center: (${dis.center.x}, ${dis.center.y})${surgeInfo && surgeInfo.surgeMult > 1 ? ` · 🌊 ${esc(surgeInfo.label)}` : ''}</span>
            </div>
            <div class="insp-k" style="margin-top:4px;">${esc(dis.summary ?? dDef.warningHeadline)}</div>
            ${dis.kind === 'hurricane' && dis.stage !== 'recovery' ? `<div class="insp-k" style="margin-top:4px;">🏘️ ${esc(hurricaneExposureText(hurricaneExposure(state, dis)))}</div>` : ''}
            ${
              chosenOpt
                ? `<div class="insp-k" style="margin-top:4px;">Active Plan: <strong>${esc(chosenOpt.label)}</strong> · ✅ ${esc(chosenOpt.proSummary)} · ⚠️ ${esc(chosenOpt.conSummary)}</div>`
                : `<div class="insp-k" style="margin-top:4px;">Select a pre-impact response before landfall (${dis.ticksRemainingInStage}t):</div>`
            }
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">${choiceBtns}</div>
          </div>`;
        })()}`;
      })()}
    `;
  }

export function formatCharterBuffSummaryImpl(
  _host: CityHallTabsHost,buff: {
    goldMult?: number;
    transitBoost?: number;
    pollDelta?: number;
    faithMult?: number;
    healthBonus?: number;
  }): string {
    const parts: string[] = [];
    if (buff.goldMult !== undefined && buff.goldMult !== 1) {
      const pct = Math.round((buff.goldMult - 1) * 100);
      parts.push(`${pct >= 0 ? '+' : ''}${pct}% Gold`);
    }
    if (buff.transitBoost !== undefined && buff.transitBoost !== 0) {
      parts.push(`${buff.transitBoost >= 0 ? '+' : ''}${buff.transitBoost}% Transit`);
    }
    if (buff.pollDelta !== undefined && buff.pollDelta !== 0) {
      parts.push(`${buff.pollDelta >= 0 ? '+' : ''}${buff.pollDelta} Smog`);
    }
    if (buff.faithMult !== undefined && buff.faithMult !== 1) {
      const pct = Math.round((buff.faithMult - 1) * 100);
      parts.push(`${pct >= 0 ? '+' : ''}${pct}% Faith`);
    }
    if (buff.healthBonus !== undefined && buff.healthBonus !== 0) {
      parts.push(`${buff.healthBonus >= 0 ? '+' : ''}${buff.healthBonus} Health`);
    }
    return parts.join(' · ') || 'Civic decree';
  }

export function buildFactionStandingsGridHtmlImpl(
  _host: CityHallTabsHost,state: WorldState, buttonAttr: string): string {
    const chosen = state.getChosenCiv();
    const factions = chosen.factions ?? createInitialFactions();
    return `<div class="city-meters-grid" style="margin-top:6px;">
      ${FACTION_ORDER.map((fid) => {
        const def = FACTION_DEFS[fid];
        const st = factions[fid] ?? createInitialFactions()[fid];
        const statusColor =
          st.status === 'exalted'
            ? '#fde047'
            : st.status === 'pleased'
              ? '#4ade80'
              : st.status === 'neutral'
                ? '#94a3b8'
                : st.status === 'angry'
                  ? '#fb923c'
                  : '#f87171';
        const barFill =
          st.status === 'exalted'
            ? 'linear-gradient(90deg, #22c55e, #fde047)'
            : st.status === 'pleased'
              ? 'linear-gradient(90deg, #38bdf8, #4ade80)'
              : st.status === 'neutral'
                ? 'linear-gradient(90deg, #64748b, #38bdf8)'
                : 'linear-gradient(90deg, #f97316, #ef4444)';
        const trendStr = st.trend > 0 ? `+${st.trend}` : st.trend < 0 ? `${st.trend}` : '±0';
        const activeModLine =
          st.status === 'exalted'
            ? `<span style="color:#fde047;font-weight:700;">★ Active Perk: ${esc(def.exaltedPerkSummary)}</span>`
            : st.status === 'revolt'
              ? `<span style="color:#fca5a5;font-weight:700;">⚠️ Revolt Penalty: ${esc(def.revoltPenaltySummary)}</span>`
              : `<span>Exalted (83+): ${esc(def.exaltedPerkSummary)} · Revolt (&lt;25): ${esc(def.revoltPenaltySummary)}</span>`;
        return `<div class="meter-card" data-faction-card="${fid}" style="border-color:${st.status === 'revolt' ? '#ef4444' : st.status === 'exalted' ? '#eab308' : 'var(--border-subtle)'};">
          <div class="meter-head">
            <strong>${def.icon} ${esc(def.name)}</strong>
            <span class="meter-val" style="color:${statusColor};">${formatFactionStatusLabel(st.status)} · ${st.approval}/100 (${trendStr})</span>
          </div>
          <progress class="sys-progress" max="100" value="${st.approval}" style="--progress-bar-fill: ${barFill}"></progress>
          <div class="city-subhint" style="margin-top:4px;">${activeModLine}</div>
          <div class="city-subhint">${esc(st.driverSummary)}</div>
          <div style="margin-top:6px;display:flex;justify-content:flex-end;">
            <button type="button" class="mini-btn" ${buttonAttr}="${fid}">🤝 Lobby · ${esc(def.lobbyLabel)}</button>
          </div>
        </div>`;
      }).join('')}
    </div>`;
  }

  /** Annual Isometropolis Gazette city recap card at the top of City Hall Overview. */
export function renderCityAnnualGazetteSectionImpl(
  _host: CityHallTabsHost,state: WorldState, chosen = state.getChosenCiv()): void {
    const section = document.getElementById('city-annual-gazette-section');
    if (!section) return;
    section.innerHTML = renderAnnualGazetteCardHtml(buildAnnualGazetteReport(state, chosen));
    section.hidden = false;
  }

  /** City milestones: what has been earned, and how close the open ones are. */
export function renderCityMilestonesSectionImpl(
  _host: CityHallTabsHost,state: WorldState, chosen = state.getChosenCiv()): void {
    const section = document.getElementById('city-milestones-section');
    if (!section) return;
    const moreOpen = Boolean(section.querySelector?.('details.milestone-more[open]'));
    const html = renderMilestonesSection(getMilestoneProgress(state, chosen), moreOpen);
    section.innerHTML = html;
    section.hidden = html === '';
  }

export function renderCityMayorClimateSectionImpl(
  _host: CityHallTabsHost,
    state: WorldState,
    chosen: ReturnType<WorldState['getChosenCiv']>
  ): void {
    const section = document.getElementById('city-mayor-climate-section');
    if (!section || !chosen) return;
    const mayor = chosen.mayorReport ?? evaluateMayorApproval(state, chosen, [], false);
    const sea = state.seaLevelReport ?? stepSeaLevelTick(state, false);
    section.hidden = false;

    const perkShort = mayor.mandatePerk ? MANDATE_PERK_DEFS[mayor.mandatePerk].shortLabel : '+10% tax';
    const termLabel =
      mayor.termStatus === 'mandate'
        ? `Mandate (${perkShort})`
        : mayor.termStatus === 'probation'
          ? 'Probation (-5% tax)'
          : 'Serving';
    const statueBtnHtml =
      mayor.statueUnlocked || state.infiniteMana
        ? `<button type="button" class="mini-btn" data-suggest-tool="civ_mayors_statue" style="margin-top:4px;">🗽 Build Mayor's Statue</button>`
        : '';
    const voteCd = chosen.confidenceVoteCooldown ?? 0;
    const voteBtnHtml =
      mayor.termStatus === 'probation'
        ? `<div style="margin-top:6px;display:flex;flex-direction:column;gap:4px;">
            <div class="city-subhint">Coalition Confidence Vote${voteCd > 0 ? ` (Cooldown: ${voteCd} ticks)` : ' (50% threshold to restore Mandate)'}:</div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;">
              ${FACTION_ORDER.map((fid) => {
                const cdef = CONFIDENCE_CONCESSION_DEFS[fid];
                const fdef = FACTION_DEFS[fid];
                const pApp = chosen.factions?.[fid]?.approval ?? 62;
                const cBoost = pApp >= 70 ? 12 : pApp >= 55 ? 8 : 4;
                const cDrag = mayor.challenger ? Math.round(mayor.challenger.strength * 0.4) : 0;
                const estVote = Math.max(5, Math.min(98, Math.round(mayor.approval + cBoost - cDrag)));
                return `<button type="button" class="mini-btn" data-mayor-action="confidence-vote" data-mayor-concession="${fid}" ${voteCd > 0 ? 'disabled' : ''} title="${esc(cdef.summary)}">${fdef.icon} ${esc(cdef.label)} (~${estVote}%)</button>`;
              }).join('')}
            </div>
          </div>`
        : '';
    const charterLocked = (chosen.mayorMandatePerkLockedUntilYear ?? 0) > state.paceYear;
    const mandatePerkHtml =
      mayor.termStatus === 'mandate'
        ? `<div style="margin-top:6px;display:flex;flex-direction:column;gap:4px;">
            <div class="city-subhint">Mandate Perk${charterLocked ? ' (60🪙 charter revision fee mid-term)' : ''}:</div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;">
              ${MANDATE_PERK_ORDER.map((pid) => {
                const pdef = MANDATE_PERK_DEFS[pid];
                const active = (mayor.mandatePerk ?? 'tax_dividend') === pid;
                const revCost = charterLocked && !active ? ' · 60🪙' : '';
                return `<button type="button" class="mini-btn${active ? ' active' : ''}" data-mayor-action="select-perk" data-mayor-perk="${pid}" title="${esc(pdef.summary)}${charterLocked && !active ? ' (Mid-term revision costs 60🪙)' : ''}"${active ? ' aria-pressed="true"' : ''}>${esc(pdef.label)} (${esc(pdef.shortLabel)}${revCost})</button>`;
              }).join('')}
            </div>
          </div>`
        : '';
    const concessionNotes: string[] = [];
    if (chosen.concessionTaxCap && chosen.concessionTaxCap.remainingTicks > 0) {
      concessionNotes.push(`🤝 Tax cap ≤${chosen.concessionTaxCap.maxRate}% (${chosen.concessionTaxCap.remainingTicks}t)`);
    }
    if ((chosen.concessionCleanAirLockTicks ?? 0) > 0) {
      concessionNotes.push(`🌿 Clean Air locked (${chosen.concessionCleanAirLockTicks}t)`);
    }
    const concessionHtml =
      concessionNotes.length > 0
        ? `<div class="city-subhint" style="color:#fbbf24;">Active Coalition Concessions: ${concessionNotes.join(' · ')}</div>`
        : '';
    const promiseHtml = mayor.activePromise ? pledgeLineHtml(state, mayor.activePromise) : '';
    const challengerHtml = mayor.challenger
      ? `<div class="city-subhint" style="color:#fca5a5;">⚔️ Opposition Challenger: <strong>${esc(mayor.challenger.name)}</strong> (${esc(mayor.challenger.title)}, ${FACTION_DEFS[mayor.challenger.factionId].icon} ${esc(mayor.challenger.grievance)}, -${mayor.challenger.strength}% vote)</div>
        <div class="city-subhint">${esc(challengerStandDownHint(chosen, state))}</div>`
      : '';

    const stageLabel =
      sea.stage === 'surge'
        ? 'Coastal Surge'
        : sea.stage === 'king_tide'
          ? 'King Tides'
          : sea.stage === 'advisory'
            ? 'Advisory'
            : 'Stable';
    const netSign = sea.netCarbonPerTick > 0 ? `+${sea.netCarbonPerTick.toFixed(1)}` : sea.netCarbonPerTick.toFixed(1);

    const mayorHtml = `<div class="social-service-card">
      <strong>🗳️ Mayor's Office &amp; Elections (${esc(termLabel)})</strong>
      <div>Approval: <strong>${mayor.approval}%</strong> · Elections Won: <strong>${mayor.electionsWon}</strong> · Next Ballot: <strong>Year ${mayor.nextElectionPaceYear}</strong></div>
      <progress value="${mayor.approval}" max="100" aria-label="Mayor approval" style="width:100%;height:7px;margin:4px 0;"></progress>
      <div>Reward Statue: <strong>${mayor.statueUnlocked ? 'Unlocked' : 'Locked'}</strong></div>
      <div class="city-subhint">${esc(mayor.unlockReason)}</div>
      ${concessionHtml}
      ${promiseHtml}
      ${challengerHtml}
      ${mayorElectionCardHtml(chosen, state.pendingDilemmas)}
      <div style="display:flex;gap:6px;flex-wrap:wrap;">${statueBtnHtml}</div>
      ${mandatePerkHtml}
      ${voteBtnHtml}
    </div>`;

    const seaHtml = `<div class="social-service-card">
      <strong>🌊 Coastal Climate &amp; Sea Level (${esc(stageLabel)})</strong>
      <div>Sea Rise: <strong>+${sea.seaLevelCm.toFixed(1)} cm</strong> / 150 cm · Net Carbon: <strong>${netSign}/t</strong> (${sea.fossilEmitters} fossil · ${sea.zeroCarbonGenerators ?? 0} zero-carbon · ${sea.sequestrationSites ?? sea.cleanOffsetCount} sinks)</div>
      <div>Coastal Lowlands: <strong>${sea.shieldedCoastalTiles} shielded</strong> · <strong>${sea.vulnerableCoastalTiles} exposed</strong>${sea.activeTideFloodedTiles > 0 ? ` (${sea.activeTideFloodedTiles} flooded)` : ''}${(sea.surgeMultiplier ?? 1) > 1 ? ` · Storm Surge: <strong>${esc(sea.surgeLabel ?? '')}</strong>` : ''}</div>
      <div class="city-subhint">${esc(sea.summary)}</div>
      ${climateCauseLines(sea, chosen.id, chosen.ordinances?.clean_air).map((line) => `<div class="city-subhint">${esc(line)}</div>`).join('')}
    </div>`;

    section.innerHTML = `<div class="slider-header">
      <h3>🏛️ Mayor's Office &amp; Coastal Climate</h3>
    </div>
    <div class="social-services-grid">${mayorHtml}${seaHtml}</div>`;
  }

export function renderCitySocialServicesSectionImpl(
  _host: CityHallTabsHost,chosen: ReturnType<WorldState['getChosenCiv']>): void {
    const section = document.getElementById('city-social-services-section');
    if (!section || !chosen) return;
    const death = chosen.deathcareReport;
    const home = chosen.homelessnessReport;
    const corr = chosen.correctionsReport;
    const tel = chosen.telecomReport;
    if (!death && !home && !corr && !tel) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    const deathExtras: string[] = [];
    if (death?.disconnectedFacilities) deathExtras.push(`${death.disconnectedFacilities} roadless`);
    if (death?.unservicedUtilities) deathExtras.push(`${death.unservicedUtilities} unpowered/dry`);
    if (death?.transferringCemeteries) deathExtras.push(`${death.transferringCemeteries} transferring`);
    if (death?.consecratedCemeteries) deathExtras.push(`${death.consecratedCemeteries} memorial parks`);
    if (death?.hotspotDistrictName) deathExtras.push(`aging: ${esc(death.hotspotDistrictName)}`);
    const unservicedDeathCoord = death?.unservicedFacilityCoords?.[0];
    // A cemetery or crematorium that only lacks road, power or water wants connecting, not a second one beside it.
    const deathSuggestBtn =
      death && death.status !== 'healthy' && !unservicedDeathCoord
        ? (() => {
            const useCrem =
              chosen.era >= 3 && death.cemeteryCapacity > 0 && death.cemeteryUsed >= death.cemeteryCapacity * 0.85;
            return `<button type="button" class="mini-btn" data-suggest-tool="${
              useCrem ? 'civ_crematorium' : 'civ_cemetery'
            }">${useCrem ? '⚱️ Build Crematorium' : '🪦 Build Cemetery'}</button>`;
          })()
        : '';
    const deathLocateBtn = unservicedDeathCoord
      ? `<button type="button" class="mini-btn" data-locate-list="unserviced-deathcare" data-jump-x="${unservicedDeathCoord.x}" data-jump-y="${unservicedDeathCoord.y}">📍 Locate Unserviced</button>`
      : '';
    const deathBtnHtml =
      deathSuggestBtn || deathLocateBtn
        ? `<div style="margin-top:auto;padding-top:8px;display:flex;gap:6px;flex-wrap:wrap;">${deathSuggestBtn}${deathLocateBtn}</div>`
        : '';
    const deathHtml = death
      ? `<div class="social-service-card">
          <strong>🪦 Deathcare (${esc(death.status.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()))})</strong>
          <div>Coverage: <strong>${death.coveragePct}%</strong> · Pending: <strong>${death.pendingDeceased}</strong> · Hearses: <strong>${death.activeHearses}</strong></div>
          <div>Cemetery Plots: <strong>${death.cemeteryUsed} / ${death.cemeteryCapacity}</strong> · Cremation: <strong>${death.crematoriumCapacityPerYear}/yr</strong>${
            deathExtras.length > 0 ? ` · ${deathExtras.join(', ')}` : ''
          }</div>
          <div class="city-subhint">${esc(death.summary)}</div>
          ${deathBtnHtml}
        </div>`
      : '';
    const homeExtras: string[] = [];
    if (home?.localCoveragePct !== undefined) homeExtras.push(`Reach: ${home.localCoveragePct}%`);
    if (home?.rentStabilizedCoveredPct) homeExtras.push(`Rent Stabilized: ${home.rentStabilizedCoveredPct}%`);
    if (home?.loftCount) homeExtras.push(`${home.loftCount} lofts`);
    if (home?.hotspotDistrictName) homeExtras.push(`Hotspot: ${esc(home.hotspotDistrictName)}`);
    if (home?.inactiveShelterCount) homeExtras.push(`${home.inactiveShelterCount} unserviced shelters`);
    const unservicedCoord = home?.unservicedShelterCoords?.[0];
    const homeBtnHtml = `${
      home && home.status !== 'stable' && chosen.era >= STRUCTURE_DEFS.homeless_shelter.minEra && !home.inactiveShelterCount
        ? `<button type="button" class="mini-btn" data-suggest-tool="civ_homeless_shelter">🏚️ Build Homeless Shelter</button>`
        : ''
    }${
      unservicedCoord
        ? `<button type="button" class="mini-btn" data-locate-list="unserviced-shelters" data-jump-x="${unservicedCoord.x}" data-jump-y="${unservicedCoord.y}">📍 Locate Unserviced Shelter</button>`
        : ''
    }`;
    const homeBtnWrap = homeBtnHtml ? `<div style="margin-top:auto;padding-top:8px;display:flex;gap:6px;flex-wrap:wrap;">${homeBtnHtml}</div>` : '';
    const homeHtml = home
      ? `<div class="social-service-card">
          <strong>🏚️ Housing Affordability (${esc(home.status.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()))})</strong>
          <div>Rent Burden: <strong>${home.rentBurdenPct}%</strong> · Unhoused: <strong>${home.homelessCount}</strong> (${home.homelessnessRatePct}%)</div>
          <div>Sheltered: <strong>${home.shelteredCount} / ${home.shelterCapacity}</strong> · Camps: <strong>${home.encampmentCount}</strong> · Inclusionary: <strong>${home.inclusionaryCoveredPct}%</strong>${
            homeExtras.length > 0 ? ` · ${homeExtras.join(' · ')}` : ''
          }</div>
          <div class="city-subhint">${esc(home.summary)}</div>
          ${homeBtnWrap}
        </div>`
      : '';
    const corrBtnHtml =
      corr && (corr.status !== 'stable' || corr.rehabCapacity === 0 || corr.unservicedCoord)
        ? `<div style="margin-top:auto;padding-top:8px;display:flex;gap:6px;flex-wrap:wrap;">${
            corr.unservicedCoord
              ? `<button type="button" class="mini-btn" data-jump-x="${corr.unservicedCoord.x}" data-jump-y="${corr.unservicedCoord.y}">📍 Locate Unserviced</button>`
              : ''
          }${
            chosen.era >= STRUCTURE_DEFS.prison.minEra && corr.status !== 'stable' && !corr.unservicedCoord
              ? `<button type="button" class="mini-btn" data-suggest-tool="civ_prison">🔒 Build Prison</button>`
              : ''
          }${
            chosen.era >= STRUCTURE_DEFS.rehab_center.minEra
              ? `<button type="button" class="mini-btn" data-suggest-tool="civ_rehab_center">🤝 Build Rehab Center</button>`
              : ''
          }</div>`
        : '';
    const corrHtml = corr
      ? `<div class="social-service-card">
          <strong>⚖️ Justice &amp; Rehab (${esc(corr.status.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()))})</strong>
          <div>Custody: <strong>${corr.inmateCount} / ${corr.prisonCapacity}</strong> · Rehab: <strong>${corr.rehabCount} / ${corr.rehabCapacity}</strong></div>
          <div>Arrests: <strong>${corr.totalArrests}</strong> · Rehabilitated: <strong>${corr.rehabilitatedTotal}</strong>${
            corr.recidivismCrimeDelta > 0 ? ` · Recidivism: <strong>+${corr.recidivismCrimeDelta}</strong>` : ''
          }</div>
          <div class="city-subhint">${esc(corr.summary)}</div>
          ${corrBtnHtml}
        </div>`
      : '';
    const telBtnHtml =
      chosen.era >= STRUCTURE_DEFS.cell_tower.minEra
        ? `<div style="margin-top:auto;padding-top:8px;display:flex;gap:6px;flex-wrap:wrap;"><button type="button" class="mini-btn" data-suggest-tool="civ_cell_tower">📶 Build Cell Tower</button>${
            chosen.era >= STRUCTURE_DEFS.fiber_hub.minEra
              ? `<button type="button" class="mini-btn" data-suggest-tool="civ_fiber_hub">🖧 Build Fiber Hub</button>`
              : ''
          }</div>`
        : '';
    const telHtml = tel
      ? `<div class="social-service-card">
          <strong>📡 Telecom &amp; Broadband (${tel.coveragePct}% Covered)</strong>
          <div>Signal Avg: <strong>${tel.avgSignalPct}%</strong> · Office: <strong>+${tel.officeBoostPct}%</strong> · Tech: <strong>+${tel.techBoostPct}%</strong></div>
          <div>Cell Towers: <strong>${tel.cellTowerCount}</strong> · Fiber Hubs: <strong>${tel.fiberHubCount}</strong> · Data: <strong>${tel.dataCenterCount}</strong> · Post: <strong>${tel.postOfficeCount}</strong></div>
          <div class="city-subhint">${esc(tel.summary)}</div>
          ${telBtnHtml}
        </div>`
      : '';
    section.innerHTML = `<div class="slider-header">
        <h3>🏥 Social Services, Justice &amp; Broadband</h3>
      </div>
      <div class="social-services-grid">${deathHtml}${homeHtml}${corrHtml}${telHtml}</div>`;
  }

export function renderCityAchievementsSectionImpl(
  _host: CityHallTabsHost,): void {
    const section = document.getElementById('city-achievements-section');
    if (!section) return;
    let raw: string | null = null;
    try {
      raw = typeof localStorage !== 'undefined' ? localStorage.getItem(ACHIEVEMENT_STORAGE_KEY) : null;
    } catch {
      raw = null;
    }
    const unlocked = parseStoredAchievements(raw);
    section.innerHTML = renderAchievementsSection(unlocked);
  }

  /** "What citizens want": overall mood, the top unmet wants with what to build and where, and what is going well. */
export function renderCityHappinessSectionImpl(
  host: CityHallTabsHost,state: WorldState, chosen = state.getChosenCiv()): void {
    let section = document.getElementById('city-happiness-section') as HTMLElement | null;
    if (!section && typeof document.createElement === 'function') {
      section = document.createElement('section');
      section.id = 'city-happiness-section';
      section.className = 'modal-section';
      if (section.dataset) section.dataset.citySectionTab = 'civic';
      const supplySection = document.getElementById('city-supply-chain-section');
      if (supplySection?.parentElement) {
        supplySection.parentElement.insertBefore(section, supplySection);
      } else {
        const dlgBody =
          typeof host.cityDialog?.querySelector === 'function'
            ? host.cityDialog.querySelector('.dialog-body')
            : null;
        (dlgBody ?? host.cityDialog)?.appendChild(section);
      }
    }
    if (!section) return;
    section.innerHTML = renderHappiness(computeHappiness(state, chosen));
  }

export function renderCityEventsSectionImpl(
  host: CityHallTabsHost,state: WorldState, chosen = state.getChosenCiv()): void {
    let section = document.getElementById('city-events-section') as HTMLElement | null;
    if (!section && typeof document.createElement === 'function') {
      section = document.createElement('section');
      section.id = 'city-events-section';
      section.className = 'modal-section';
      if (section.dataset) section.dataset.citySectionTab = 'civic';
      const supplySection = document.getElementById('city-supply-chain-section');
      if (supplySection?.parentElement) {
        supplySection.parentElement.insertBefore(section, supplySection);
      } else {
        const dlgBody =
          typeof host.cityDialog?.querySelector === 'function'
            ? host.cityDialog.querySelector('.dialog-body')
            : null;
        (dlgBody ?? host.cityDialog)?.appendChild(section);
      }
    }
    if (!section) return;
    section.innerHTML = renderEvents(state.events, chosen.tourism?.activeEventSurges, chosen.id, state);
  }

export function renderCitySupplyChainSectionImpl(
  host: CityHallTabsHost,state: WorldState, chosen = state.getChosenCiv()): void {
    let section = document.getElementById('city-supply-chain-section') as HTMLElement | null;
    if (!section && typeof document.createElement === 'function') {
      section = document.createElement('section');
      section.id = 'city-supply-chain-section';
      section.className = 'modal-section';
      if (section.dataset) section.dataset.citySectionTab = 'economy';
      const regionalSection = document.getElementById('city-regional-section');
      if (regionalSection?.parentElement) {
        regionalSection.parentElement.insertBefore(section, regionalSection);
      } else {
        const dlgBody =
          typeof host.cityDialog?.querySelector === 'function'
            ? host.cityDialog.querySelector('.dialog-body')
            : null;
        (dlgBody ?? host.cityDialog)?.appendChild(section);
      }
    }
    if (!section) return;

    const sp = chosen.supplyChainReport ?? evaluateSpatialSupplyChain(state, chosen);
    section.innerHTML = renderSupplyChain(sp, chosen.businessEcosystem, chosen);
  }

export function renderCityCouncilSectionImpl(
  host: CityHallTabsHost,state: WorldState, chosen = state.getChosenCiv()): void {
    let section = document.getElementById('city-council-factions-section') as HTMLElement | null;
    if (!section && typeof document.createElement === 'function') {
      section = document.createElement('section');
      section.id = 'city-council-factions-section';
      section.className = 'modal-section';
      if (section.dataset) section.dataset.citySectionTab = 'council';
      const ordInput =
        typeof host.cityDialog.querySelector === 'function'
          ? host.cityDialog.querySelector('input[data-ordinance]')
          : null;
      const ordSection = ordInput && typeof ordInput.closest === 'function' ? ordInput.closest('section') : null;
      if (ordSection?.parentElement) {
        ordSection.parentElement.insertBefore(section, ordSection);
      } else {
        const dlgBody =
          typeof host.cityDialog.querySelector === 'function'
            ? host.cityDialog.querySelector('.dialog-body')
            : null;
        dlgBody?.appendChild(section);
      }
    }
    if (!section) return;

    const charterBuffs = (chosen.activeCharterBuffs ?? []).filter((b) => b.remainingTicks > 0);
    const dealsEff = computeActiveDealsEffects(chosen);
    const activeDeals = new Set(dealsEff.activeIds);
    const pendingDilemma = state.activeDilemma;

    const crisisBannerHtml = pendingDilemma
      ? `<div class="ord-row" style="margin-bottom:8px;border-color:${pendingDilemma.isCrisis ? '#f87171' : '#fbbf24'};background:${pendingDilemma.isCrisis ? 'rgba(127,29,29,0.32)' : 'rgba(120,53,15,0.28)'};">
          <div>
            <strong>${pendingDilemma.isCrisis ? '🚨 Active Council Crisis' : '⚖️ Pending Civic Dilemma'}: ${esc(pendingDilemma.title)}</strong>
            <div class="city-subhint">${esc(pendingDilemma.description)}</div>
          </div>
          <button type="button" class="primary-btn" data-open-council-crisis="1">Convene Council</button>
        </div>`
      : '';

    const charterPillsHtml =
      charterBuffs.length > 0
        ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">
            ${charterBuffs
              .map(
                (b) =>
                  `<span class="growth-chip" data-tone="good" style="padding:3px 8px;font-size:11px;">📜 <strong>${esc(b.label)}</strong> · ${esc(formatCharterBuffSummaryImpl(host, b))} (${b.remainingTicks}t)</span>`
              )
              .join('')}
          </div>`
        : `<p class="city-subhint" style="margin-top:8px;">Active Council Charters: None currently enacted (lobby a faction or resolve a Council Crisis to enact timed charters).</p>`;

    const councilDealsHtml = `
      <div style="margin-top:10px;">
        <div class="advisor-top" style="margin-bottom:6px;">
          <strong>💼 Council Business Deals &amp; Municipal Charters (${activeDeals.size}/6 signed · ${dealsEff.goldPerTick >= 0 ? '+' : ''}${dealsEff.goldPerTick.toFixed(1)}🪙/t)</strong>
        </div>
        <div class="regional-grid">
          ${BUSINESS_DEAL_ORDER.map((id) => {
            const def = BUSINESS_DEAL_DEFS[id];
            const isActive = activeDeals.has(id);
            const eraOk = state.infiniteMana || chosen.era >= def.minEra;
            return `<div class="regional-card" style="${isActive ? 'border-color:var(--gold);' : ''}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <strong>${esc(def.title)}</strong>
                ${
                  isActive
                    ? `<button type="button" class="mini-btn" data-council-deal-cancel="${id}">Repeal (-25%)</button>`
                    : `<button type="button" class="mini-btn" data-council-deal-accept="${id}" ${eraOk ? '' : 'disabled'}>${eraOk ? `Sign (+${def.upfrontGold}🪙)` : `Age ${def.minEra}+`}</button>`
                }
              </div>
              <div class="insp-k" style="color:#86efac;margin-top:3px;">${esc(def.upsideSummary)}</div>
              <div class="insp-k" style="color:#fdba74;">${esc(def.downsideSummary)}</div>
            </div>`;
          }).join('')}
        </div>
      </div>
    `;

    section.innerHTML = `
      <div class="slider-header">
        <h3>🏛️ City Council, Living Factions &amp; Charters</h3>
        <span class="insp-k">${charterBuffs.length} Charter Buff(s)${(chosen.crisisCooldown ?? 0) > 0 ? ` · Council Truce ${chosen.crisisCooldown}t` : ''}</span>
      </div>
      ${crisisBannerHtml}
      ${buildFactionStandingsGridHtmlImpl(host, state, 'data-lobby-faction')}
      ${charterPillsHtml}
      ${councilDealsHtml}
    `;
  }

export function renderHistoryChartImpl(
  host: CityHallTabsHost,
    state: WorldState,
    civName: string,
    liveLandVal: number,
    livePollution: number,
    liveTraffic: number,
    liveTransitPct = 0
  ): void {
    const chosen = state.getChosenCiv();
    const view = buildCityHistoryChartView({
      history: state.history,
      civs: state.civs,
      chosen,
      civName,
      paceYear: state.paceYear,
      season: state.season,
      totalTicks: state.totalTicks,
      yearLengthTicks: state.yearLengthTicks,
      faith: state.faith,
      liveDebt: getTotalBondDebt(chosen),
      liveLandVal,
      livePollution,
      liveTraffic,
      liveTransitPct,
      visibleSeries: host.visibleHistorySeries,
    });
    host.lastHistorySamples = view.plotted;
    if (view.key !== host.historySvgKey) {
      host.historySvgKey = view.key;
      host.cityHistorySvg.innerHTML = view.svgHtml;
      const dots = new Map<string, SVGCircleElement>();
      for (const c of host.cityHistorySvg.querySelectorAll<SVGCircleElement>('circle[data-dot]')) {
        dots.set(c.getAttribute('data-dot') ?? '', c);
      }
      host.historyHover = {
        fallback: view.fallback,
        series: view.seriesMap,
        cursor: host.cityHistorySvg.querySelector<SVGGElement>('g[data-cursor]'),
        line: host.cityHistorySvg.querySelector<SVGLineElement>('g[data-cursor] > line'),
        dots,
        idx: -1,
        baseCaption: view.caption,
      };
    }
    if (host.historyHover) {
      host.historyHover.fallback = view.fallback;
      host.historyHover.baseCaption = view.caption;
      host.historyHover.idx = -1;
      host.historyHover.cursor?.setAttribute('visibility', 'hidden');
    }
    host.cityHistoryCaption.textContent = view.caption;
    host.cityHistoryTbody.innerHTML = view.tbodyHtml;
  }

