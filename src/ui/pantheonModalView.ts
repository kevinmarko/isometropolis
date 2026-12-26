/**
 * Pure DOM-free HTML builders for the Pantheon, Oracles, Miracles, and World dialogs.
 */
import { aiAcceptsPeaceOffer } from '../sim/aiRivalry.ts';
import {
  YEAR_LENGTH_PRESETS,
  formatGameDate,
  formatTicksAsRealTime,
  presetForYearLength,
} from '../sim/calendar.ts';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { getLatestCitySystemsReport } from '../sim/citySystems.ts';
import {
  ERA_DEFS,
  MILITARY_STANCE_DEFS,
  WAR_RELIC_DEFS,
  WAR_RELIC_ORDER,
  getUnitVeterancyRank,
} from '../sim/constants.ts';
import {
  CRISIS_DEFS,
  CRISIS_KINDS,
  anyCrisisDisabled,
  isCrisisEnabled,
} from '../sim/crisisSettings.ts';
import { BUSINESS_DEAL_DEFS, BUSINESS_DEAL_ORDER, computeActiveDealsEffects } from '../sim/deals.ts';
import {
  ALLIANCE_TRUST_REQ,
  COMPACT_TRUST_REQ,
  CULTURAL_ENVOY_FAITH_COST,
  REGIONAL_BID_BOOST_FAITH_COST,
  REGIONAL_BID_BOOST_GOLD_COST,
  REGIONAL_BID_DEFS,
  SISTER_CITY_COMPACT_GOLD_COST,
  TOURISM_CAMPAIGN_FAITH_COST,
  TOURISM_CAMPAIGN_GOLD_COST,
  TRADE_PACT_TRUST_REQ,
  carbonTariffEffect,
  computeRegionalCompetition,
  getStandingWith,
} from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';
import {
  COLONY_CHARTER_DEFS,
  COLONY_CHARTER_ORDER,
  ENVOY_MISSION_DEFS,
  ENVOY_MISSION_ORDER,
} from '../sim/envoysAndCharters.ts';
import {
  ASPECT_MIRACLE_NOTES,
  DEITY_ASPECT_DEFS,
  DEITY_ASPECT_ORDER,
  DEITY_SWITCH_FAITH_COST,
  MEGA_WONDER_DEFS,
  STREET_FESTIVAL_FAITH_COST,
  canTriggerStreetFestival,
  evaluateDeityPerkTier,
  getAspectMiracleBonus,
  getDeityModifiers,
  miracleFaithCost,
  miracleRechargeRemaining,
} from '../sim/pantheon.ts';
import {
  MEGAPROJECT_CONTRIB_GOLD_COST,
  MEGAPROJECT_CONTRIB_LORE_COST,
  MEGAPROJECT_CONTRIB_STONE_COST,
  MEGAPROJECT_CONTRIB_WOOD_COST,
  MEGAPROJECT_JOINT_TRUST_REQ,
  REGIONAL_MEGAPROJECT_DEFS,
  REGIONAL_MEGAPROJECT_ORDER,
} from '../sim/regionalMegaprojects.ts';
import { SCENARIO_DEFS, SCENARIO_ORDER, scenarioDurationLabel } from '../sim/scenarios.ts';
import { getEffectiveMilitaryStance } from '../sim/units.ts';
import { MAP_SIZE, type Civilization } from '../types.ts';
import { accordButton, climateCardHtml } from './climateAccordView.ts';
import { relicSwapChooserHtml } from './relicSwapView.ts';
import { renderCivWarEconomyCard } from './warEconomyPanel.ts';

function esc(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface PantheonRelicSwapDraft {
  civId: number;
  giveId: string;
  takeId: string;
}

export interface PantheonViewParams {
  state: WorldState;
  chosen: Civilization;
  /** Pre-formatted victory header status (keeps the victory-record label in modals.ts for calendarClockGuard). */
  victoryLabelHtml: string;
  relicSwapDraft: PantheonRelicSwapDraft | null;
}

export function renderPantheonViewHtml(params: PantheonViewParams): string {
  const { state, chosen, victoryLabelHtml, relicSwapDraft } = params;
  const tracks = state.evaluateVictories(false);

  const victorySection = `
      <section class="modal-section">
        <div class="advisor-top">
          <strong>Pantheon Victory Conditions (${esc(chosen.name)})</strong>
          <span class="insp-v">${victoryLabelHtml}</span>
        </div>
        <div class="victory-grid">
          ${tracks
            .map(
              (tr) => `<div class="victory-track">
                <div class="advisor-top">
                  <span class="insp-k">${esc(tr.label)}</span>
                  <span class="insp-v">${tr.achieved ? 'ACHIEVED' : `${tr.current}/${tr.target} (${tr.pct}%)`}</span>
                </div>
                <div class="victory-bar"><div class="victory-fill" style="width:${tr.pct}%"></div></div>
              </div>`
            )
            .join('')}
        </div>
      </section>
    `;

  const relicMap = new Map(state.relics.map((r) => [r.id, r]));
  const equippedRelicCount = state.relics.filter((r) => r.unlocked && r.equipped).length;
  const relicSection = `
      <section class="modal-section">
        <div class="advisor-top">
          <strong>🏆 Champion War Relics Vault (${equippedRelicCount}/3 Active Slots)</strong>
          <span class="insp-k">Dropped by slain Mythic Bosses &amp; Invasion Warlords</span>
        </div>
        <div class="relic-vault-grid">
          ${WAR_RELIC_ORDER.map((rid) => {
            const rd = WAR_RELIC_DEFS[rid];
            const st = relicMap.get(rid);
            const unlocked = Boolean(st?.unlocked);
            const equipped = Boolean(st?.unlocked && st?.equipped);
            return `<div class="relic-card ${equipped ? 'equipped' : unlocked ? '' : 'locked'}">
              <div>
                <strong>${rd.icon} ${esc(rd.name)}</strong>
                <div class="insp-k">${esc(rd.summary)}</div>
              </div>
              <div class="advisor-top">
                <span class="insp-k">${
                  equipped
                    ? '★ Slotted'
                    : unlocked
                      ? `Unlocked${st?.foundYear ? ` Yr ${st.foundYear}` : ''}`
                      : '🔒 Unclaimed'
                }</span>
                ${
                  unlocked
                    ? `<button type="button" class="${equipped ? 'primary-btn' : 'secondary-btn'}" data-toggle-relic="${rid}">${equipped ? 'Unequip' : 'Equip'}</button>`
                    : ''
                }
              </div>
            </div>`;
          }).join('')}
        </div>
      </section>
    `;

  const civSections = state.civs
    .map((civ) => {
      const isChosen = civ.id === chosen.id;
      const rel = isChosen ? null : chosen.relations[civ.id] ?? 'neutral';
      const suzerain = civ.vassalOf != null ? state.getCiv(civ.vassalOf) : undefined;
      const soldiers = state.units.filter(
        (u) =>
          u.civId === civ.id &&
          (u.role === 'soldier' ||
            u.role === 'archer' ||
            u.role === 'ranger' ||
            u.role === 'sapper' ||
            u.role === 'cavalry' ||
            u.role === 'paladin' ||
            u.role === 'siege' ||
            u.role === 'mage')
      ).length;
      const scholars = state.units.filter((u) => u.civId === civ.id && u.role === 'scholar').length;
      const ships = state.units.filter(
        (u) => u.civId === civ.id && (u.role === 'boat' || u.role === 'warship')
      ).length;
      const skyships = state.units.filter((u) => u.civId === civ.id && u.role === 'airship').length;
      const veterans = state.units.filter(
        (u) => u.civId === civ.id && u.hp > 0 && getUnitVeterancyRank(u.xp ?? 0) >= 1
      ).length;
      const stDef = MILITARY_STANCE_DEFS[getEffectiveMilitaryStance(civ)];
      const vassalBadge = suzerain
        ? ` · <strong style="color:#fde047">👑 Vassal of ${esc(suzerain.name)}</strong>`
        : '';
      const standing = !isChosen ? getStandingWith(chosen, civ.id) : null;
      const civComp = civ.regionalCompetition;
      const standingColor =
        !standing
          ? '#94a3b8'
          : standing.trust >= 70
            ? '#4ade80'
            : standing.trust >= 45
              ? '#38bdf8'
              : '#f87171';
      const standingHtml = standing
        ? `<div class="insp-k" style="margin-top:4px;">
              Standing: <strong style="color:${standingColor}">${standing.trust}/100 (${esc(standing.tier.replace('_', ' ').toUpperCase())})</strong>
              · ${esc(standing.driverSummary)}
              ${standing.embargoActive && !standing.playerEmbargoActive ? ' · <strong style="color:#f87171">🚫 Tariff Embargo (-45% trade)</strong>' : ''}
              ${standing.playerEmbargoActive ? ' · <strong style="color:#ef4444">⛔ Player Trade Embargo (-65% trade)</strong>' : ''}
              ${standing.tourismRivalryActive ? ' · <strong style="color:#f59e0b">✈️ Tourism Rivalry</strong>' : ''}
              ${standing.tourismCampaignTicks && standing.tourismCampaignTicks > 0 ? ` · <strong style="color:#38bdf8">📣 Campaign (${standing.tourismCampaignTicks}t)</strong>` : ''}
              ${standing.sisterCityCompact ? ' · <strong style="color:#4ade80">📜 Sister-City Compact (+25% trade &amp; commuters)</strong>' : ''}
              ${standing.climateAccordActive ? ' · <strong style="color:#34d399">🌿 Climate Accord (-15% emissions, +8% trade)</strong>' : ''}
              ${standing.carbonTariffActive ? ' · <strong style="color:#fb923c">🏭 Carbon Tariff Active</strong>' : ''}
              ${standing.borderSmogSpillover > 0 ? ` · 💨 Smog Spillover: ${standing.borderSmogSpillover}` : ''}
              ${(standing.resourceFriction ?? 0) > 0 ? ` · <span style="color:#fbbf24">⛏️ Contested Resources: -${standing.resourceFriction}</span>` : ''}
              ${standing.resourceLeverage ? ` · <span style="color:#38bdf8">🔗 ${esc(standing.resourceLeverage)}</span>` : ''}
            </div>${climateCardHtml(state, chosen, civ)}`
        : '';
      const compBadge = civComp
        ? ` · Rank #${civComp.rank} (${civComp.tourismSharePct}% Visitors · Tax ${civ.taxRate ?? 9}%)`
        : '';
      const peaceRefused =
        !isChosen &&
        !state.infiniteMana &&
        rel === 'war' &&
        civ.isAlive &&
        civ.vassalOf !== chosen.id &&
        state.pendingPeaceOffer?.fromCivId !== civ.id &&
        !aiAcceptsPeaceOffer(state, civ, chosen, 0);
      const peaceTooltip = peaceRefused
        ? 'Enemy refuses unilateral peace — send a Cultural Envoy, Diplomatic Gift, or turn the tide of battle'
        : 'Sign bilateral neutrality';
      return `<section class="modal-section">
          <div class="advisor-top">
            <div>
              <strong style="color:${esc(civ.color)}">${esc(civ.name)}</strong>
              <span class="insp-k"> · ${esc(ERA_DEFS[civ.era].name)} · ${civ.cities.length || 1} Cities · ${civ.health}% Health · ${stDef.icon} ${esc(stDef.label)}${esc(compBadge)}${vassalBadge}</span>
            </div>
            <div>
              ${
                isChosen
                  ? '<span class="era-badge">Chosen Civ</span>'
                  : `<button type="button" class="secondary-btn" data-guide-civ="${civ.id}">Guide Civ</button>`
              }
              ${
                civ.capital
                  ? `<button type="button" class="secondary-btn" data-jump-x="${civ.capital.x}" data-jump-y="${civ.capital.y}">Focus</button>`
                  : ''
              }
            </div>
          </div>
          <div class="insp-k">
            Pop: <strong>${civ.population}/${civ.housingCap}</strong> · Lore: <strong>${Math.floor(civ.knowledge)}</strong> ·
            🌾 ${Math.floor(civ.food)} · 🪵 ${Math.floor(civ.wood)} · 🪨 ${Math.floor(civ.stone)} · 🪙 ${Math.floor(civ.gold)} ·
            ⚔️ ${soldiers} Forces (${veterans}★ Vet) · 📚 ${scholars} Scholars · ⛵ ${ships} Ships · 🎈 ${skyships} Skyships${
              state.seaLevelReport?.byCiv?.[civ.id]
                ? ` · 💨 CO₂: <strong>${state.seaLevelReport.byCiv[civ.id].netCarbonPerTick >= 0 ? '+' : ''}${state.seaLevelReport.byCiv[civ.id].netCarbonPerTick.toFixed(1)}/t</strong>`
                : ''
            }
          </div>
          ${isChosen ? renderCivWarEconomyCard(civ) : ''}
          ${standingHtml}
          ${
            !isChosen
              ? `<div class="diplo-row">
                  <span class="insp-k">Treaty:</span>
                  <button type="button" class="${rel === 'alliance' ? 'primary-btn' : 'secondary-btn'}" data-diplo-civ="${civ.id}" data-diplo-rel="alliance" title="Requires ${ALLIANCE_TRUST_REQ}+ Trust &amp; 25⚡ Faith">Alliance</button>
                  <button type="button" class="${rel === 'trade' ? 'primary-btn' : 'secondary-btn'}" data-diplo-civ="${civ.id}" data-diplo-rel="trade" title="Requires ${TRADE_PACT_TRUST_REQ}+ Trust &amp; no Embargo">Trade Pact</button>
                  <button type="button" class="${rel === 'neutral' ? 'primary-btn' : 'secondary-btn'}" data-diplo-civ="${civ.id}" data-diplo-rel="neutral" ${peaceRefused ? 'disabled aria-disabled="true"' : ''} title="${esc(peaceTooltip)}">Peace</button>
                  <button type="button" class="${rel === 'war' ? 'danger-action-btn' : 'secondary-btn'}" data-diplo-civ="${civ.id}" data-diplo-rel="war">Rivalry War</button>
                </div>
                <div class="diplo-row">
                  <span class="insp-k">Envoys:</span>
                  <button type="button" class="secondary-btn" data-action-civ="${civ.id}" data-diplo-action="alliance">Bless Alliance (25⚡)</button>
                  <button type="button" class="secondary-btn" data-action-civ="${civ.id}" data-diplo-action="gift">Send Gift (30🪙 · +18♥)</button>
                  <button type="button" class="secondary-btn" data-action-civ="${civ.id}" data-diplo-action="envoy">🕊️ Cultural Envoy (${CULTURAL_ENVOY_FAITH_COST}⚡ · +16♥)</button>
                  <button type="button" class="${standing?.sisterCityCompact ? 'primary-btn' : 'secondary-btn'}" data-action-civ="${civ.id}" data-diplo-action="compact" ${standing?.sisterCityCompact ? 'disabled' : ''}>📜 ${standing?.sisterCityCompact ? 'Compact Active' : `Sister-City (${SISTER_CITY_COMPACT_GOLD_COST}🪙 · ${COMPACT_TRUST_REQ}♥)`}</button>
                  <button type="button" class="secondary-btn" data-action-civ="${civ.id}" data-diplo-action="tribute">Demand Tribute (-18♥)</button>
                  ${
                    civ.vassalOf === chosen.id
                      ? `<button type="button" class="primary-btn" data-action-civ="${civ.id}" data-diplo-action="annex_vassal">🏛️ Annex Vassal (40⚡)</button>`
                      : civ.isAlive
                        ? `<button type="button" class="secondary-btn" data-action-civ="${civ.id}" data-diplo-action="vassalize">👑 Subjugate Vassal</button>`
                        : ''
                  }
                  <button type="button" class="${standing?.sanctionActive ? 'danger-action-btn' : 'secondary-btn'}" data-sanction-civ="${civ.id}">🚫 ${standing?.sanctionActive ? 'Lift Sanction' : 'Trade Sanction'}</button>
                  ${(() => {
                    const accordActive = Boolean(standing?.climateAccordActive);
                    const accord = accordButton(state, chosen, civ);
                    const actorNet = state.seaLevelReport?.byCiv?.[chosen.id]?.netCarbonPerTick ?? 0;
                    const targetNet = state.seaLevelReport?.byCiv?.[civ.id]?.netCarbonPerTick ?? 0;
                    // The same rule the world tick and the economy panel pay by
                    const tariff = carbonTariffEffect(actorNet, targetNet);
                    const gain = `${Number(tariff.imposerBonusPct.toFixed(1))}%`;
                    const loss = `${Number(tariff.targetCutPct.toFixed(1))}%`;
                    const tariffOn = Boolean(standing?.carbonTariffActive);
                    const tariffBlocked = !tariffOn && (rel === 'war' || civ.relations[chosen.id] === 'war');
                    const tariffWorth =
                      tariff.imposerBonusPct > 0
                        ? `you +${gain}, them -${loss}`
                        : tariff.targetCutPct > 0
                          ? `them -${loss}`
                          : 'no effect';
                    const tariffDetail =
                      tariff.imposerBonusPct > 0
                        ? `On trade routes you share, you earn an extra ${gain} of each route's gold and ${civ.name} loses ${loss} of its take.`
                        : tariff.targetCutPct > 0
                          ? `${civ.name} loses ${loss} of its take from your shared trade routes, but you collect nothing: it emits no more CO₂ than you.`
                          : `No effect: ${civ.name} has no net CO₂ emissions.`;
                    const tariffTitle = tariffBlocked
                      ? 'Cannot start a Carbon Tariff during war'
                      : `${tariffOn ? 'Lift Carbon Tariff' : 'Levy Carbon Tariff'}. ${tariffDetail}`;
                    const myArts = chosen.archaeology?.artifacts ?? [];
                    const theirArts = civ.archaeology?.artifacts ?? [];
                    const lowTrustSwap = (standing?.trust ?? 50) < 35;
                    const swapCd = standing?.relicSwapCooldown ?? 0;
                    const swapDis = swapCd > 0 || myArts.length === 0 || theirArts.length === 0 || lowTrustSwap;
                    const swapTitle =
                      swapCd > 0
                        ? `Relic swap on cooldown (${swapCd}t left)`
                        : myArts.length === 0
                          ? 'You hold 0 museum relics (Fund Dig on ancient ruins first)'
                          : theirArts.length === 0
                            ? `${esc(civ.name)} holds 0 museum relics`
                            : lowTrustSwap
                              ? 'Need 35+ Trust for Cultural Relic Swap'
                              : `Choose which relics to trade with ${esc(civ.name)} (${theirArts.length} held · 25🪙 envoy · +4 Trust)`;
                    return `<button type="button" class="${accordActive ? 'primary-btn' : 'secondary-btn'}" data-climate-accord="${civ.id}" ${accord.disabled ? 'disabled' : ''} title="${esc(accord.title)}">🌿 ${accord.label}</button>
                      <button type="button" class="${standing?.carbonTariffActive ? 'danger-action-btn' : 'secondary-btn'}" data-carbon-tariff="${civ.id}" title="${esc(tariffTitle)}"${tariffBlocked ? ' disabled' : ''}>🏭 ${tariffOn ? 'Lift Tariff' : 'Carbon Tariff'} (${tariffWorth})</button>
                      <button type="button" class="secondary-btn" data-relic-swap="${civ.id}" ${swapDis ? 'disabled' : ''} title="${swapTitle}">🏺 ${swapCd > 0 ? `Relic Swap (${swapCd}t)` : `Relic Swap (25🪙 · ${theirArts.length})`}</button>
                      <button type="button" class="${standing?.playerEmbargoActive ? 'danger-action-btn' : 'secondary-btn'}" data-player-embargo="${civ.id}" title="Explicit bilateral Trade Embargo (-65% route value, suspends new Trade Pacts)">⛔ ${standing?.playerEmbargoActive ? 'Lift Embargo' : 'Trade Embargo'}</button>
                      <button type="button" class="${(standing?.tourismCampaignTicks ?? 0) > 0 ? 'primary-btn' : 'secondary-btn'}" data-tourism-campaign="${civ.id}" ${(standing?.tourismCampaignTicks ?? 0) > 0 || rel === 'war' ? 'disabled' : ''} title="Launch an 8-tick promotional push to win tourists from ${esc(civ.name)} (${TOURISM_CAMPAIGN_GOLD_COST}🪙 + ${TOURISM_CAMPAIGN_FAITH_COST}⚡)">📣 ${(standing?.tourismCampaignTicks ?? 0) > 0 ? `Campaign (${standing?.tourismCampaignTicks}t)` : `Tourism Push (${TOURISM_CAMPAIGN_GOLD_COST}🪙+${TOURISM_CAMPAIGN_FAITH_COST}⚡)`}</button>`;
                  })()}
                </div>
                ${relicSwapDraft?.civId === civ.id ? relicSwapChooserHtml(state, chosen.id, civ.id, relicSwapDraft) : ''}
                <div class="diplo-row" style="margin-top:4px;">
                  <span class="insp-k">Ops${(standing?.envoyCooldown ?? 0) > 0 ? ` (${standing!.envoyCooldown}t cd)` : ''}:</span>
                  ${ENVOY_MISSION_ORDER.map((m) => {
                    const md = ENVOY_MISSION_DEFS[m];
                    const cd = (standing?.envoyCooldown ?? 0) > 0;
                    const costLabel = `${md.goldCost > 0 ? `${md.goldCost}🪙` : ''}${md.goldCost > 0 && md.faithCost > 0 ? '+' : ''}${md.faithCost > 0 ? `${md.faithCost}⚡` : ''}`;
                    return `<button type="button" class="mini-btn" data-envoy-civ="${civ.id}" data-envoy-mission="${m}" ${cd ? 'disabled' : ''} title="${esc(md.summary)}">${md.icon} ${esc(md.shortLabel)} (${costLabel})</button>`;
                  }).join('')}
                </div>`
              : `<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;align-items:center;">
                  <button type="button" class="primary-btn" data-bless-supply="${civ.id}">Bestow Harvest &amp; Timber (20 ⚡)</button>
                  ${(() => {
                    const cols = state.getManageableColonies(chosen.id);
                    if (cols.length === 0) return '<span class="insp-k">Found a 2nd Town Hall or subjugate a Vassal to assign Colony Charters.</span>';
                    return cols
                      .map((col) => {
                        // An unchartered colony pays no tribute until a charter is picked
                        const chartered = Boolean(chosen.colonyCharters?.[col.key]);
                        const opts =
                          (chartered ? '' : '<option value="" selected disabled>— No charter (no tribute) —</option>') +
                          COLONY_CHARTER_ORDER.map((ck) => {
                            const cd = COLONY_CHARTER_DEFS[ck];
                            return `<option value="${ck}" ${chartered && ck === col.kind ? 'selected' : ''} title="${esc(cd.summary)}">${cd.icon} ${esc(cd.shortLabel)}</option>`;
                          }).join('');
                        return `<label class="insp-k" style="display:inline-flex;align-items:center;gap:4px;"><strong>${esc(col.label)}:</strong><select data-colony-charter-key="${esc(col.key)}">${opts}</select></label>`;
                      })
                      .join('');
                  })()}
                </div>`
          }
        </section>`;
    })
    .join('');

  const activeAspect = chosen.deityAspect ?? state.deityAspect ?? null;
  const activeTier = chosen.deityPerkTier ?? state.deityPerkTier ?? (activeAspect ? 1 : 0);
  const festTimer = chosen.festivalTimer ?? state.activeFestivalTimer ?? 0;
  const festCheck = canTriggerStreetFestival(state, chosen);
  const deityMods = getDeityModifiers(activeAspect, activeTier, festTimer > 0);
  const featEval = evaluateDeityPerkTier(state, chosen);
  const econ = computeEconomyBreakdown(state, chosen, getLatestCitySystemsReport(state, chosen.id));
  const borders = (state.borderConnections ?? []).filter((b) => b.civId === chosen.id);
  const contracts = (econ.systems.neighborContracts ?? chosen.neighborContracts ?? []).filter((c) => c.active);
  const labor = econ.systems.crossCivLabor ?? state.crossCivLabor;
  const seaport = econ.systems.seaportExport ?? {
    civId: chosen.id,
    seaportCount: 0,
    activeSeaports: 0,
    blockadedSeaports: 0,
    activeCargoShips: 0,
    surplusGoods: 0,
    exportedGoods: 0,
    goldPerTick: 0,
  };

  const patronSection = `
      <section class="modal-section" id="pantheon-deity-section">
        <div class="advisor-top">
          <strong>✨ Patron Deity Domain &amp; Street Festivals</strong>
          <span class="insp-v">${
            activeAspect
              ? `${DEITY_ASPECT_DEFS[activeAspect].icon} ${esc(DEITY_ASPECT_DEFS[activeAspect].name)} · Tier ${activeTier}${festTimer > 0 ? ` · 🎉 Festival ${festTimer}t` : ''}`
              : 'No Patron Chosen (First Consecration Free)'
          }</span>
        </div>
        <div class="insp-k">
          ${
            activeAspect
              ? `Active Bonuses: Faith ×${deityMods.faithRateMult.toFixed(2)} · Lore ×${deityMods.knowledgeMult.toFixed(2)} · Harvest ×${deityMods.harvestMult.toFixed(2)} · Goods ×${deityMods.goodsOutputMult.toFixed(2)} · Seaport ×${deityMods.seaportGoldMult.toFixed(2)} · Ferry ×${deityMods.ferrySpeedMult.toFixed(2)}${festTimer > 0 ? ' (Festival +35% Amplified!)' : ''}
                 <br/>Miracles: ${esc(ASPECT_MIRACLE_NOTES[activeAspect])}
                 <br/>Tier 3 Feat: <strong>${esc(featEval.tier3FeatTitle)}</strong> (${featEval.tier3Unlocked ? 'Completed ✓' : esc(featEval.tier3FeatProgress)})`
              : 'Consecrate a Patron Deity Aspect to unlock passive domain tiers, empowered divine miracles, and -20% affinity cost on its favored Mega-Wonder.'
          }
        </div>
        <div class="ord-row" style="margin-top:8px;">
          <div>
            <strong>🎉 Grand Street Festival &amp; Parade</strong>
            <div class="insp-k">${esc(festCheck.reason)} · Spawns Parade Floats, +Gold, +Faith, +Health &amp; +35% Deity Aspect amplification.</div>
          </div>
          <button
            type="button"
            id="btn-trigger-festival"
            class="primary-btn"
            ${festCheck.ok ? '' : 'disabled'}
          >Launch Festival (${STREET_FESTIVAL_FAITH_COST} ⚡)</button>
        </div>
        <div class="deity-aspect-grid">
          ${DEITY_ASPECT_ORDER.map((aid) => {
            const adef = DEITY_ASPECT_DEFS[aid];
            const isActive = activeAspect === aid;
            const mwName = MEGA_WONDER_DEFS[adef.favoredWonder].name;
            const switchNote = !activeAspect
              ? 'Consecrate (Free)'
              : isActive
                ? 'Active Patron'
                : `Switch (${DEITY_SWITCH_FAITH_COST} ⚡)`;
            return `<div class="deity-card ${isActive ? 'active' : ''}">
              <div>
                <div class="advisor-top">
                  <strong>${adef.icon} ${esc(adef.name)}</strong>
                  <span class="insp-k">${esc(adef.title)}</span>
                </div>
                <div class="insp-k">${esc(adef.summary)}</div>
                <div class="insp-k" style="margin-top:2px;">Miracles: ${esc(ASPECT_MIRACLE_NOTES[aid])}</div>
                <div class="insp-k" style="margin-top:3px;">Favored Wonder: <strong>${esc(mwName)}</strong> (-20% cost)</div>
                <ul class="perk-tier-list">
                  ${adef.perks
                    .map(
                      (p, idx) =>
                        `<li class="${isActive && activeTier >= idx + 1 ? 'unlocked' : ''}">${esc(p)}</li>`
                    )
                    .join('')}
                </ul>
              </div>
              <button
                type="button"
                class="${isActive ? 'primary-btn' : 'secondary-btn'}"
                data-select-deity="${aid}"
                ${isActive ? 'disabled' : ''}
              >${esc(switchNote)}</button>
            </div>`;
          }).join('')}
        </div>
      </section>
    `;

  const regionalSection = `
      <section class="modal-section" id="pantheon-regional-section">
        <div class="advisor-top">
          <strong>🌐 Map-Edge Borders, Contracts &amp; Cross-Civ Labor</strong>
          <span class="insp-v">${borders.length} Border Link(s) · ${contracts.length} Contract(s)</span>
        </div>
        <div class="regional-grid">
          <div class="regional-card">
            <strong>Borders &amp; Contracts</strong>
            <div class="insp-k">${
              borders.length > 0
                ? borders.map((b) => `${esc(b.side)} ${esc(b.kind)} (${b.x},${b.y})`).join(' · ')
                : `None at ${MAP_SIZE}×${MAP_SIZE} edge yet`
            }</div>
            <div class="insp-k">${
              contracts.length > 0
                ? contracts.map((c) => `${esc(c.kindLabel)} (${c.goldDeltaPerTick >= 0 ? '+' : ''}${c.goldDeltaPerTick.toFixed(1)}🪙/t)`).join(' · ')
                : 'No neighbor contracts active'
            }</div>
          </div>
          <div class="regional-card">
            <strong>Cross-Civ Commuters &amp; Seaports</strong>
            <div class="insp-k">Abroad: <strong>${labor.residentsWorkingAbroad}</strong> · Guest Workers: <strong>${labor.foreignWorkersIn}</strong> · Shared Pool: <strong>${labor.sharedLaborPool}</strong></div>
            <div class="insp-k">Road: ${labor.roadCommuters} · Rail: ${labor.railCommuters} · Ferry: ${labor.ferryCommuters} · Net Wage/Tax: ${labor.netWageTaxGold >= 0 ? '+' : ''}${labor.netWageTaxGold.toFixed(1)}🪙/t</div>
            <div class="insp-k">Seaport Exports: ${seaport.exportedGoods} goods (+${seaport.goldPerTick.toFixed(1)}🪙/t · ${seaport.activeCargoShips} cargo ships)</div>
          </div>
        </div>
      </section>
    `;

  const compMap = computeRegionalCompetition(state);
  const activeBid = state.activeRegionalBid;
  const bidDef = activeBid ? REGIONAL_BID_DEFS[activeBid.kind] : null;
  const rankedRealms = state.civs
    .filter((c) => c.isAlive)
    .sort(
      (a, b) =>
        (compMap.get(b.id)?.competitivenessScore ?? 0) -
        (compMap.get(a.id)?.competitivenessScore ?? 0)
    );
  const competitionBannerHtml = `
      <section class="modal-section" id="pantheon-competition-section">
        <div class="advisor-top">
          <strong>🏆 Continental Competitiveness &amp; Summit Bidding</strong>
          <span class="insp-v">Trophies Won: ${chosen.regionalTrophies ?? 0}</span>
        </div>
        <div class="regional-grid" style="margin-top:6px;">
          ${rankedRealms
            .map((rciv) => {
              const p = compMap.get(rciv.id);
              return `<div class="regional-card" style="${rciv.id === chosen.id ? 'border-color:var(--gold);' : ''}">
                <strong>#${p?.rank ?? 1} <span style="color:${esc(rciv.color)}">${esc(rciv.name)}</span></strong>
                <div class="insp-k">Score: <strong>${p?.competitivenessScore ?? 50}</strong> · Visitors: <strong>${p?.tourismSharePct ?? 25}%</strong> (${rciv.tourism?.visitorsTotal ?? 0} tourists) · Scholars: <strong>${rciv.workforce?.scholarsEngineers ?? 0}</strong> · Tax: <strong>${rciv.taxRate ?? 9}%</strong></div>
                <div class="insp-k">Commuter Poaching: <strong>${(p?.poachedWorkersDelta ?? 0) >= 0 ? '+' : ''}${p?.poachedWorkersDelta ?? 0}</strong> (${(p?.competitionGoldPerTick ?? 0) >= 0 ? '+' : ''}${(p?.competitionGoldPerTick ?? 0).toFixed(1)}🪙/t)</div>
              </div>`;
            })
            .join('')}
        </div>
        ${
          activeBid && bidDef
            ? `<div class="regional-card" style="margin-top:8px;border-color:var(--gold);">
                <div class="advisor-top">
                  <strong>${bidDef.icon} Active Bid: ${esc(activeBid.title)} (${activeBid.remainingTicks}t left)</strong>
                  <span class="insp-v">Leader: ${esc(state.getCiv(activeBid.leaderCivId ?? 0)?.name ?? 'None')}</span>
                </div>
                <div class="insp-k">${esc(activeBid.summary)}</div>
                <div class="insp-k" style="margin-top:4px;">
                  Scores: ${rankedRealms.map((rc) => `${esc(rc.name)}: <strong>${activeBid.scoresByCiv[rc.id] ?? 0}</strong>`).join(' · ')}
                </div>
                <div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap;">
                  <button type="button" class="primary-btn" data-boost-bid="gold">🏗️ Sponsor Pavilion (+25 pts · ${REGIONAL_BID_BOOST_GOLD_COST}🪙)</button>
                  <button type="button" class="secondary-btn" data-boost-bid="faith">✨ Bless Delegation (+25 pts · ${REGIONAL_BID_BOOST_FAITH_COST}⚡)</button>
                </div>
              </div>`
            : `<div class="insp-k" style="margin-top:6px;">Next Continental Summit Bid opens automatically in Age II+ every 18 ticks — keep Land Value, Transit &amp; Seaports competitive!</div>`
        }
      </section>
    `;

  const activeMp = state.activeRegionalMegaproject;
  const completedMps = state.completedRegionalMegaprojects ?? [];
  const livingRivals = state.civs.filter((c) => c.isAlive && c.id !== chosen.id);
  const megaprojectSectionHtml = `
      <section class="modal-section" id="pantheon-megaprojects-section">
        <div class="advisor-top">
          <strong>🌍 Regional Megaprojects &amp; International Initiatives</strong>
          <span class="insp-v">Completed: ${completedMps.length}</span>
        </div>
        ${
          activeMp
            ? (() => {
                const mpDef = REGIONAL_MEGAPROJECT_DEFS[activeMp.kind];
                const myProg = activeMp.progressByCiv[chosen.id] ?? 0;
                const totalProg =
                  activeMp.mode === 'cooperative'
                    ? Object.values(activeMp.progressByCiv).reduce((s, v) => s + v, 0)
                    : myProg;
                const pactSet = new Set(activeMp.jointPactCivIds ?? []);
                const pactNames = activeMp.jointPactCivIds
                  .map((id) => state.getCiv(id)?.name)
                  .filter(Boolean)
                  .join(', ');
                const milestonesHtml = mpDef.milestones
                  ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                      ${mpDef.milestones
                        .map((m) => {
                          const claimantId = activeMp.milestonesClaimedBy[m.key];
                          const claimant = claimantId !== undefined ? state.getCiv(claimantId)?.name : null;
                          return `<span class="growth-chip" data-tone="${claimant ? 'good' : 'neutral'}" style="padding:2px 7px;font-size:11px;">${claimant ? '✅' : '🎯'} ${esc(m.label)} (${m.threshold}): ${claimant ? esc(claimant) : 'Unclaimed'}</span>`;
                        })
                        .join('')}
                    </div>`
                  : '';
                const pactBtnsHtml =
                  activeMp.mode === 'contested' && livingRivals.length > 0
                    ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;align-items:center;">
                        <span class="insp-k">Joint Pact (${MEGAPROJECT_JOINT_TRUST_REQ}+♥ or Alliance):</span>
                        ${livingRivals
                          .map((r) => {
                            const hasPact = pactSet.has(r.id);
                            const st = getStandingWith(chosen, r.id);
                            const rel = chosen.relations[r.id] ?? 'neutral';
                            const okTrust =
                              rel !== 'war' &&
                              ((st?.trust ?? 50) >= MEGAPROJECT_JOINT_TRUST_REQ ||
                                rel === 'alliance' ||
                                state.infiniteMana);
                            return `<button type="button" class="${hasPact ? 'primary-btn' : 'mini-btn'}" data-mp-pact="${r.id}" ${!hasPact && !okTrust ? 'disabled' : ''}>🤝 ${esc(r.name)}${hasPact ? ' (Joined)' : rel === 'war' ? ' (War)' : ''}</button>`;
                          })
                          .join('')}
                      </div>`
                    : '';
                const progressBarsHtml = state.civs
                  .filter((c) => c.isAlive)
                  .map((c) => {
                    const raw = Math.round(activeMp.progressByCiv[c.id] ?? 0);
                    const pct = Math.min(100, Math.round((raw / Math.max(1, activeMp.targetProgress)) * 100));
                    return `<div class="mp-bar-row">
                      <span style="min-width:96px;color:${esc(c.color)};font-weight:700;">${esc(c.name)}${pactSet.has(c.id) ? ' 🤝' : ''}</span>
                      <div class="mp-bar-track"><div class="mp-bar-fill" style="width:${pct}%;background:${esc(c.color)};"></div></div>
                      <strong>${raw}/${activeMp.targetProgress}</strong>
                    </div>`;
                  })
                  .join('');
                const canFundGold = state.infiniteMana || chosen.gold >= MEGAPROJECT_CONTRIB_GOLD_COST;
                const canFundMat =
                  state.infiniteMana ||
                  (chosen.wood >= MEGAPROJECT_CONTRIB_WOOD_COST && chosen.stone >= MEGAPROJECT_CONTRIB_STONE_COST);
                const canFundLore = state.infiniteMana || chosen.knowledge >= MEGAPROJECT_CONTRIB_LORE_COST;
                return `<div class="regional-card" style="margin-top:6px;border-color:#38bdf8;">
                  <div class="advisor-top">
                    <strong>${mpDef.icon} ${esc(activeMp.title)} · ${activeMp.mode === 'cooperative' ? 'Cooperative Build' : 'International Race'}</strong>
                    <span class="insp-v">${activeMp.remainingTicks}t remaining · Target ${activeMp.targetProgress}</span>
                  </div>
                  <div class="insp-k">${esc(activeMp.summary)}${pactNames ? ` · Joint Pact: <strong>${esc(pactNames)}</strong>` : ''}</div>
                  ${progressBarsHtml}
                  ${activeMp.mode === 'cooperative' ? `<div class="insp-k" style="margin-top:4px;">Joint Combined Total: <strong>${Math.min(activeMp.targetProgress, Math.round(totalProg))}/${activeMp.targetProgress}</strong></div>` : ''}
                  ${milestonesHtml}
                  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
                    <button type="button" class="primary-btn" data-mp-contrib="gold" ${canFundGold ? '' : 'disabled'}>🪙 Fund Engineering (${MEGAPROJECT_CONTRIB_GOLD_COST}🪙 · +18 prog)</button>
                    <button type="button" class="secondary-btn" data-mp-contrib="materials" ${canFundMat ? '' : 'disabled'}>🧱 Ship Materials (${MEGAPROJECT_CONTRIB_WOOD_COST}🪵/${MEGAPROJECT_CONTRIB_STONE_COST}🪨 · +22 prog)</button>
                    <button type="button" class="secondary-btn" data-mp-contrib="lore" ${canFundLore ? '' : 'disabled'}>🔬 Commit Research (${MEGAPROJECT_CONTRIB_LORE_COST}📚 · +20 prog)</button>
                  </div>
                  ${pactBtnsHtml}
                </div>`;
              })()
            : `<div class="regional-grid" style="margin-top:6px;">
                ${REGIONAL_MEGAPROJECT_ORDER.map((kind) => {
                  const def = REGIONAL_MEGAPROJECT_DEFS[kind];
                  const eraOk = chosen.era >= def.minEra || state.infiniteMana;
                  const canLaunch = eraOk && livingRivals.length > 0;
                  const rewardHint =
                    kind === 'worlds_fair_expo'
                      ? 'Reward: +140🪙, +55📚, +25⚡, +8t Street Festival & +16% Expo Charter'
                      : kind === 'cross_border_hsr'
                        ? 'Reward: +85🪙, +30📚, +10♥ Trust, +12% Transit Charter & lasting Corridor Trade boost'
                        : kind === 'clean_energy_grid'
                          ? 'Reward: +120🪙, +45📚, +12♥ Trust, +14% Green Grid Charter & carbon reduction boost'
                          : kind === 'continental_games'
                            ? 'Reward: +160🪙, +45📚, +25⚡, +10t Street Festival & +18% Tourism Magnet boost'
                            : 'Milestones: Orbital (+45🪙/+25📚) · Lunar (+70🪙/+40📚) · Station (+130🪙/+65📚)';
                  return `<div class="regional-card">
                    <strong>${def.icon} ${esc(def.title)}</strong>
                    <div class="insp-k">${esc(def.summary)}</div>
                    <div class="insp-k" style="margin-top:3px;color:#93c5fd;">${esc(rewardHint)}</div>
                    <div class="insp-k" style="margin-top:4px;">Mode: <strong>${def.mode === 'cooperative' ? 'Cooperative' : 'Contested'}</strong> · Min Era: Age ${def.minEra} · ${def.totalTicks}t${livingRivals.length === 0 ? ' · Requires ≥1 living rival' : ''}</div>
                    <button type="button" class="primary-btn" style="margin-top:6px;" data-mp-launch="${kind}" ${canLaunch ? '' : 'disabled'}>Launch Initiative</button>
                  </div>`;
                }).join('')}
              </div>`
        }
        ${
          completedMps.length > 0
            ? `<div class="insp-k" style="margin-top:6px;">Archive: ${completedMps
                .slice(-3)
                .map((c) => `${REGIONAL_MEGAPROJECT_DEFS[c.kind].icon} ${esc(c.title)} (${c.succeeded ? (c.winnerCivId ? esc(state.getCiv(c.winnerCivId)?.name ?? 'Complete') : 'Completed') : 'Expired'}, Yr ${c.completedYear})`)
                .join(' · ')}</div>`
            : ''
        }
      </section>
    `;

  return (
    patronSection + victorySection + megaprojectSectionHtml + competitionBannerHtml + regionalSection + relicSection + civSections
  );
}

export interface OraclesViewParams {
  state: WorldState;
  chosen: Civilization;
  factionStandingsHtml: string;
}

export function renderOraclesViewHtml(params: OraclesViewParams): string {
  const { state, chosen, factionStandingsHtml } = params;
  const reports = state.getOracles();
  const petition = state.pendingPetition;
  const dealsEff = computeActiveDealsEffects(chosen);
  const activeSet = new Set(dealsEff.activeIds);

  const petitionHtml = petition
    ? `<div class="advisor-card deal" style="border:1px solid var(--gold);background:rgba(120,53,15,0.22);margin-bottom:10px;padding:10px;border-radius:8px;">
          <div class="advisor-top">
            <strong>📋 Advisor Petition: ${esc(petition.title)}</strong>
            <span class="insp-k">${esc(petition.advisorName)} (${esc(petition.advisorRole)})</span>
          </div>
          <p style="margin:4px 0;">${esc(petition.description)}</p>
          <div class="insp-k" style="color:#86efac;">Upside: ${esc(petition.upsideSummary)}</div>
          <div class="insp-k" style="color:#fdba74;margin-bottom:6px;">Tradeoff: ${esc(petition.downsideSummary)}</div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="primary-btn" data-deal-accept="${petition.dealId}">Sign Charter</button>
            <button type="button" class="secondary-btn" id="btn-decline-petition">Decline</button>
          </div>
        </div>`
    : '';

  const dealsHtml = `
      <section class="modal-section" style="margin-bottom:10px;">
        <div class="advisor-top" style="margin-bottom:6px;">
          <strong>💼 Municipal Business Deals &amp; Charters (${activeSet.size}/6 active · ${dealsEff.goldPerTick >= 0 ? '+' : ''}${dealsEff.goldPerTick.toFixed(1)}🪙/t)</strong>
        </div>
        <div class="regional-grid">
          ${BUSINESS_DEAL_ORDER.map((id) => {
            const def = BUSINESS_DEAL_DEFS[id];
            const isActive = activeSet.has(id);
            const eraOk = state.infiniteMana || chosen.era >= def.minEra;
            return `<div class="regional-card" style="${isActive ? 'border-color:var(--gold);' : ''}">
              <strong>${esc(def.title)}</strong>
              <div class="insp-k" style="color:#86efac;">${esc(def.upsideSummary)}</div>
              <div class="insp-k" style="color:#fdba74;">${esc(def.downsideSummary)}</div>
              <div style="margin-top:6px;">
                ${
                  isActive
                    ? `<button type="button" class="secondary-btn" data-deal-cancel="${id}">Repeal (-25% buyout)</button>`
                    : `<button type="button" class="primary-btn" data-deal-accept="${id}" ${eraOk ? '' : 'disabled'}>${eraOk ? `Sign (+${def.upfrontGold}🪙)` : `Requires Age ${def.minEra}`}</button>`
                }
              </div>
            </div>`;
          }).join('')}
        </div>
      </section>
    `;

  const dilemma = state.activeDilemma;
  const dilemmaHtml = dilemma
    ? `<div class="advisor-card deal" style="border:1px solid ${dilemma.isCrisis ? '#f87171' : 'var(--gold)'};background:${dilemma.isCrisis ? 'rgba(127,29,29,0.28)' : 'rgba(120,53,15,0.28)'};margin-bottom:10px;padding:10px;border-radius:8px;">
          <div class="advisor-top">
            <strong>${dilemma.isCrisis ? '🚨 Council Crisis' : '⚖️ Civic Dilemma Pending'}: ${esc(dilemma.title)}</strong>
            <span class="insp-k">${dilemma.isCrisis ? (dilemma.severity === 'urgent' ? 'Urgent Crisis' : 'Council Alert') : 'Civic Decree'}</span>
          </div>
          <p style="margin:4px 0;">${esc(dilemma.description)}</p>
          <div style="display:flex;gap:8px;margin-top:6px;">
            <button type="button" class="primary-btn" id="btn-open-pending-dilemma">${dilemma.isCrisis ? 'Convene Council' : 'Address Dilemma'}</button>
          </div>
        </div>`
    : '';

  const charterBuffs = (chosen.activeCharterBuffs ?? []).filter((b) => b.remainingTicks > 0);
  const oraclesFactionsHtml = `
      <section class="modal-section" style="margin-bottom:10px;">
        <div class="advisor-top">
          <strong>🏛️ Living Civic Factions &amp; Council Standing</strong>
          <span class="insp-k">${charterBuffs.length} Active Charter(s)</span>
        </div>
        ${factionStandingsHtml}
      </section>
    `;

  return (
    dilemmaHtml +
    petitionHtml +
    oraclesFactionsHtml +
    dealsHtml +
    reports
      .map(
        (r) => `<div class="advisor-card ${r.status}">
            <div class="advisor-top">
              <strong>${esc(r.name)} <span class="insp-k">(${esc(r.role)})</span></strong>
              ${
                r.focusTile
                  ? `<button type="button" class="secondary-btn" data-focus-x="${r.focusTile.x}" data-focus-y="${r.focusTile.y}">Jump to Site</button>`
                  : ''
              }
            </div>
            <p style="margin:4px 0;">${esc(r.summary)}</p>
            <ul style="margin:4px 0 0 18px;padding:0;color:#94a3b8;font-size:12px;">
              ${r.details.map((d) => `<li>${esc(d)}</li>`).join('')}
            </ul>
          </div>`
      )
      .join('')
  );
}

export interface MiraclesViewParams {
  state: WorldState;
  chosen: Civilization;
}

export function renderMiraclesViewHtml(params: MiraclesViewParams): string {
  const { state, chosen } = params;
  const center = chosen.capital ?? { x: Math.floor(MAP_SIZE / 2), y: Math.floor(MAP_SIZE / 2) };
  const bossCount = state.units.filter(
    (u) => u.role === 'dragon' || u.role === 'behemoth' || u.role === 'kraken'
  ).length;
  const tension = state.getWorldTension();
  const tierDef = WorldState.WORLD_TENSION_TIER_DEFS[tension.tier];
  const activePacing = state.warfarePacingMode;
  const activePacingDef = WorldState.WARFARE_PACING_DEFS[activePacing];
  const scoutAlert = state.pendingScoutAlert;

  return `
      <p style="margin:0;color:#94a3b8;">
        Channel immediate divine miracles around <strong>${esc(chosen.name)}</strong> (${center.x}, ${center.y}), or unleash mythic trials!
        Current active mythic bosses: <strong>${bossCount}</strong>.
      </p>
      ${
        scoutAlert
          ? `<div class="ord-row" style="border-color:#ef4444;background:rgba(239,68,68,0.14);margin-top:8px;">
              <div>
                <strong style="color:#fca5a5;">🔭 SCOUT WARNING (${esc(scoutAlert.direction)})</strong>
                <div class="insp-k">Hostile <strong>${esc(scoutAlert.kind)}</strong> (~${scoutAlert.estimatedStrength} strength) arriving in <strong>${scoutAlert.ticksUntilArrival} tick(s)</strong>! Raise Garrison Deterrence to push Tension &lt; 25 or rally squads.</div>
              </div>
            </div>`
          : ''
      }
      <section class="modal-section" style="margin-top:10px;">
        <div class="advisor-top">
          <strong>🛡️ Warfare &amp; Threat Pacing Mode</strong>
          <span class="insp-k" style="color:${tierDef.color};font-weight:600;">${tierDef.icon} World Tension: ${tension.score}/100 (${esc(tierDef.label)}) · Deterrence: -${tension.garrisonDeterrence}</span>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
          ${WorldState.WARFARE_PACING_ORDER.map((mode) => {
            const def = WorldState.WARFARE_PACING_DEFS[mode];
            const btnClass = mode === activePacing ? 'primary-btn' : 'secondary-btn';
            return `<button type="button" class="${btnClass}" data-miracles-pacing-mode="${mode}">${def.icon} ${esc(def.shortLabel)}</button>`;
          }).join('')}
        </div>
        <div class="insp-k" style="margin-top:6px;">
          <strong>${esc(activePacingDef.label)}:</strong> ${esc(activePacingDef.summary)}
        </div>
        <div class="insp-k" style="margin-top:3px;">
          Wealth Exposure: +${tension.unprotectedWealthFactor} · Diplomatic Friction: +${tension.diplomaticFrictionFactor} · Garrison Deterrence: -${tension.garrisonDeterrence} — ${esc(tension.driverSummary)}
        </div>
      </section>
      <div class="disaster-grid">
        ${(
          [
            { tool: 'summon_avatar', icon: '🪽', cls: 'primary-btn', label: () => 'Summon Divine Avatar' },
            { tool: 'sun_inspire', icon: '☀️', cls: 'primary-btn', label: () => 'Golden Age Inspiration' },
            { tool: 'rain_cloud', icon: '🌧️', cls: 'primary-btn', label: () => 'Quench & Rain Cloud' },
            { tool: 'spark_settlers', icon: '✨', cls: 'primary-btn', label: (b: ReturnType<typeof getAspectMiracleBonus>) => `Spark ${3 + b.extraUnits} Citizens` },
            { tool: 'volcano', icon: '🌋', cls: 'danger-action-btn', label: () => 'Erupt Volcano' },
            { tool: 'meteor_strike', icon: '☄️', cls: 'danger-action-btn', label: () => 'Meteor Impact' },
            { tool: 'spawn_dragon', icon: '🐉', cls: 'danger-action-btn', label: () => 'Elder Fire Drake' },
            { tool: 'spawn_behemoth', icon: '🗿', cls: 'danger-action-btn', label: () => 'Stone Behemoth' },
            { tool: 'spawn_kraken', icon: '🐙', cls: 'danger-action-btn', label: () => 'Abyssal Sea Kraken' },
          ] as const
        )
          .map((item) => {
            const bonus = getAspectMiracleBonus(
              chosen.deityAspect ?? state.deityAspect ?? null,
              chosen.deityPerkTier ?? 1,
              item.tool
            );
            const effCost = miracleFaithCost(chosen, item.tool);
            const recharging = state.infiniteMana ? 0 : miracleRechargeRemaining(state.civs, item.tool, state.totalTicks);
            const price = recharging > 0 ? `⏳ ready in ${recharging} tick${recharging === 1 ? '' : 's'}` : `${effCost} ⚡`;
            return `<button type="button" class="${item.cls}" data-quick-power="${item.tool}" ${
              bonus.empowered ? `title="${esc(bonus.summary)}" style="box-shadow:0 0 0 1px rgba(251,191,36,0.55);"` : ''
            }>${item.icon} ${bonus.empowered ? '✨ ' : ''}${esc(item.label(bonus))} (${price})</button>`;
          })
          .join('')}
      </div>
      <section class="modal-section" style="margin-top:10px;">
        <div class="advisor-top">
          <strong>🚨 Timed Invasion Trials (Drop Champion War Relics)</strong>
          <span class="insp-k">Slay the Warlord / Titan to claim a War Relic!</span>
        </div>
        <div class="disaster-grid" style="margin-top:6px;">
          <button type="button" class="danger-action-btn" data-trigger-invasion="raider_fleet">🏴‍☠️ Corsair Armada Raid</button>
          <button type="button" class="danger-action-btn" data-trigger-invasion="warband">🔥 Iron Horde Warband</button>
          <button type="button" class="danger-action-btn" data-trigger-invasion="titan_siege">⚡ Mythic Titan Siege</button>
        </div>
      </section>
      <div class="ord-row">
        <div>
          <strong>Daylight Time</strong>
          <div class="insp-k">Jump lighting between Dawn, High Noon, Sunset, or Starlit Night.</div>
        </div>
        <div style="display:flex;gap:4px;">
          <button type="button" class="secondary-btn" data-set-day="0.28">Noon</button>
          <button type="button" class="secondary-btn" data-set-day="0.76">Sunset</button>
          <button type="button" class="secondary-btn" data-set-day="0.96">Night</button>
        </div>
      </div>
    `;
}

export interface WorldViewParams {
  state: WorldState;
  /** Pre-rendered Saved Games section (kept in modals.ts so its slot-year label stays in modals.ts for calendarClockGuard). */
  savedGamesHtml: string;
  playModePickerHtml: string;
  presetCardsHtml: string;
}

export function renderWorldViewHtml(params: WorldViewParams): string {
  const { state, savedGamesHtml, playModePickerHtml, presetCardsHtml } = params;
  const tension = state.getWorldTension();
  const tierDef = WorldState.WORLD_TENSION_TIER_DEFS[tension.tier];
  const activePacing = state.warfarePacingMode;
  const activePacingDef = WorldState.WARFARE_PACING_DEFS[activePacing];
  const scoutAlert = state.pendingScoutAlert;
  const crisis = state.getCrisisSettings();
  const crisesMasterOn = crisis.enabled;
  const crisisNote = !crisesMasterOn
    ? 'Crises off — relaxed mode. No blackouts, stockouts, raids, AI wars on you or plagues.'
    : anyCrisisDisabled(state)
      ? `Some crises off — ${CRISIS_KINDS.filter((k) => !isCrisisEnabled(state, k)).length} of ${CRISIS_KINDS.length} disabled.`
      : 'All crises on (default).';
  const yearPreset = presetForYearLength(state.yearLengthTicks);
  const yearNote = yearPreset
    ? yearPreset.summary
    : `Custom: one season cycle every ${formatTicksAsRealTime(state.yearLengthTicks)}.`;

  return `
      <section class="modal-section">
        <h3>World Name</h3>
        <div style="display:flex;gap:8px;">
          <input type="text" id="world-name-input" class="text-input" value="${esc(state.worldName)}" maxlength="32" />
          <button type="button" id="btn-rename-world" class="primary-btn">Rename</button>
        </div>
      </section>

      ${savedGamesHtml}

      <!-- [review-fix] new-world picker moved up, right under Saved Games and above the pacing, crisis, calendar and scenario sections, so it is not buried at the bottom -->
      <section class="modal-section">
        <h3>Generate New ${MAP_SIZE}×${MAP_SIZE} World (${(MAP_SIZE * MAP_SIZE).toLocaleString()} Tiles)</h3>
        ${playModePickerHtml}
        <div class="preset-grid">
          <button type="button" id="btn-load-sc3k-showcase" class="primary-btn">🏙️ SimCity 3000 Showcase Metropolis</button>
          ${presetCardsHtml /* [feat-worldgen-terraform] picker with map thumbnails */}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px;">
          <button type="button" id="btn-reroll-world-seed" class="mini-btn" title="Roll a new map shape for every preset">🎲 New map shapes</button>
          <button type="button" id="btn-open-map-studio" class="primary-btn">🗺️ Open Map Generator Studio…</button>
        </div>
      </section>

      <section class="modal-section">
        <h3>🛡️ Warfare &amp; Threat Pacing Mode</h3>
        ${
          scoutAlert
            ? `<div class="ord-row" style="border-color:#ef4444;background:rgba(239,68,68,0.14);margin-bottom:8px;">
                <div>
                  <strong style="color:#fca5a5;">🔭 SCOUT WARNING (${esc(scoutAlert.direction)})</strong>
                  <div class="insp-k">Hostile <strong>${esc(scoutAlert.kind)}</strong> (~${scoutAlert.estimatedStrength} strength) arriving in <strong>${scoutAlert.ticksUntilArrival} tick(s)</strong>!</div>
                </div>
              </div>`
            : ''
        }
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${WorldState.WARFARE_PACING_ORDER.map((mode) => {
            const def = WorldState.WARFARE_PACING_DEFS[mode];
            const btnClass = mode === activePacing ? 'primary-btn' : 'secondary-btn';
            return `<button type="button" class="${btnClass}" data-world-pacing-mode="${mode}">${def.icon} ${esc(def.shortLabel)}</button>`;
          }).join('')}
        </div>
        <div class="insp-k" style="margin-top:6px;">
          <strong style="color:${tierDef.color};">${tierDef.icon} World Tension: ${tension.score}/100 (${esc(tierDef.label)})</strong>
          · Unprotected Wealth: +${tension.unprotectedWealthFactor}
          · Diplomatic Friction: +${tension.diplomaticFrictionFactor}
          · Garrison Deterrence: -${tension.garrisonDeterrence}
        </div>
        <div class="insp-k" style="margin-top:3px;">
          ${esc(tension.driverSummary)} — <em>${esc(activePacingDef.summary)}</em>
        </div>
      </section>

      <section class="modal-section">
        <h3>🌿 Crises</h3>
        <div class="ord-row">
          <div>
            <strong>All Crises (master switch)</strong>
            <div class="insp-k">Off removes the penalties too, not just the warnings, for every civ. Overrides the switches below.</div>
          </div>
          <button type="button" class="${crisesMasterOn ? 'primary-btn' : 'secondary-btn'}" data-crisis-master="1" aria-pressed="${crisesMasterOn ? 'true' : 'false'}">${crisesMasterOn ? 'On' : 'Off'}</button>
        </div>
        <div class="insp-k" style="margin:4px 0 6px;color:${crisesMasterOn && !anyCrisisDisabled(state) ? '#94a3b8' : '#4ade80'};font-weight:600;">${esc(crisisNote)}</div>
        ${CRISIS_KINDS.map((kind) => {
          const def = CRISIS_DEFS[kind];
          const own = crisis[kind];
          return `<div class="ord-row${crisesMasterOn ? '' : ' crisis-row-muted'}">
            <div>
              <strong>${esc(def.label)}</strong>
              <div class="insp-k">${esc(def.summary)}</div>
            </div>
            <button type="button" class="${own ? 'primary-btn' : 'secondary-btn'}" data-crisis-kind="${kind}" aria-pressed="${own ? 'true' : 'false'}">${own ? 'On' : 'Off'}</button>
          </div>`;
        }).join('')}
      </section>

      <section class="modal-section">
        <h3>📅 Calendar Pace</h3>
        <div class="insp-k">How long one season cycle (Spring → Winter) lasts at 1× speed. A longer cycle makes each season's effects last longer: seasonal power and water demand, harvest and growth bonuses stay in force for the whole season. The year number (one gameplay year every ${esc(formatTicksAsRealTime(state.paceYearTicks))}), raid timers, deal cooldowns and AI rivals keep their usual pace.</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
          ${YEAR_LENGTH_PRESETS.map((p) => {
            const on = p.ticks === state.yearLengthTicks;
            return `<button type="button" class="${on ? 'primary-btn' : 'secondary-btn'}" data-year-length="${p.ticks}" aria-pressed="${on ? 'true' : 'false'}"${state.activeScenario ? ' disabled' : ''}>${esc(p.label)}</button>`;
          }).join('')}
        </div>
        <div class="insp-k" style="margin-top:4px;">${esc(yearNote)} Today: <strong>${esc(formatGameDate(state.paceYear, state.season))}</strong>.</div>
        <div class="insp-k">${state.activeScenario ? 'Scenarios always run on the Classic 12-tick season cycle and 12-tick years, so this setting is locked while one is active.' : 'Scenarios always run on the Classic year. Otherwise your choice is remembered on this device and used for every world you start or load, saves included.'}</div>
      </section>

      <section class="modal-section">
        <h3>Curated Urban &amp; Transit Scenarios</h3>
        <div class="regional-grid">
          ${SCENARIO_ORDER.map((sid) => {
            const scDef = SCENARIO_DEFS[sid];
            return `<div class="regional-card">
              <strong>🏆 ${esc(scDef.title)}</strong>
              <div class="insp-k">${esc(scDef.summary)}</div>
              <div class="insp-k" style="margin-top:4px;">${esc(scenarioDurationLabel(scDef))} limit (at 1×) · +${scDef.startingGoldBonus}🪙 Grant</div>
              <button type="button" class="primary-btn" style="margin-top:6px;" data-scenario-id="${sid}">Launch Scenario</button>
            </div>`;
          }).join('')}
        </div>
      </section>


    `;
}
