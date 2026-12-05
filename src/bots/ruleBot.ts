/**
 * The rule-based bot (build plan step 10): decides from hand strength and pot
 * odds alone. It sees only its `BotView` (public state and its own cards).
 *
 *   - Estimate equity: the chance to win against the players still in.
 *   - Compare it with a fair share of the pot (1 / players in hand).
 *   - Well above fair share: bet or raise for value.
 *   - Facing a bet: call when equity beats the pot odds, otherwise fold.
 *
 * It does not bluff and has no skills yet; step 11 bends these rules by skill.
 */
import type { Action, LegalActions } from "../engine/betting";
import { buildBotInput, type BotView } from "./botInput";

export interface RuleBotOptions {
  /** Monte Carlo trials for equity. More is steadier and slower. */
  readonly equityTrials?: number;
  /** Equity above fair share needed to bet or raise. */
  readonly valueMargin?: number;
  /** Extra equity over pot odds needed to call. */
  readonly callMargin?: number;
  /** Bet size as a fraction of the pot (after calling). */
  readonly betFraction?: number;
}

const DEFAULTS: Required<RuleBotOptions> = {
  equityTrials: 100,
  valueMargin: 0.2,
  callMargin: 0.03,
  betFraction: 0.75,
};

export function chooseRuleAction(view: BotView, legal: LegalActions, options: RuleBotOptions = {}): Action {
  const o = { ...DEFAULTS, ...options };
  const input = buildBotInput(view, { equityTrials: o.equityTrials });
  const equity = input.equity!;
  const fairShare = 1 / input.playersInHand!;
  const toCall = legal.callAmount;
  const pot = input.pot!;

  if (legal.canRaise && equity >= fairShare + o.valueMargin) {
    const committed = view.betting.players[view.seat]!.committed; // this street (max raise minus stack is only right in no-limit)
    let to = committed + toCall + Math.round(o.betFraction * (pot + toCall));
    to = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, to));
    // If the bet would leave little behind, just move in.
    if (to >= legal.maxRaiseTo * 0.6) to = legal.maxRaiseTo;
    return { type: "raise", to };
  }

  if (legal.canCheck) return { type: "check" };
  if (equity >= input.potOdds! + o.callMargin) return { type: "call" };
  return { type: "fold" };
}
