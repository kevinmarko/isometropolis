import { describeCalendarSpan } from '../sim/calendar.ts';
import { accordCooldownWords, climateAccordRefusal, climateOfferFrom } from '../sim/climateDiplomacy.ts';
import {
  CLIMATE_ACCORD,
  type PledgeStatus,
  accordSmokeWords,
  leavingBreaksPromise,
  pledgeStatus,
  realmNetCarbon,
} from '../sim/climatePledge.ts';
import { carbonTariffEffect, getStandingWith } from '../sim/diplomacy.ts';
import type { Civilization, WorldContext } from '../types.ts';

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const signed = (v: number): string => `${v > 0 ? '+' : ''}${v.toFixed(1)}`;

const GOOD = '#4ade80';
const BUSY = '#fbbf24';
const BAD = '#f87171';

/** "keeping its promise", "still cutting, 5 months left", "over its promise: 3 months until the accord ends". */
export function pledgeWords(status: PledgeStatus, whose: 'its' | 'your', paceYearTicks: number): { text: string; color: string } {
  const left = describeCalendarSpan(status.ticksLeft, paceYearTicks);
  switch (status.state) {
    case 'kept':
      return { text: `keeping ${whose} promise`, color: GOOD };
    case 'cutting':
      return { text: `still cutting, ${left} left`, color: BUSY };
    case 'behind':
      return { text: `over ${whose} promise`, color: BAD };
    case 'warned':
      return { text: `over ${whose} promise: ${left} until the accord ends`, color: BAD };
  }
}

/** The climate lines on a rival's card: both cities' carbon, and either how the accord is being kept or what stands in its way. */
export function climateCardHtml(ctx: WorldContext, me: Civilization, rival: Civilization): string {
  if (!rival.isAlive || !ctx.seaLevelReport?.byCiv?.[rival.id]) return '';
  const row = (inner: string): string => `<div class="insp-k" style="margin-top:3px;">${inner}</div>`;
  const taxed = getStandingWith(rival, me.id).carbonTariffActive
    ? row(
        `🏭 ${esc(rival.name)} answered with a Carbon Tariff on you: <strong style="color:${BAD}">-${Math.round(
          carbonTariffEffect(realmNetCarbon(ctx, rival.id), realmNetCarbon(ctx, me.id)).targetCutPct
        )}%</strong> of your take from shared trade routes. Lift yours and it lifts its own.`
      )
    : '';
  const mine = pledgeStatus(ctx, me, getStandingWith(me, rival.id));
  const theirs = pledgeStatus(ctx, rival, getStandingWith(rival, me.id));
  if (mine && theirs) {
    const line = (name: string, s: PledgeStatus, whose: 'its' | 'your'): string => {
      const w = pledgeWords(s, whose, ctx.paceYearTicks);
      return row(
        `🌿 ${esc(name)}: <strong>${signed(s.net)}</strong> carbon a tick, promised ${signed(s.limit)} or less · <strong style="color:${w.color}">${w.text}</strong>`
      );
    };
    return line(rival.name, theirs, 'its') + line('Your city', mine, 'your') + taxed;
  }
  const carbon = `🌿 Carbon a tick: ${esc(rival.name)} <strong>${signed(realmNetCarbon(ctx, rival.id))}</strong>, your city <strong>${signed(realmNetCarbon(ctx, me.id))}</strong>`;
  if (climateOfferFrom(ctx, rival.id)) {
    return (
      row(`${carbon}. <strong style="color:${GOOD}">${esc(rival.name)} offers you a Climate Accord.</strong>`) +
      `<div style="margin-top:4px;"><button type="button" class="primary-btn" data-climate-offer="${rival.id}">🌿 Read the offer</button></div>${taxed}`
    );
  }
  const refusal = climateAccordRefusal(ctx, me.id, rival.id);
  return row(`${carbon}. ${esc(refusal ?? `${rival.name} is ready to sign a Climate Accord.`)}`) + taxed;
}

/** The Climate Accord button on a rival's card. */
export function accordButton(
  ctx: WorldContext,
  me: Civilization,
  rival: Civilization
): { label: string; title: string; disabled: boolean } {
  const standing = getStandingWith(me, rival.id);
  if (standing.climateAccordActive) {
    const title = leavingBreaksPromise(pledgeStatus(ctx, me, standing))
      ? `End the Climate Accord. You are over your limit, so leaving now breaks your promise: ${CLIMATE_ACCORD.brokenTrust} Trust, ` +
        `and ${rival.name} will not sign again for ${describeCalendarSpan(CLIMATE_ACCORD.brokenMemoryTicks, ctx.paceYearTicks)}.`
      : 'End the Climate Accord (-5 Trust)';
    return { label: 'Climate Accord ✓', title, disabled: false };
  }
  const cooldown = standing.climateAccordCooldown ?? 0;
  if (cooldown > 0) {
    const title = accordCooldownWords(ctx, me, rival)!;
    return { label: `Climate Accord (${cooldown}t)`, title, disabled: true };
  }
  const refusal = climateAccordRefusal(ctx, me.id, rival.id);
  if (refusal) return { label: 'Climate Accord', title: refusal, disabled: true };
  const span = describeCalendarSpan(CLIMATE_ACCORD.spanTicks, ctx.paceYearTicks);
  return {
    label: 'Climate Accord',
    title:
      `Sign a Climate Accord: both cities promise to cut their carbon by ${Math.round(CLIMATE_ACCORD.firstCut * 100)}% within ${span} ` +
      `and by ${Math.round(CLIMATE_ACCORD.maxCut * 100)}% over time. ${accordSmokeWords(me, rival)}. Trade between you earns 8% more.`,
    disabled: false,
  };
}
