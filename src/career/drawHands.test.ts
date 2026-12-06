import { describe, expect, it } from "vitest";
import { legalActions, type Action } from "../engine/betting";
import { actInHand, dealHand, finishHand, isHandOver, type Hand } from "../engine/hand";
import { buildHandLog } from "../engine/handLog";
import type { GameKind } from "../engine/games";
import { StatTracker, trackFromLog } from "../bots/skillStats";
import { highlightsFrom } from "../series/review";
import { recordHand, type HandGrid } from "./analytics";
import { handRow } from "./handRows";
import { measureHands } from "./handMeasures";
import { dealtCards, drawGroup } from "./studStarts";

/** A draw hand to showdown: everyone calls or checks, and throws away their first two cards each draw. */
function played(game: GameKind, seed: number): Hand {
  let hand = dealHand({ stacks: [1000, 1000, 1000, 1000], button: 0, smallBlind: 10, bigBlind: 20, game, limit: true, seed });
  while (!isHandOver(hand)) {
    if (hand.betting.drawing?.length) {
      hand = actInHand(hand, { type: "draw", discard: [0, 1] });
      continue;
    }
    const legal = legalActions(hand.betting)!;
    const action: Action = legal.canCheck ? { type: "check" } : { type: "call" };
    hand = actInHand(hand, action);
  }
  return hand;
}

// Everything that reads a finished hand (stats, the hand grid, career rows, the call
// review, highlights) once scored draw hands as Hold'em and threw on Badugi's four cards.
describe.each(["badugi", "triple27", "tripleA5"] as const)("a finished %s hand", (game) => {
  const hand = played(game, 11);
  const result = finishHand(hand);
  const log = buildHandLog(hand, result, { handId: `t-${game}` });

  it("goes into the stats, the hand grid, career rows, the call review and highlights", () => {
    expect(() => trackFromLog(new StatTracker(), log)).not.toThrow();
    const grid: HandGrid = {};
    recordHand(grid, hand, 0, 1000, result.finalStacks[0]!);
    expect(Object.keys(grid)[0]).toMatch(new RegExp(`^${game}:`));
    const row = handRow(hand, result, 0, 1000, result.finalStacks[0]!, { label: "1", clockMs: 0, level: 1, day: 1, entry: 1, playersLeft: 4, averageStack: 1000, icm: null, names: ["A", "B", "C", "D"] });
    expect(row.made).toBeTruthy();
    expect(() => measureHands([{ log, seat: 0, pressure: 0 }])).not.toThrow();
    expect(() => highlightsFrom([log])).not.toThrow();
    expect(log.hand.fullBoard).toBe("");
  });

  it("groups the hand by the cards dealt, not the cards it ended with", () => {
    const dealt = dealtCards(hand, 0);
    expect(dealt.map((c) => c.rank + c.suit)).toEqual(dealHand(hand.config).holeCards[0]!.map((c) => c.rank + c.suit));
    expect(drawGroup(game, dealt)).toBeTruthy();
  });
});
