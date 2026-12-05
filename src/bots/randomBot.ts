/**
 * A bot that picks a legal action at random. It plays badly on purpose: its job
 * is to exercise the engine (build plan step 6), not to be an opponent worth
 * beating. Real bots arrive at steps 9 to 12.
 */
import type { Action, LegalActions } from "../engine/betting";
import type { Rng } from "../engine/rng";

export function chooseRandomAction(legal: LegalActions, rng: Rng): Action {
  const roll = rng();

  if (legal.canRaise) {
    const raiseChance = legal.canCheck ? 0.3 : 0.2;
    if (roll < raiseChance) {
      // Usually a small raise, now and then all-in.
      if (rng() < 0.05) return { type: "raise", to: legal.maxRaiseTo };
      const ceiling = Math.min(legal.maxRaiseTo, legal.minRaiseTo * 3);
      const to = legal.minRaiseTo + Math.floor(rng() * (ceiling - legal.minRaiseTo + 1));
      return { type: "raise", to };
    }
  }

  // Never fold when checking is free.
  if (legal.canCheck) return { type: "check" };
  // Stud's bring-in can't fold.
  return roll > 0.75 && !legal.mustBringIn ? { type: "fold" } : { type: "call" };
}
