import { describe, expect, it } from "vitest";
import { legalActions } from "../engine/betting";
import { cardFromString } from "../engine/cards";
import { dealHand, type Hand } from "../engine/hand";
import { createRng } from "../engine/rng";
import {
  actInSession,
  dealNextHand,
  DEFAULT_OPTIONS,
  isSessionOver,
  newSession,
  placeOf,
  tableSeatToAct,
} from "../game/session";
import { botView } from "./botInput";
import { chooseRandomAction } from "./randomBot";
import { chooseRuleAction } from "./ruleBot";

const RULE_SEAT = 0;

/** One six-handed sit-and-go: the rule bot in seat 0, random bots elsewhere. Returns its place. */
function playGame(seed: number): number {
  const rng = createRng(seed ^ 0x9e3779b9);
  let session = newSession({ ...DEFAULT_OPTIONS, playerCount: 6, seed });
  while (!isSessionOver(session)) {
    session = dealNextHand(session);
    while (tableSeatToAct(session) !== null) {
      const hand = session.hand!;
      const legal = legalActions(hand.betting)!;
      const action =
        tableSeatToAct(session) === RULE_SEAT
          ? chooseRuleAction(botView(hand, legal.seat), legal, { equityTrials: 60 })
          : chooseRandomAction(legal, rng);
      session = actInSession(session, action);
    }
    if (placeOf(session, RULE_SEAT) !== null) break;
  }
  return placeOf(session, RULE_SEAT)!;
}

function withHole(hand: Hand, seat: number, text: string): Hand {
  const holeCards = hand.holeCards.map((h, s) => (s === seat ? text.split(" ").map(cardFromString) : h));
  return { ...hand, holeCards };
}

describe("chooseRuleAction", () => {
  const base = dealHand({ stacks: [1000, 1000, 1000], button: 0, smallBlind: 5, bigBlind: 10, seed: 3 });

  it("raises aces and folds 7-2 to a raise", () => {
    const aces = withHole(base, 0, "As Ah");
    const legal = legalActions(aces.betting)!;
    expect(chooseRuleAction(botView(aces, 0), legal).type).toBe("raise");

    const trash = withHole(base, 0, "7c 2d");
    expect(chooseRuleAction(botView(trash, 0), legalActions(trash.betting)!).type).toBe("fold");
  });

  it("only makes legal moves", () => {
    const aces = withHole(base, 0, "Ks Kh");
    const legal = legalActions(aces.betting)!;
    const action = chooseRuleAction(botView(aces, 0), legal);
    if (action.type === "raise") {
      expect(action.to).toBeGreaterThanOrEqual(legal.minRaiseTo);
      expect(action.to).toBeLessThanOrEqual(legal.maxRaiseTo);
    }
  });

  it("beats random bots clearly over many games", () => {
    const games = 120;
    const places = Array.from({ length: games }, (_, i) => playGame(1000 + i));
    const wins = places.filter((p) => p === 1).length;
    const average = places.reduce((a, b) => a + b, 0) / games;
    console.log(`rule bot: ${wins}/${games} wins, average place ${average.toFixed(2)}`);
    // A random player wins 1 in 6 and averages 3.5th.
    expect(wins / games).toBeGreaterThan(0.4);
    expect(average).toBeLessThan(2.5);
  }, 120_000);
});
