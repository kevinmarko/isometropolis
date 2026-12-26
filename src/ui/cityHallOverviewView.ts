/**
 * Pure, DOM-free HTML renderers for City Hall's Overview pillars, recommendations, and Workforce section.
 */
import type { CitySystemsReport } from '../sim/citySystems.ts';
import { TOOL_DEFS } from '../sim/constants.ts';
import { computeTreasuryPensionDrag } from '../sim/workforce.ts';
import type { Civilization, StaffingBottleneckStructure } from '../types.ts';
import type { computeCityAttractiveness } from '../sim/civAi.ts';

function esc(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatBottleneckStructureLabel(s: StaffingBottleneckStructure | string): string {
  switch (s) {
    case 'office_tower':
      return 'Office Tower';
    case 'mage_tower':
      return 'Mage Tower';
    case 'botanical_dome':
      return 'Biodome';
    case 'spaceport':
      return 'Spaceport';
    case 'data_center':
      return 'Data Center';
    case 'pharma_lab':
      return 'Pharma Lab';
    case 'electronics_plant':
      return 'Electronics Plant';
    default:
      return String(s ?? 'Unknown');
  }
}

export function formatMigrationDriverLabel(driver: string): string {
  switch (driver) {
    case 'high_tax':
      return '⚠️ High Taxes';
    case 'smog':
      return '⚠️ Industrial Smog';
    case 'housing_squeeze':
      return '⚠️ Housing Squeeze';
    case 'high_livability':
      return '✨ High Livability';
    case 'university_magnet':
      return '🎓 University Magnet';
    default:
      return driver;
  }
}

type Attractiveness = ReturnType<typeof computeCityAttractiveness>;

export function renderCityPillarsHtml(pillars: Attractiveness['pillars']): string {
  return pillars
    .map((p) => {
      const pid = `prog-pillar-${p.id}`;
      const fill =
        p.score >= 75
          ? 'linear-gradient(90deg, #22c55e, #fde047)'
          : p.score >= 48
            ? 'linear-gradient(90deg, #38bdf8, #4ade80)'
            : 'linear-gradient(90deg, #f59e0b, #ef4444)';
      return `<div class="meter-card">
          <div class="meter-head">
            <label for="${pid}">${p.icon} ${esc(p.label)}</label>
            <span class="meter-val">${p.score}/100</span>
          </div>
          <progress id="${pid}" class="sys-progress" max="100" value="${p.score}" style="--progress-bar-fill: ${fill}"></progress>
          <p class="city-subhint">${esc(p.summary)}</p>
        </div>`;
    })
    .join('');
}

export function renderCityRecommendationsHtml(recommendations: Attractiveness['recommendations']): string {
  return recommendations
    .slice(0, 4)
    .map(
      (rec) => `<li class="growth-rec-item" data-priority="${rec.priority}">
          <div class="growth-rec-copy">
            <span class="growth-rec-title">${rec.icon} ${esc(rec.headline)}</span>
            <span class="growth-rec-sub">${esc(rec.detail)}</span>
          </div>
          ${
            rec.selectAtFocus && rec.focus
              ? `<button
            type="button"
            class="mini-btn advisor-act-btn"
            data-advisor-select="1"
            data-advisor-focus-x="${rec.focus.x}"
            data-advisor-focus-y="${rec.focus.y}"
            title="Jump to (${rec.focus.x}, ${rec.focus.y}) and select building to upgrade"
          >${esc(rec.buttonLabel)}</button>`
              : `<button
            type="button"
            class="mini-btn advisor-act-btn"
            data-suggest-tool="${rec.toolId}"
            title="Close City Hall and select ${esc(TOOL_DEFS[rec.toolId].label)}"
          >${esc(rec.buttonLabel)}</button>`
          }
        </li>`
    )
    .join('');
}

export function renderCityWorkforceHtml(chosen: Civilization, sys?: CitySystemsReport): string {
  const wf = chosen.workforce ?? sys?.workforceTiers;
  const demo = chosen.demographics ?? sys?.demographics;
  const mig = chosen.migration ?? sys?.migration;
  const activeBottlenecks = (wf?.staffingBottlenecks ?? []).filter((b) => b.buildingCount > 0);
  const bottlenecksHtml =
    activeBottlenecks.length > 0
      ? activeBottlenecks
          .map(
            (b) =>
              `<div class="insp-k">${esc(formatBottleneckStructureLabel(b.structure))} ×${b.buildingCount}: <strong>${Math.round(b.staffingRatio * 100)}%</strong> (Sch ${b.assignedScholars}/${b.requiredScholars} · Art ${b.assignedArtisans}/${b.requiredArtisans}) ${b.bottlenecked ? '⚠️' : '✅'}</div>`
          )
          .join('')
      : '<div class="insp-k">No high-era complexes built yet (Office Tower, Data Center, Pharma Lab, Electronics Plant, Semiconductor Fab, Mage Tower, Biodome, Spaceport).</div>';

  const distCohortsHtml =
    demo?.districtCohorts && demo.districtCohorts.length > 0
      ? demo.districtCohorts
          .slice(0, 4)
          .map(
            (dc) =>
              `<div class="insp-k">${esc(dc.districtName)}: <strong>${dc.avgCohortAgeYears}y</strong> (${dc.seniorSharePct}% S · Care ×${dc.seniorCareDemandFactor.toFixed(2)} · 🏥${dc.hospitalAccessPct}% 🌳${dc.parkAccessPct}% 🚌${dc.transitAccessPct}%)</div>`
          )
          .join('')
      : '';

  const driversText =
    mig && mig.drivers.length > 0
      ? mig.drivers.map(formatMigrationDriverLabel).join(' · ')
      : 'Balanced civic push/pull';
  const netDelta = mig?.netSkilledDelta ?? 0;
  const edu = chosen.educationReport ?? sys?.educationReport;
  const eduCardHtml = `
        <div class="regional-card">
          <strong>🎓 Education System Ladder</strong>
          <div class="insp-k">Pipeline: <strong>${esc(edu?.ladderLabel ?? 'Unorganized')}</strong> · Literacy <strong>${edu?.literacyIndex ?? sys?.educationLevel ?? 15}%</strong></div>
          <div class="insp-k">Elem: <strong>${edu?.elementaryCount ?? 0}</strong> (${edu?.elementarySeats ?? 0} seats) · HS: <strong>${edu?.highSchoolCount ?? 0}</strong> (${edu?.highSchoolSeats ?? 0} seats) · Higher: <strong>${edu?.higherEdCount ?? 0}</strong> (${edu?.higherEdSeats ?? 0} seats)</div>
          <div class="insp-k">Enrollment: <strong>${edu?.enrollmentPct ?? 0}%</strong> of ${edu?.schoolAgeYouth ?? demo?.youth ?? 0} youth · Grad <strong>${edu?.graduationRatePct ?? 0}%</strong> · 🚌 <strong>${edu?.activeSchoolBuses ?? 0}</strong> buses · Youth Crime <strong>-${edu?.crimeReductionPct ?? 0}%</strong></div>
        </div>`;

  return `
      <div class="regional-grid">
        <div class="regional-card">
          <strong>🛠️ 3-Tier Workforce Pipeline</strong>
          <div class="insp-k">Laborers: <strong>${wf?.laborers ?? sys?.workforce ?? 0}</strong> · Artisans: <strong>${wf?.artisans ?? 0}/${wf?.artisanCapacity ?? 0}</strong> (${wf?.artisanSharePct ?? 0}%)</div>
          <div class="insp-k">Scholars &amp; Engineers: <strong>${wf?.scholarsEngineers ?? 0}/${wf?.scholarCapacity ?? 0}</strong> (${wf?.scholarSharePct ?? 0}%)</div>
          <div class="insp-k">High-Era Yield Mult: <strong>×${(wf?.highEraStaffingMult ?? 1).toFixed(2)}</strong> (Schools/High Schools/Workshops → Artisans · High Schools/Academies/Universities → Scholars)</div>
        </div>
        <div class="regional-card">
          <strong>⚙️ High-Era Staffing Bottlenecks</strong>
          ${bottlenecksHtml}
        </div>
        <div class="regional-card">
          <strong>🧬 Generational Cohorts &amp; Pensions</strong>
          <div class="insp-k">Youth: <strong>${demo?.youth ?? 0}</strong> (${demo?.youthSharePct ?? 28}%) · Working: <strong>${demo?.workingAge ?? 0}</strong> (${demo?.workingSharePct ?? 60}%) · Seniors: <strong>${demo?.seniors ?? 0}</strong> (${demo?.seniorSharePct ?? 12}%) · Avg <strong>${demo?.avgCohortAgeYears ?? 33}y</strong></div>
          <div class="insp-k">Demand: School <strong>×${(demo?.schoolDemandFactor ?? 1).toFixed(2)}</strong> · Senior Care <strong>×${(demo?.seniorCareDemandFactor ?? 1).toFixed(2)}</strong> (🏥${demo?.hospitalAccessPct ?? 50}% 🌳${demo?.parkAccessPct ?? 50}% 🚌${demo?.transitAccessPct ?? 0}%)</div>
          <div class="insp-k">Pensions: Treasury <strong>-${computeTreasuryPensionDrag(demo).toFixed(1)}🪙/t</strong> · Gross <strong>-${(demo?.pensionCostGold ?? 0).toFixed(1)}🪙/t</strong> (Payroll Net <strong>${(demo?.netPensionBalanceGold ?? 0) >= 0 ? '+' : ''}${(demo?.netPensionBalanceGold ?? 0).toFixed(1)}🪙/t</strong>)</div>
          ${distCohortsHtml}
        </div>
        <div class="regional-card">
          <strong>🧭 Brain Drain &amp; Talent Migration</strong>
          <div class="insp-k">Net Skilled Flow: <strong>${netDelta >= 0 ? '+' : ''}${netDelta}</strong> (Inflow <strong>+${mig?.talentInflow ?? 0}</strong> · Brain Drain <strong>-${mig?.brainDrainOut ?? 0}</strong>)</div>
          <div class="insp-k">Push Score: <strong>${mig?.pushScore ?? 0}</strong> · Pull Score: <strong>${mig?.pullScore ?? 0}</strong></div>
          <div class="insp-k">Drivers: ${esc(driversText)}</div>
        </div>
        ${eduCardHtml}
      </div>
    `;
}
