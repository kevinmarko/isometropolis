/**
 * Rivals take part in climate diplomacy: they offer accords, refuse them with a reason, hold each side to its promise
 * (see `climatePledge.ts` for what is promised) and may answer a Carbon Tariff with one of their own.
 *
 * One pair of realms is looked at per tick, picked by `totalTicks`, and every "maybe" is a hash of the tick and the
 * pair, so nothing here draws from `ctx.rng()` and the same save always plays out the same way.
 */
import type { BilateralStanding, Civilization, CivicDilemma, WorldContext } from '../types.ts';
import { describeCalendarSpan } from './calendar.ts';
import {
  CLIMATE_ACCORD,
  accordLimit,
  accordSmokeWords,
  brokePromiseLately,
  pledgeStatus,
  realmNetCarbon,
} from './climatePledge.ts';
import {
  adjustBilateralTrust,
  carbonTariffEffect,
  getStandingWith,
  toggleCarbonTariffBetween,
  toggleClimateAccordBetween,
} from './diplomacy.ts';
import { SEA_LEVEL_ADVISORY_CM, SEA_LEVEL_KING_TIDE_CM } from './seaLevel.ts';
import { hashedRoll } from './vacancy.ts';

export const CLIMATE_DIPLOMACY = {
  /** Trust needed to sign at all. */
  minTrust: 42,
  /** Trust a rival wants before it offers an accord itself. */
  offerTrust: 60,
  /** Net carbon from which a city counts as a heavy polluter (its push on the sea tops out near 14). */
  heavyNet: 12,
  /** Trust needed when either side is a heavy polluter, and when a tariff or the sea presses the one that is asked. */
  heavyTrust: 75,
  pressedTrust: 55,
  /** Net carbon at least one side must make before anybody raises the subject. */
  minCarbonToTalk: 3,
  /**
   * Rivals settle it among themselves only once king tides reach the shore. Two rivals that keep their word all but
   * stop the sea, so if they signed early nobody would ever see it rise; until then it is up to the player to bring
   * them round (a peaceful rival asks the player at any time).
   */
  rivalsTalkSeaCm: SEA_LEVEL_KING_TIDE_CM,
  /** Chance per tick that a willing rival makes its offer. */
  offerChancePerTick: 0.03,
  /** Ticks before the same rival asks again, whatever the answer was. */
  offerCooldownTicks: 192,
  /** Ticks an offer to the player stays open. */
  offerOpenTicks: 48,
  tariffAnswerCooldownTicks: 96,
} as const;

/** How likely a rival is to answer a tariff in kind, by temper. */
const TARIFF_ANSWER_CHANCE: Record<Civilization['doctrine'], number> = { conquest: 0.75, balanced: 0.4, peaceful: 0.15 };

const OFFER_ID = 'climate_offer:';
const ACCEPT_OFFER = 'accept_climate_offer';
const DECLINE_OFFER = 'decline_climate_offer';

const signed = (v: number): string => `${v > 0 ? '+' : ''}${v.toFixed(1)}`;

function atWar(a: Civilization, b: Civilization): boolean {
  return a.relations[b.id] === 'war' || b.relations[a.id] === 'war';
}

function mutualTrust(a: Civilization, b: Civilization): number {
  return Math.min(getStandingWith(a, b.id).trust, getStandingWith(b, a.id).trust);
}

function accordBetween(a: Civilization, b: Civilization): boolean {
  return Boolean(getStandingWith(a, b.id).climateAccordActive || getStandingWith(b, a.id).climateAccordActive);
}

/** Changes `civ`'s own standing with `otherId`; keys set to undefined are removed. */
function patchStanding(civ: Civilization, otherId: number, patch: Partial<BilateralStanding>): void {
  const next = { ...getStandingWith(civ, otherId), ...patch };
  for (const key of Object.keys(patch) as (keyof BilateralStanding)[]) if (patch[key] === undefined) delete next[key];
  (civ.diplomacyStandings ??= {})[otherId] = next;
}

/** What stands in the way of signing, however willing both sides are (the cooldown aside); null when nothing does. */
function signingBlock(from: Civilization, to: Civilization): string | null {
  if (!from.isAlive || !to.isAlive || from.id === to.id) return 'There is nobody to sign with.';
  if (atWar(from, to)) return 'Cannot sign a Climate Accord during war.';
  if (mutualTrust(from, to) < CLIMATE_DIPLOMACY.minTrust) {
    return `Need ${CLIMATE_DIPLOMACY.minTrust}+ Trust with ${to.name} to sign a Climate Accord.`;
  }
  const blocked = [getStandingWith(from, to.id), getStandingWith(to, from.id)].some(
    (st) => st.sanctionActive || st.embargoActive || st.playerEmbargoActive
  );
  return blocked ? `${to.name} will not sign while trade between you is blocked. Lift the embargo or sanctions first.` : null;
}

/** When talks reopen after an accord between the two ended; null when they are open. */
export function accordCooldownWords(
  ctx: Pick<WorldContext, 'paceYearTicks'>,
  from: Civilization,
  to: Civilization
): string | null {
  const left = Math.max(
    getStandingWith(from, to.id).climateAccordCooldown ?? 0,
    getStandingWith(to, from.id).climateAccordCooldown ?? 0
  );
  return left > 0 ? `Climate talks with ${to.name} reopen in ${describeCalendarSpan(left, ctx.paceYearTicks)}.` : null;
}

/** Would `to` sign a Climate Accord that `from` proposes? The reason is written for the player. */
export function willAcceptClimateAccord(
  ctx: WorldContext,
  from: Civilization,
  to: Civilization
): { accept: boolean; reason: string } {
  const no = (reason: string): { accept: boolean; reason: string } => ({ accept: false, reason });
  const you = from.id === ctx.chosenCivId;
  const them = you ? 'you' : from.name;
  const block = signingBlock(from, to);
  if (block) return no(block);

  const mine = getStandingWith(from, to.id);
  const trust = mutualTrust(from, to);
  const now = ctx.totalTicks ?? 0;
  if (brokePromiseLately(mine, now)) {
    const left = mine.climateAccordBrokenTick! + CLIMATE_ACCORD.brokenMemoryTicks - now;
    const wait = describeCalendarSpan(left, ctx.paceYearTicks);
    return no(`${you ? 'You' : from.name} did not keep the last climate promise to ${to.name}. Ask again in ${wait}.`);
  }
  const reopens = accordCooldownWords(ctx, from, to);
  if (reopens) return no(reopens);

  const sea = ctx.seaLevelCm ?? 0;
  const tariffed = Boolean(mine.carbonTariffActive);
  const exposed = (ctx.seaLevelReport?.byCiv?.[to.id]?.vulnerableCoastalTiles ?? 0) > 0;
  if (to.doctrine === 'conquest' && !tariffed && !(sea >= SEA_LEVEL_KING_TIDE_CM && exposed)) {
    return no(
      `${to.name} cares about conquest, not the sea. A Carbon Tariff, or king tides on its own coast, could change its mind.`
    );
  }

  const fromNet = realmNetCarbon(ctx, from.id);
  const toNet = realmNetCarbon(ctx, to.id);
  const pressed = tariffed || (sea >= SEA_LEVEL_ADVISORY_CM && exposed);
  const needed = pressed ? CLIMATE_DIPLOMACY.pressedTrust : CLIMATE_DIPLOMACY.heavyTrust;
  if (trust < needed) {
    if (toNet >= CLIMATE_DIPLOMACY.heavyNet) {
      const how = pressed ? '' : ', or put a Carbon Tariff on it';
      return no(
        `${to.name} burns too much to promise a cut (${signed(toNet)} carbon a tick). Raise trust from ${trust} to ${needed}${how}.`
      );
    }
    if (fromNet >= CLIMATE_DIPLOMACY.heavyNet && fromNet > toNet * 2) {
      const whose = you ? 'your city' : from.name;
      return no(
        `${to.name} wants ${them} to cut first: ${whose} makes ${signed(fromNet)} carbon a tick, ${to.name} ${signed(toNet)}. ` +
          `Get under +${CLIMATE_DIPLOMACY.heavyNet}, or raise trust from ${trust} to ${needed}.`
      );
    }
  }
  return { accept: true, reason: `${to.name} is ready to sign.` };
}

/** Why the player's proposal to `targetId` is turned down, or null when it can go ahead (or when it ends an accord). */
export function climateAccordRefusal(ctx: WorldContext, actorId: number, targetId: number): string | null {
  const from = ctx.getCiv(actorId);
  const to = ctx.getCiv(targetId);
  if (!from || !to || from.id === to.id || accordBetween(from, to)) return null;
  // A rival that has asked is not going to refuse its own offer, but what bars any signature still does.
  if (from.id === ctx.chosenCivId && climateOfferFrom(ctx, to.id)) {
    return signingBlock(from, to) ?? accordCooldownWords(ctx, from, to);
  }
  const answer = willAcceptClimateAccord(ctx, from, to);
  return answer.accept ? null : answer.reason;
}

/** The open offer from this rival to the player, if there is one. */
export function climateOfferFrom(ctx: Pick<WorldContext, 'pendingDilemmas'>, rivalId: number): CivicDilemma | undefined {
  const prefix = `${OFFER_ID}${rivalId}:`;
  return ctx.pendingDilemmas?.find((d) => d.kind === 'climate_offer' && d.id.startsWith(prefix));
}

function offerParts(offer: CivicDilemma): { rivalId: number; madeAt: number } {
  const [, rivalId, madeAt] = offer.id.split(':');
  return { rivalId: Number(rivalId), madeAt: Number(madeAt) };
}

/** Takes back offers that lapsed, were overtaken by a signed accord, or no longer make sense. */
export function withdrawStaleClimateOffers(ctx: WorldContext): void {
  const queue = ctx.pendingDilemmas;
  if (!queue || !queue.some((d) => d.kind === 'climate_offer')) return;
  const me = ctx.getCiv(ctx.chosenCivId);
  for (let i = queue.length - 1; i >= 0; i--) {
    if (queue[i].kind !== 'climate_offer') continue;
    const { rivalId, madeAt } = offerParts(queue[i]);
    const rival = ctx.getCiv(rivalId);
    const live =
      me?.isAlive &&
      rival?.isAlive &&
      Number.isFinite(madeAt) &&
      ctx.totalTicks >= madeAt &&
      !atWar(me, rival) &&
      !accordBetween(me, rival) &&
      mutualTrust(me, rival) >= CLIMATE_DIPLOMACY.minTrust &&
      ctx.totalTicks - madeAt < CLIMATE_DIPLOMACY.offerOpenTicks;
    if (!live) queue.splice(i, 1);
  }
  ctx.activeDilemma = queue[0] ?? null;
}

/**
 * Why pressing Sign on this offer card can no longer sign anything (war, lost trust, blocked trade, a cooldown since
 * it was made), in words for the player; null when it can, or when the choice is not Sign.
 */
export function climateOfferBlock(
  ctx: Pick<WorldContext, 'chosenCivId' | 'getCiv' | 'paceYearTicks'>,
  offer: CivicDilemma,
  choiceId: string
): string | null {
  if (offer.kind !== 'climate_offer' || choiceId !== ACCEPT_OFFER) return null;
  const me = ctx.getCiv(ctx.chosenCivId);
  const rival = ctx.getCiv(offerParts(offer).rivalId);
  const why =
    !me || !rival
      ? 'There is nobody to sign with.'
      : accordBetween(me, rival)
        ? `You already have a Climate Accord with ${rival.name}.`
        : (signingBlock(me, rival) ?? accordCooldownWords(ctx, me, rival));
  return why && `Nothing was signed, and ${rival?.name ?? 'the rival'}'s climate offer has been taken back. ${why}`;
}

/** Carries out the player's answer to an offer card. True when an accord was signed. */
export function answerClimateOffer(ctx: WorldContext, offer: CivicDilemma, choiceId: string): boolean {
  if (choiceId !== ACCEPT_OFFER) return false;
  const { rivalId, madeAt } = offerParts(offer);
  if (!Number.isFinite(rivalId) || !Number.isFinite(madeAt) || ctx.totalTicks - madeAt >= CLIMATE_DIPLOMACY.offerOpenTicks) {
    return false;
  }
  if (climateOfferBlock(ctx, offer, choiceId)) return false;
  return toggleClimateAccordOnce(ctx, ctx.chosenCivId, rivalId);
}

/** Signs, and never cancels an accord that is already there. */
function toggleClimateAccordOnce(ctx: WorldContext, fromId: number, toId: number): boolean {
  const from = ctx.getCiv(fromId);
  const to = ctx.getCiv(toId);
  if (!from || !to || accordBetween(from, to)) return false;
  return toggleClimateAccordBetween(ctx, fromId, toId).ok;
}

function buildOffer(ctx: WorldContext, rival: Civilization, me: Civilization): CivicDilemma {
  const rivalNet = realmNetCarbon(ctx, rival.id);
  const myNet = realmNetCarbon(ctx, me.id);
  const span = describeCalendarSpan(CLIMATE_ACCORD.spanTicks, ctx.paceYearTicks);
  const pct = Math.round(CLIMATE_ACCORD.firstCut * 100);
  const mostPct = Math.round(CLIMATE_ACCORD.maxCut * 100);
  const limit = accordLimit(myNet, me.population, 0);
  return {
    id: `${OFFER_ID}${rival.id}:${ctx.totalTicks}`,
    kind: 'climate_offer',
    title: `${rival.name} offers a Climate Accord`,
    description:
      `Both cities promise to cut their carbon by ${pct}% within ${span}, and by ${mostPct}% over time. ` +
      `${rival.name} makes ${signed(rivalNet)} a tick, your city ${signed(myNet)}. ` +
      `${accordSmokeWords(me, rival)}. Trade between you earns 8% more. ` +
      `A city that does not keep its word gets one warning, then the accord ends and trust falls.`,
    choices: [
      {
        id: ACCEPT_OFFER,
        label: 'Sign the accord',
        summary:
          myNet <= limit
            ? `Your city already keeps to its limit of ${signed(limit)} a tick. Stay under it as you grow.`
            : `Your city must get down to ${signed(limit)} a tick within ${span}: swap coal and gas for wind, solar or nuclear.`,
      },
      { id: DECLINE_OFFER, label: 'Decline', summary: `No promise, no hard feelings. ${rival.name} may ask again later.` },
    ],
  };
}

/**
 * Rewrites a waiting offer's words as the player opens it. It may have waited while both cities' carbon moved, and each
 * promise is measured from the day of signing. The offer keeps its id, so it lapses when it would have.
 */
export function refreshClimateOffer(ctx: WorldContext, dilemma: CivicDilemma): CivicDilemma {
  if (dilemma.kind !== 'climate_offer') return dilemma;
  const queued = ctx.pendingDilemmas?.find((d) => d.id === dilemma.id);
  const me = ctx.getCiv(ctx.chosenCivId);
  const rival = queued && ctx.getCiv(offerParts(queued).rivalId);
  if (!queued || !me || !rival) return dilemma;
  const { description, choices } = buildOffer(ctx, rival, me);
  Object.assign(queued, { description, choices });
  return queued;
}

/** Does `from` want an accord with `to` enough to bring it up? */
function wantsToOffer(ctx: WorldContext, from: Civilization, to: Civilization): boolean {
  if (from.id === ctx.chosenCivId || from.doctrine === 'conquest') return false;
  const cfg = CLIMATE_DIPLOMACY;
  const now = ctx.totalTicks;
  const st = getStandingWith(from, to.id);
  const back = getStandingWith(to, from.id);
  if (st.climateOfferTick !== undefined && now - st.climateOfferTick < cfg.offerCooldownTicks) return false;
  if ((st.climateAccordCooldown ?? 0) > 0 || (back.climateAccordCooldown ?? 0) > 0) return false;
  if (mutualTrust(from, to) < cfg.offerTrust || brokePromiseLately(back, now)) return false;
  const sea = ctx.seaLevelCm ?? 0;
  if (to.id !== ctx.chosenCivId && sea < cfg.rivalsTalkSeaCm) return false;
  // Balanced realms only worry once the sea is visibly up or a tariff bites.
  const worried = sea >= SEA_LEVEL_ADVISORY_CM || Boolean(back.carbonTariffActive);
  if (from.doctrine !== 'peaceful' && !worried) return false;
  const fromNet = realmNetCarbon(ctx, from.id);
  const toNet = realmNetCarbon(ctx, to.id);
  if (Math.max(fromNet, toNet) < cfg.minCarbonToTalk) return false;
  // The one that asks must be ready to sign as well.
  return willAcceptClimateAccord(ctx, to, from).accept;
}

function maybeOffer(ctx: WorldContext, from: Civilization, to: Civilization, pairs: number): boolean {
  if (!wantsToOffer(ctx, from, to)) return false;
  // Each pair comes round once every `pairs` ticks, so the chance grows with their number to keep the pace the same.
  const chance = Math.min(1, CLIMATE_DIPLOMACY.offerChancePerTick * pairs);
  if (hashedRoll(from.id, to.id, ctx.totalTicks, 4201) >= chance) return false;
  if (to.id === ctx.chosenCivId) {
    const queue = ctx.pendingDilemmas;
    if (!queue || climateOfferFrom(ctx, from.id)) return false;
    patchStanding(from, to.id, { climateOfferTick: ctx.totalTicks });
    // Behind any question that holds the council, ahead of a pledge that can wait a whole term.
    const pledge = queue.findIndex((d) => d.kind === 'campaign_plank');
    queue.splice(pledge < 0 ? queue.length : pledge, 0, buildOffer(ctx, from, to));
    ctx.activeDilemma = queue[0] ?? null;
    ctx.addChronicle(
      `🌿 ${from.name} offers you a Climate Accord. Answer on its card under Rival Civilizations, within ${describeCalendarSpan(
        CLIMATE_DIPLOMACY.offerOpenTicks,
        ctx.paceYearTicks
      )}.`,
      'info',
      from.capital ?? undefined
    );
    return true;
  }
  patchStanding(from, to.id, { climateOfferTick: ctx.totalTicks });
  if (!willAcceptClimateAccord(ctx, from, to).accept) return false;
  return toggleClimateAccordOnce(ctx, from.id, to.id);
}

/** Checks one side's promise. Returns true when it just broke the accord. */
function holdToPromise(ctx: WorldContext, civ: Civilization, other: Civilization): boolean {
  const now = ctx.totalTicks;
  let st = getStandingWith(civ, other.id);
  if (st.climateAccordSinceTick === undefined || st.climateAccordBaseline === undefined) {
    // Signed before promises existed: a fresh start from today's carbon.
    patchStanding(civ, other.id, {
      climateAccordSinceTick: st.climateAccordSinceTick ?? now,
      climateAccordBaseline: st.climateAccordBaseline ?? realmNetCarbon(ctx, civ.id),
    });
    st = getStandingWith(civ, other.id);
  }
  const status = pledgeStatus(ctx, civ, st);
  if (!status) return false;
  const mine = civ.id === ctx.chosenCivId;
  const involvesPlayer = mine || other.id === ctx.chosenCivId;
  if (status.state === 'behind') {
    patchStanding(civ, other.id, { climateAccordWarnedTick: now });
    if (involvesPlayer) {
      const wait = describeCalendarSpan(CLIMATE_ACCORD.warningTicks, ctx.paceYearTicks);
      ctx.addChronicle(
        mine
          ? `⚠️ You are over your climate promise to ${other.name}: ${signed(status.net)} carbon a tick, promised ${signed(status.limit)}. ` +
              `Swap coal and gas for wind, solar or nuclear within ${wait}, or the accord ends.`
          : `⚠️ ${civ.name} is over its climate promise to you: ${signed(status.net)} carbon a tick, promised ${signed(status.limit)}. ` +
              `It has ${wait} to put that right.`,
        'warn',
        civ.capital ?? undefined
      );
    }
    return false;
  }
  if (status.state === 'warned') return status.ticksLeft <= 0;
  if (st.climateAccordWarnedTick !== undefined) {
    patchStanding(civ, other.id, { climateAccordWarnedTick: undefined });
    if (involvesPlayer) {
      ctx.addChronicle(
        mine
          ? `🌿 You are back within your climate promise to ${other.name}.`
          : `🌿 ${civ.name} is back within its climate promise to you.`,
        'good',
        civ.capital ?? undefined
      );
    }
  }
  return false;
}

function breakAccord(ctx: WorldContext, breakers: Civilization[], a: Civilization, b: Civilization): void {
  for (const [civ, other] of [[a, b], [b, a]] as const) {
    patchStanding(civ, other.id, {
      climateAccordActive: false,
      climateAccordSinceTick: undefined,
      climateAccordBaseline: undefined,
      climateAccordWarnedTick: undefined,
      climateAccordCooldown: CLIMATE_ACCORD.brokenCooldownTicks,
      ...(breakers.includes(civ) ? { climateAccordBrokenTick: ctx.totalTicks } : {}),
    });
  }
  adjustBilateralTrust(a, b, CLIMATE_ACCORD.brokenTrust, '-Broken Climate Promise');
  const both = breakers.length > 1;
  const one = breakers[0];
  const other = one === a ? b : a;
  const me = ctx.chosenCivId;
  const who = both ? `${a.name} and ${b.name}` : one.id === me ? 'You' : one.name;
  const to = both ? 'each other' : other.id === me ? 'you' : other.name;
  ctx.addChronicle(
    `🌿 Climate Accord ended: ${who} did not keep the promise to ${to} to cut carbon. Trust between ${a.name} and ${b.name} falls.`,
    'warn',
    one.capital ?? undefined
  );
}

/** `rival` decides once per cooldown whether to answer `other`'s tariff with its own, and lifts the answer with it. */
function answerTariff(ctx: WorldContext, rival: Civilization, other: Civilization): void {
  if (rival.id === ctx.chosenCivId) return;
  const st = getStandingWith(rival, other.id);
  const levied = Boolean(getStandingWith(other, rival.id).carbonTariffActive);
  if (st.carbonTariffActive) {
    if (!levied && st.carbonTariffAnswerTick !== undefined) toggleCarbonTariffBetween(ctx, rival.id, other.id);
    return;
  }
  if (!levied) return;
  const now = ctx.totalTicks;
  if (st.carbonTariffAnswerTick !== undefined && now - st.carbonTariffAnswerTick < CLIMATE_DIPLOMACY.tariffAnswerCooldownTicks) {
    return;
  }
  // A tariff that costs the rival nothing, or that would cost the other side nothing, is not worth a quarrel.
  const rivalNet = realmNetCarbon(ctx, rival.id);
  const otherNet = realmNetCarbon(ctx, other.id);
  if (carbonTariffEffect(otherNet, rivalNet).targetCutPct <= 0 || carbonTariffEffect(rivalNet, otherNet).targetCutPct <= 0) return;
  patchStanding(rival, other.id, { carbonTariffAnswerTick: now });
  if (hashedRoll(rival.id, other.id, now, 4202) >= TARIFF_ANSWER_CHANCE[rival.doctrine]) return;
  toggleCarbonTariffBetween(ctx, rival.id, other.id);
}

/** Once per world tick, after the diplomacy tick: one pair of realms talks about the climate. */
export function stepClimateDiplomacyTick(ctx: WorldContext): void {
  withdrawStaleClimateOffers(ctx); // first: the last rival falling leaves nobody to talk to, but its offer behind
  const realms = ctx.civs.filter((c) => c.isAlive && c.cities.length > 0);
  if (realms.length < 2) return;
  const pairs = (realms.length * (realms.length - 1)) / 2;
  let k = ctx.totalTicks % pairs;
  let i = 0;
  while (k >= realms.length - 1 - i) k -= realms.length - 1 - i++;
  const a = realms[i];
  const b = realms[i + 1 + k];
  if (atWar(a, b)) return;

  answerTariff(ctx, a, b);
  answerTariff(ctx, b, a);
  if (accordBetween(a, b)) {
    const breakers = [
      ...(holdToPromise(ctx, a, b) ? [a] : []),
      ...(holdToPromise(ctx, b, a) ? [b] : []),
    ];
    if (breakers.length > 0) breakAccord(ctx, breakers, a, b);
    return;
  }
  if (!maybeOffer(ctx, a, b, pairs)) maybeOffer(ctx, b, a, pairs);
}
