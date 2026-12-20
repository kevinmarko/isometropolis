/**
 * Peace offers to the player. When an AI that started a war with the player asks for peace (it is losing badly, or
 * exhaustion reached 100) `aiRivalry.ts` leaves a {@link PeaceOffer} on `ctx.pendingPeaceOffer` instead of signing
 * automatically. The player accepts or refuses; an unanswered offer is accepted after
 * `AI_RIVALRY_CFG.peaceOfferExpiryTicks` (the pre-offer behaviour, so ignoring the prompt costs nothing).
 *
 * - Accept: the AI pays the indemnity (if any), the treaty is signed and a truce starts (`makeAiPeace`).
 * - Refuse: the war goes on. The AI will not offer again for `peaceRefuseCooldown` ticks, its exhaustion drops to
 *   `peaceRefusedExhaustion`, and each refusal raises the next indemnity by 50%. A still-losing AI refused
 *   `maxPeaceRefusals` times submits as the player's vassal.
 *
 * AI-vs-AI peace and wars the player started are untouched (the AI never ends those).
 */
import { AI_RIVALRY_CFG, makeAiPeace } from './aiRivalry.ts';
import type { WorldContext } from '../types.ts';
// [feat-war-economy]
import { WEARINESS_PEACE_OFFER_MULT, WEARINESS_PEACE_PRESSURE_AT } from './war/warEconomyConfig.ts';
// [/feat-war-economy]

function warRecordOf(ctx: WorldContext, aiId: number) {
  return ctx.getCiv(aiId)?.aiRivalry?.wars[ctx.chosenCivId];
}

/** True while the offer still makes sense (offerer alive, still at war with the player). */
function offerIsLive(ctx: WorldContext): boolean {
  const offer = ctx.pendingPeaceOffer;
  if (!offer) return false;
  const ai = ctx.getCiv(offer.fromCivId);
  const player = ctx.getCiv(ctx.chosenCivId);
  return Boolean(ai && ai.isAlive && player && player.isAlive && ai.relations[player.id] === 'war');
}

export function acceptPeaceOffer(ctx: WorldContext, auto = false): boolean {
  const offer = ctx.pendingPeaceOffer;
  if (!offer) return false;
  ctx.pendingPeaceOffer = null;
  const ai = ctx.getCiv(offer.fromCivId);
  const player = ctx.getCiv(ctx.chosenCivId);
  if (!ai || !player || !ai.isAlive || ai.relations[player.id] !== 'war') return false;
  const paid = Math.max(0, Math.min(offer.indemnity, Math.floor(ai.gold)));
  if (paid > 0) {
    ai.gold -= paid;
    player.gold += paid;
  }
  makeAiPeace(ctx, ai, player, offer.kind === 'sues' ? ai : null);
  if (paid > 0) ctx.addChronicle(`${ai.name} paid you ${paid} Gold in reparations.`, 'good', ai.capital ?? undefined);
  if (auto) ctx.addChronicle(`You did not answer in time; peace with ${ai.name} was concluded in your name.`, 'info');
  return true;
}

export function refusePeaceOffer(ctx: WorldContext): boolean {
  const offer = ctx.pendingPeaceOffer;
  if (!offer) return false;
  ctx.pendingPeaceOffer = null;
  const ai = ctx.getCiv(offer.fromCivId);
  if (!ai || !ai.isAlive) return false;
  const rec = warRecordOf(ctx, ai.id);
  if (rec) {
    rec.peaceRefusals = (rec.peaceRefusals ?? 0) + 1;
    rec.peaceRefusedUntil = ctx.totalTicks + AI_RIVALRY_CFG.peaceRefuseCooldown;
    rec.exhaustion = Math.min(rec.exhaustion, AI_RIVALRY_CFG.peaceRefusedExhaustion);
  }
  ctx.addChronicle(`You refused peace with ${ai.name}. The war goes on!`, 'warn', ai.capital ?? undefined);
  return true;
}

/** Once per world tick: drop dead offers, auto-accept expired ones. */
export function stepPeaceOffer(ctx: WorldContext): void {
  const offer = ctx.pendingPeaceOffer;
  if (!offer) return;
  if (!offerIsLive(ctx)) {
    ctx.pendingPeaceOffer = null;
    return;
  }
  // [feat-war-economy] A war-weary people (weariness >= 60) want this peace: the unanswered offer is taken
  // WEARINESS_PEACE_OFFER_MULT times sooner. Offers are not rolled by chance, so the "x2 chance" of the design is the
  // waiting time divided by 2. The cut is measured from the configured window, so it is idempotent across ticks, and it
  // is written to `expiresTick` so the dialog countdown (ui/peaceOfferStatus.ts) shows the real time left.
  const weariness = ctx.getCiv(ctx.chosenCivId)?.warEconomy?.weariness ?? 0;
  if (weariness >= WEARINESS_PEACE_PRESSURE_AT) {
    const hastened = offer.createdTick + Math.ceil(AI_RIVALRY_CFG.peaceOfferExpiryTicks / WEARINESS_PEACE_OFFER_MULT);
    if (hastened < offer.expiresTick) offer.expiresTick = hastened;
  }
  // [/feat-war-economy]
  if (ctx.totalTicks >= offer.expiresTick) acceptPeaceOffer(ctx, true);
}
