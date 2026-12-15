import { describe, expect, it } from "vitest";
import { AVERAGE_SKILLS, chooseSkilledAction } from "../bots/skilledBot";
import { botView } from "../bots/botInput";
import { legalActions, type Action } from "./betting";
import { cardFromString, cardToString } from "./cards";
import type { GameKind } from "./games";
import { actInHand, dealHand, finishHand, isHandOver, type Hand, type HandConfig } from "./hand";
import { buildHandLog, positionNames, replayHand } from "./handLog";
import { rankShortDeck } from "./handRank";
import { createRng } from "./rng";

const cards = (s: string) => s.split(" ").map(cardFromString);
const config = (game: GameKind, extra: Partial<HandConfig> = {}): HandConfig => ({
  stacks: [2000, 2000, 2000, 2000],
  button: 0,
  smallBlind: 50,
  bigBlind: 100,
  ante: 50,
  seed: 7,
  game,
  ...extra,
});
const call: Action = { type: "call" };
const check: Action = { type: "check" };
/** Calls or checks until the betting stops for a draw/discard or the hand ends. */
function passive(hand: Hand): Hand {
  while (!isHandOver(hand) && !hand.betting.drawing?.length) {
    const legal = legalActions(hand.betting)!;
    hand = actInHand(hand, legal.canCheck ? check : call);
  }
  return hand;
}

describe("Short Deck", () => {
  it("deals from 36 cards, 6 to ace", () => {
    const hand = dealHand(config("shortDeck"));
    const all = [...hand.holeCards.flat(), ...hand.deck];
    expect(all).toHaveLength(36);
    expect(all.every((c) => c.rank >= 6)).toBe(true);
  });

  it("antes from everyone and one blind, on the button; the player on its left acts first", () => {
    const hand = dealHand(config("shortDeck", { button: 2 }));
    expect(hand.betting.smallBlindSeat).toBe(-1);
    expect(hand.betting.bigBlindSeat).toBe(2);
    expect(hand.betting.players.map((p) => p.totalCommitted)).toEqual([50, 50, 150, 50]);
    expect(hand.betting.toAct).toBe(3);
    // The button acts last, with the option.
    let h = actInHand(hand, call);
    h = actInHand(h, call);
    h = actInHand(h, call);
    expect(h.betting.toAct).toBe(2);
    expect(legalActions(h.betting)!.canCheck).toBe(true);
  });

  it("names positions without blinds: the button, then UTG round to the cutoff", () => {
    expect(positionNames(6, 2, true)).toEqual(["HJ", "CO", "BTN", "UTG", "UTG+1", "UTG+2"]);
  });

  it("ranks a flush over a full house, and A-6-7-8-9 as the lowest straight", () => {
    const flush = rankShortDeck(cards("Ah Jh 9h 7h 6h Kd Qc"));
    const boat = rankShortDeck(cards("Kh Kd Ks 9c 9d 6s 7c"));
    expect(flush.name).toBe("Flush");
    expect(flush.score).toBeGreaterThan(boat.score);
    const wheel = rankShortDeck(cards("As 6d 7c 8h 9s Kd Kc"));
    expect(wheel.name).toBe("Straight");
    const six = rankShortDeck(cards("6d 7c 8h 9s Ts Kd Kc"));
    expect(six.score).toBeGreaterThan(wheel.score);
    expect(rankShortDeck(cards("As 6s 7s 8s 9s Kd Kc")).name).toBe("Straight flush");
  });
});

describe("Crazy Pineapple and Watermelon", () => {
  it("Pineapple: three cards, one thrown away after the flop's betting, before the turn", () => {
    let hand = dealHand(config("pineapple"));
    expect(hand.holeCards.every((h) => h.length === 3)).toBe(true);
    hand = passive(hand); // preflop and flop
    expect(hand.betting.drawing).toHaveLength(4);
    expect(hand.board).toHaveLength(3);
    for (let i = 0; i < 4; i++) hand = actInHand(hand, { type: "draw", discard: [2] });
    expect(hand.holeCards.every((h) => h.length === 2)).toBe(true);
    expect(hand.board).toHaveLength(4);
    hand = passive(hand);
    expect(isHandOver(hand)).toBe(true);
    expect(() => finishHand(hand)).not.toThrow();
  });

  it("Watermelon: four cards, a discard after the flop and another after the turn", () => {
    let hand = passive(dealHand(config("watermelon")));
    expect(hand.holeCards.every((h) => h.length === 4)).toBe(true);
    expect(hand.board).toHaveLength(3);
    for (let i = 0; i < 4; i++) hand = actInHand(hand, { type: "draw", discard: [0] });
    expect(hand.holeCards.every((h) => h.length === 3)).toBe(true);
    hand = passive(hand);
    expect(hand.board).toHaveLength(4);
    expect(hand.betting.drawing).toHaveLength(4);
    // A timed-out player (a check) throws away a card all the same.
    for (let i = 0; i < 4; i++) hand = actInHand(hand, check);
    expect(hand.holeCards.every((h) => h.length === 2)).toBe(true);
    expect(hand.board).toHaveLength(5);
    hand = passive(hand);
    expect(() => finishHand(hand)).not.toThrow();
  });

  it("all in before the flop: the discards still come, then the board runs out", () => {
    let hand = dealHand(config("watermelon", { stacks: [2000, 2000] }));
    hand = actInHand(hand, { type: "raise", to: hand.betting.players[0]!.stack + hand.betting.players[0]!.committed });
    hand = actInHand(hand, call);
    expect(hand.board).toHaveLength(3);
    expect(hand.betting.drawing).toHaveLength(2);
    hand = actInHand(hand, { type: "draw", discard: [1] });
    hand = actInHand(hand, { type: "draw", discard: [1] });
    expect(hand.board).toHaveLength(4);
    hand = actInHand(hand, { type: "draw", discard: [1] });
    hand = actInHand(hand, { type: "draw", discard: [1] });
    expect(hand.betting.status).toBe("showdown");
    expect(hand.board).toHaveLength(5);
    expect(() => finishHand(hand)).not.toThrow();
  });
});

describe("Fusion", () => {
  it("two cards to the flop, three on the turn, four on the river, then Omaha", () => {
    let hand = dealHand(config("fusion", { potLimit: true }));
    expect(hand.holeCards.every((h) => h.length === 2)).toBe(true);
    // Preflop, then the flop checked through.
    for (let i = 0; i < 4; i++) hand = actInHand(hand, legalActions(hand.betting)!.canCheck ? check : call);
    expect(hand.betting.street).toBe("flop");
    expect(hand.holeCards.every((h) => h.length === 2)).toBe(true);
    for (let i = 0; i < 4; i++) hand = actInHand(hand, check);
    expect(hand.betting.street).toBe("turn");
    expect(hand.holeCards.every((h) => h.length === 3)).toBe(true);
    for (let i = 0; i < 4; i++) hand = actInHand(hand, check);
    expect(hand.holeCards.every((h) => h.length === 4)).toBe(true);
    hand = passive(hand);
    expect(() => finishHand(hand)).not.toThrow();
  });
});

describe("Swap Hold'em", () => {
  it("a swap replaces the card and leaves the turn with the player; each place swaps once", () => {
    let hand = dealHand(config("swap"));
    const seat = hand.betting.toAct!;
    const before = hand.holeCards[seat]!.map(cardToString);
    expect(legalActions(hand.betting)!.canSwap).toEqual([0, 1]);
    hand = actInHand(hand, { type: "draw", discard: [0] });
    expect(hand.betting.toAct).toBe(seat);
    expect(cardToString(hand.holeCards[seat]![0]!)).not.toBe(before[0]);
    expect(cardToString(hand.holeCards[seat]![1]!)).toBe(before[1]);
    expect(legalActions(hand.betting)!.canSwap).toEqual([1]);
    expect(() => actInHand(hand, { type: "draw", discard: [0] })).toThrow();
  });
});

describe("bots play every variant to the end, and the log replays it", () => {
  const games: [GameKind, Partial<HandConfig>][] = [
    ["shortDeck", {}],
    ["pineapple", {}],
    ["watermelon", {}],
    ["fusion", { potLimit: true }],
    ["swap", {}],
    ["holdem", { boards: 2 }],
  ];
  for (const [game, extra] of games) {
    it(game + (extra.boards ? " (two boards)" : ""), () => {
      const rng = createRng(11);
      for (let n = 0; n < 60; n++) {
        let hand = dealHand(config(game, { ...extra, seed: 1000 + n, stacks: [3000, 1500, 4000, 2500, 3000, 900], button: n % 6 }));
        let steps = 0;
        while (!isHandOver(hand)) {
          const legal = legalActions(hand.betting)!;
          hand = actInHand(hand, chooseSkilledAction(botView(hand, legal.seat), legal, AVERAGE_SKILLS, rng, { equityTrials: 8 }));
          if (++steps > 200) throw new Error("hand never ended");
        }
        const result = finishHand(hand);
        expect(result.finalStacks.reduce((a, b) => a + b, 0)).toBe(14900);
        const replayed = replayHand(buildHandLog(hand, result, { handId: `h${n}` }));
        expect(replayed.result.finalStacks).toEqual(result.finalStacks);
      }
    });
  }
});
