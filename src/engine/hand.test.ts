import { describe, expect, it } from "vitest";
import { chooseRandomAction } from "../bots/randomBot";
import { legalActions, type Action } from "./betting";
import { cardToString } from "./cards";
import { actInHand, dealHand, finishHand, isHandOver, type Hand, type HandConfig } from "./hand";
import { createRng } from "./rng";

const config = (extra: Partial<HandConfig> = {}): HandConfig => ({
  stacks: [1000, 1000, 1000],
  button: 0,
  smallBlind: 50,
  bigBlind: 100,
  seed: 1,
  ...extra,
});

const check: Action = { type: "check" };
const call: Action = { type: "call" };
const play = (hand: Hand, ...actions: Action[]) => actions.reduce(actInHand, hand);
const allCards = (hand: Hand) => [...hand.holeCards.flat(), ...hand.board, ...hand.deck].map(cardToString);

describe("dealHand", () => {
  it("gives every seat two cards and keeps all 52 cards accounted for", () => {
    const hand = dealHand(config());
    expect(hand.holeCards.map((cards) => cards.length)).toEqual([2, 2, 2]);
    expect(hand.board).toHaveLength(0);
    expect(hand.deck).toHaveLength(46);
    expect(new Set(allCards(hand)).size).toBe(52);
  });

  it("deals the same cards for the same seed and different cards for another", () => {
    const cards = (seed: number) => dealHand(config({ seed })).holeCards.flat().map(cardToString);
    expect(cards(5)).toEqual(cards(5));
    expect(cards(5)).not.toEqual(cards(6));
  });
});

describe("actInHand", () => {
  it("deals the flop, turn and river as each betting round ends", () => {
    let hand = play(dealHand(config()), call, call, check);
    expect(hand.betting.street).toBe("flop");
    expect(hand.board).toHaveLength(3);
    hand = play(hand, check, check, check);
    expect(hand.board).toHaveLength(4);
    hand = play(hand, check, check, check);
    expect(hand.board).toHaveLength(5);
    expect(isHandOver(hand)).toBe(false);
    hand = play(hand, check, check, check);
    expect(isHandOver(hand)).toBe(true);
    expect(new Set(allCards(hand)).size).toBe(52);
  });

  it("runs out the whole board when everyone is all-in before the flop", () => {
    const hand = play(dealHand(config()), { type: "raise", to: 1000 }, call, call);
    expect(hand.betting.status).toBe("showdown");
    expect(hand.board).toHaveLength(5);
    expect(finishHand(hand).finalStacks.reduce((a, b) => a + b, 0)).toBe(3000);
  });

  it("deals no more cards when everyone folds", () => {
    const hand = play(dealHand(config()), { type: "fold" }, { type: "fold" });
    expect(hand.betting.status).toBe("uncontested");
    expect(hand.board).toHaveLength(0);
    expect(finishHand(hand).finalStacks).toEqual([1000, 950, 1050]);
  });

  it("replays to the same result from the same seed and actions", () => {
    const actions: Action[] = [call, call, check, check, { type: "bet", to: 200 }, call, call];
    const run = () => play(dealHand(config({ seed: 99 })), ...actions);
    expect(run()).toEqual(run());
  });
});

describe("bot-only hands", () => {
  it("plays 10,000 hands with no crash and no lost chips", () => {
    const rng = createRng(606);
    const pick = (max: number) => Math.floor(rng() * max);

    for (let handNumber = 0; handNumber < 10_000; handNumber++) {
      const playerCount = 2 + pick(8);
      const stacks = Array.from({ length: playerCount }, () => 100 + pick(20_000));
      const totalChips = stacks.reduce((a, b) => a + b, 0);
      let hand = dealHand(
        config({ stacks, button: pick(playerCount), seed: handNumber, ante: 100, anteType: "bigBlind" }),
      );

      for (let actions = 0; !isHandOver(hand); actions++) {
        expect(actions).toBeLessThan(500);
        hand = actInHand(hand, chooseRandomAction(legalActions(hand.betting)!, rng));
      }

      const result = finishHand(hand);
      expect(result.finalStacks.reduce((a, b) => a + b, 0)).toBe(totalChips);
      expect(result.finalStacks.every((stack) => stack >= 0)).toBe(true);
      expect(new Set(allCards(hand)).size).toBe(52);
      if (hand.betting.status === "showdown") expect(hand.board).toHaveLength(5);
    }
  }, 120_000);
});

describe("dead small blind walk", () => {
  it("gives the big blind back their ante when everyone folds to them", () => {
    const stacks = [3443, 1824, 4292, 5717, 762, 251, 3547, 621];
    let h = dealHand({ stacks, button: 7, smallBlind: 30, bigBlind: 60, ante: 60, anteType: "bigBlind", deadSmallBlind: true, seed: 5 });
    while (!isHandOver(h)) h = actInHand(h, { type: "fold" });
    expect(finishHand(h).finalStacks).toEqual(stacks);
  });
});
