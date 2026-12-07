import { describe, expect, it } from "vitest";
import { legalActions, potTotal, type Action } from "./betting";
import { cardFromString, type Card } from "./cards";
import { describeDraw, drawStrength, rank27, rankA5, rankBadugi } from "./draw";
import { actInHand, dealHand, finishHand, isHandOver, type Hand } from "./hand";
import { buildHandLog, replayHand } from "./handLog";

const cards = (text: string): Card[] => text.split(" ").map(cardFromString);
const s27 = (t: string) => rank27(cards(t)).score;
const sA5 = (t: string) => rankA5(cards(t)).score;
const sBad = (t: string) => rankBadugi(cards(t)).score;

describe("deuce-to-seven", () => {
  it("ranks 7-5 as the nuts, and lower top cards first", () => {
    expect(s27("7s 5d 4c 3h 2s")).toBeLessThan(s27("7s 6d 4c 3h 2s"));
    expect(s27("7s 6d 4c 3h 2s")).toBeLessThan(s27("8s 5d 4c 3h 2s"));
    expect(s27("8s 6d 4c 3h 2s")).toBeLessThan(s27("8s 6d 5c 3h 2s"));
  });
  it("counts straights and flushes against a hand, and aces high", () => {
    expect(s27("Ks Qd Jc 9h 8s")).toBeLessThan(s27("6s 5d 4c 3h 2s")); // a straight is worse than king high
    expect(s27("Ks Qd Jc 9h 8s")).toBeLessThan(s27("9s 7s 5s 4s 2s")); // a flush too
    expect(s27("Ks Qd Jc 9h 8s")).toBeLessThan(s27("2s 2d 4c 6h 7s")); // any pair is worse than no pair
    expect(s27("As 5d 4c 3h 2s")).toBeGreaterThan(s27("Ks Qd Jc 9h 8s")); // A-5-4-3-2 is ace high, not a straight
  });
  it("says the hand as players do", () => {
    expect(describeDraw("triple27", rank27(cards("7s 5d 4c 3h 2s")))).toBe("7-5-4-3-2");
    expect(describeDraw("draw27", rank27(cards("9s 9d 4c 3h 2s")))).toBe("Pair of nines");
    expect(describeDraw("tripleA5", rankA5(cards("5s 4s 3s 2s As")))).toBe("5-4-3-2-A");
    expect(describeDraw("draw27", rank27(cards("6s 5d 4c 3h 2s")))).toBe("Straight, six high");
  });
});

describe("ace-to-five", () => {
  it("ranks the wheel best; straights and flushes don't count", () => {
    expect(sA5("5s 4s 3s 2s As")).toBeLessThan(sA5("6s 4d 3c 2h As"));
    expect(sA5("Ks Qd Jc 9h 8s")).toBeLessThan(sA5("2s 2d 4c 6h 7s"));
    expect(sA5("As 2d 3c 4h 6s")).toBeLessThan(sA5("2s 3d 4c 5h 6s")); // an ace is low: 6-4-3-2-A beats 6-5-4-3-2
    expect(sA5("Ks Qd Jc 9h 8s")).toBeLessThan(sA5("Ks Kd 2c 3h 4s")); // a pair loses to any no-pair hand
  });
});

describe("badugi", () => {
  it("ranks four cards of four suits first, then the lowest", () => {
    expect(sBad("4s 3d 2c Ah")).toBeLessThan(sBad("5s 3d 2c Ah"));
    expect(sBad("Ks Qd Jc Th")).toBeLessThan(sBad("4s 3s 2c Ah")); // any badugi beats a three-card hand
    expect(sBad("7s 4s 2c Ah")).toBeLessThan(sBad("8s 4d 2c 2h")); // three-card 4-2-A beats three-card 8-4-2
  });
  it("finds the best three cards from a pair or a suit twice", () => {
    expect(rankBadugi(cards("Ks 4s 2c Ah")).ranks).toEqual([4, 2, 1]);
    expect(describeDraw("badugi", rankBadugi(cards("Ks 4s 2c Ah")))).toBe("Three-card 4-2-A");
    expect(describeDraw("badugi", rankBadugi(cards("8s 5d 3c Ah")))).toBe("Badugi 8-5-3-A");
  });
  it("rates hands from 0 to 1", () => {
    expect(drawStrength("badugi", cards("4s 3d 2c Ah"))).toBeGreaterThan(drawStrength("badugi", cards("Ks 4s 2c Ah")));
    expect(drawStrength("triple27", cards("7s 5d 4c 3h 2s"))).toBeGreaterThan(0.9);
  });
});

/** Plays a hand: checks or calls every bet, and every drawer throws `throwAway` cards (the first ones). */
function playThrough(hand: Hand, throwAway: number): Hand {
  let guard = 0;
  while (!isHandOver(hand) && guard++ < 500) {
    if (hand.betting.drawing?.length) {
      hand = actInHand(hand, { type: "draw", discard: Array.from({ length: throwAway }, (_, i) => i) });
      continue;
    }
    const legal = legalActions(hand.betting)!;
    const action: Action = legal.canCheck ? { type: "check" } : { type: "call" };
    hand = actInHand(hand, action);
  }
  return hand;
}

describe("draw hands", () => {
  const triple = (seed: number, stacks = [1000, 1000, 1000, 1000, 1000, 1000]) =>
    dealHand({ stacks, button: 0, smallBlind: 10, bigBlind: 20, game: "triple27", limit: true, seed });

  it("deals five cards each and no board", () => {
    const hand = triple(1);
    expect(hand.holeCards.every((h) => h.length === 5)).toBe(true);
    expect(hand.board).toEqual([]);
    const badugi = dealHand({ stacks: [500, 500, 500], button: 0, smallBlind: 10, bigBlind: 20, game: "badugi", limit: true, seed: 2 });
    expect(badugi.holeCards.every((h) => h.length === 4)).toBe(true);
  });

  it("draws three times between four betting rounds, small bets then big", () => {
    let hand = triple(3);
    hand = playThrough(hand, 0);
    const draws = hand.betting.log.filter((r) => r.type === "draw");
    expect(draws.length).toBe(18);
    expect(new Set(draws.map((r) => r.street))).toEqual(new Set(["flop", "turn", "river"]));
    expect(hand.betting.status).toBe("showdown");
  });

  it("replaces the cards thrown away and keeps every card unique, reshuffling the discards when the deck runs out", () => {
    let hand = triple(4);
    hand = playThrough(hand, 5);
    const all = hand.holeCards.flat().map((c) => c.rank + c.suit);
    expect(new Set(all).size).toBe(30);
    const result = finishHand(hand);
    expect(result.lows!.filter(Boolean).length).toBe(6);
    expect(result.finalStacks.reduce((a, b) => a + b, 0)).toBe(6000);
  });

  it("plays Limit A-5 Triple Draw: small bets before the second draw, big bets after, the lowest hand wins with aces low", () => {
    let hand = dealHand({ stacks: [1000, 1000, 1000], button: 0, smallBlind: 10, bigBlind: 20, game: "tripleA5", limit: true, seed: 11 });
    const sizes = new Map<string, number>();
    let guard = 0;
    while (!isHandOver(hand) && guard++ < 500) {
      if (hand.betting.drawing?.length) {
        hand = actInHand(hand, { type: "draw", discard: [0] });
        continue;
      }
      const legal = legalActions(hand.betting)!;
      const street = hand.betting.street;
      // The first to act on each round bets (or raises) once; then everyone calls.
      if (legal.canRaise && !sizes.has(street)) {
        sizes.set(street, legal.minRaiseTo - (legal.callAmount ? 20 : 0));
        expect(legal.maxRaiseTo).toBe(legal.minRaiseTo); // limit: one size only
        hand = actInHand(hand, { type: legal.callAmount ? "raise" : "bet", to: legal.minRaiseTo });
        continue;
      }
      hand = actInHand(hand, legal.canCheck ? { type: "check" } : { type: "call" });
    }
    expect([...sizes.keys()]).toEqual(["preflop", "flop", "turn", "river"]);
    expect(sizes.get("preflop")).toBe(20); // raise to 40 over the 20 big blind: the small bet
    expect(sizes.get("flop")).toBe(20);
    expect(sizes.get("turn")).toBe(40);
    expect(sizes.get("river")).toBe(40);
    const result = finishHand(hand);
    expect(result.finalStacks.reduce((a, b) => a + b, 0)).toBe(3000);
    // The winner holds the lowest A-5 hand at the table.
    const scores = hand.holeCards.map((h) => rankA5(h).score);
    const best = Math.min(...scores);
    const winner = result.finalStacks.findIndex((s) => s === Math.max(...result.finalStacks));
    expect(scores[winner]).toBe(best);
  });

  it("lets a player who is all in still draw", () => {
    let hand = triple(5, [15, 1000, 1000]);
    while (!isHandOver(hand) && !hand.betting.drawing?.length) {
      const legal = legalActions(hand.betting)!;
      hand = actInHand(hand, legal.canCheck ? { type: "check" } : { type: "call" });
    }
    expect(hand.betting.drawing).toContain(0);
  });

  it("plays Single Draw with one draw between two rounds", () => {
    let hand = dealHand({ stacks: [1000, 1000, 1000], button: 0, smallBlind: 10, bigBlind: 20, ante: 30, anteType: "bigBlind", game: "draw27", seed: 6 });
    expect(potTotal(hand.betting)).toBe(60);
    hand = playThrough(hand, 2);
    expect(hand.betting.log.filter((r) => r.type === "draw").length).toBe(3);
    expect(hand.betting.log.some((r) => r.street === "river")).toBe(true);
  });

  it("logs the draws and replays the hand from its log", () => {
    const hand = playThrough(triple(7), 2);
    const result = finishHand(hand);
    const log = buildHandLog(hand, result, { handId: "t" });
    expect(log.actions.filter((a) => a.action === "draw").every((a) => a.drew === 2 && a.cards)).toBe(true);
    expect(log.players[0]!.dealtCards).toBeTruthy();
    expect(log.players.filter((p) => p.wentToShowdown).every((p) => p.handDescription)).toBe(true);
    const again = replayHand(log);
    expect(again.result.finalStacks).toEqual(result.finalStacks);
  });
});
