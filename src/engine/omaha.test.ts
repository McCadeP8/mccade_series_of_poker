import { describe, expect, it } from "vitest";
import { applyAction, legalActions, potTotal, startHand } from "./betting";
import { cardFromString } from "./cards";
import { describeLow, rankHigh, rankLow } from "./games";
import { actInHand, dealHand, finishHand, isHandOver } from "./hand";
import { resolveHand } from "./pots";
import { createRng } from "./rng";

const cards = (text: string) => text.split(" ").map(cardFromString);

describe("Omaha hands", () => {
  it("uses exactly two hole cards and three from the board", () => {
    // Four spades on board and one in hand: no flush in Omaha (needs two hole spades).
    expect(rankHigh("omaha", cards("As Kd Qc Jh"), cards("2s 5s 8s 9s Td")).name).not.toBe("Flush");
    expect(rankHigh("omaha", cards("As Ks Qc Jh"), cards("2s 5s 8s 9d Td")).name).toBe("Flush");
    // Four of a kind on board isn't yours: the board's quads plus your ace isn't allowed.
    expect(rankHigh("omaha", cards("As 2d 3c 4h"), cards("9s 9d 9c 9h Td")).name).not.toBe("Four of a kind");
    // In Hold'em the same cards make the flush.
    expect(rankHigh("holdem", cards("As Kd"), cards("2s 5s 8s 9s Td")).name).toBe("Flush");
  });

  it("finds the best eight-or-better low from two hole and three board cards", () => {
    const low = rankLow("omaha8", cards("Ac 2d Kh Ks"), cards("3s 6h 8d Qc Jd"))!;
    expect(describeLow(low)).toBe("8-6-3-2-A");
    // Only two low cards on board: no low.
    expect(rankLow("omaha8", cards("Ac 2d 3h 4s"), cards("5s 6h Kd Qc Jd"))).toBeNull();
    // A pair doesn't make a low; the hole cards must be two different low ranks from the board's.
    expect(rankLow("omaha8", cards("Ac Ad Kh Ks"), cards("2s 3h 4d Qc Jd"))).toBeNull();
    // 7-5-4-3-2 beats 8-4-3-2-A? No: the highest card decides first, so 7-high wins.
    const seven = rankLow("omaha8", cards("7c 5d Kh Ks"), cards("2s 3h 4d Qc Jd"))!;
    const eight = rankLow("omaha8", cards("8c Ad Kh Ks"), cards("2s 3h 4d Qc Jd"))!;
    expect(seven.score).toBeLessThan(eight.score);
    // Big O: five hole cards, still exactly two of them.
    expect(describeLow(rankLow("bigO", cards("Ac 2d Kh Ks 3c"), cards("4s 6h 8d Qc Jd"))!)).toBe("8-6-4-2-A");
    expect(rankHigh("omaha5", cards("As Ks Qc Jh 2d"), cards("2s 5s 8s 9d Td")).name).toBe("Flush");
    // No low in plain Omaha.
    expect(rankLow("omaha", cards("Ac 2d Kh Ks"), cards("3s 6h 8d Qc Jd"))).toBeNull();
  });
});

describe("hi-lo pots", () => {
  /** Three players all in for 1,000 each, checked to showdown. */
  function showdown(holes: string[], board: string) {
    let s = startHand({ stacks: [1000, 1000, 1000], button: 0, smallBlind: 5, bigBlind: 10 });
    s = applyAction(s, { type: "raise", to: 1000 });
    s = applyAction(s, { type: "call" });
    s = applyAction(s, { type: "call" });
    return resolveHand(s, holes.map(cards), cards(board), "omaha8");
  }

  it("splits the pot between the best high and the best low", () => {
    // Seat 0: nut low A-2. Seat 1: set of kings. Seat 2: nothing.
    const r = showdown(["Ac 2d 9h 9s", "Kh Kd Qs Js", "Tc Td 7s 7c"], "3s 6h 8d Kc Jd");
    expect(r.pots[0]!.winners).toEqual([1]);
    expect(r.pots[0]!.lowWinners).toEqual([0]);
    expect(r.winnings).toEqual([1500, 1500, 0]);
  });

  it("gives the high hand everything when nobody has a low", () => {
    const r = showdown(["Ac 2d 9h 9s", "Kh Kd Qs Js", "Tc Td 7s 7c"], "3s Th 8d Kc Jd");
    expect(r.pots[0]!.lowWinners).toBeUndefined();
    expect(r.winnings).toEqual([0, 3000, 0]);
  });

  it("quarters: two players share the low and one of them also wins high", () => {
    // Seats 0 and 2 both have A-2 for the low; seat 0 also has the best high (a seven-high straight).
    const r = showdown(["Ac 2d 4h 5h", "Kh Kd Qs Js", "As 2c Th Ts"], "3s 6h 7d Qc 9d");
    expect(r.pots[0]!.winners).toEqual([0]);
    expect(r.pots[0]!.lowWinners!.slice().sort()).toEqual([0, 2]);
    expect(r.winnings).toEqual([1500 + 750, 0, 750]);
  });
});

describe("Pot-Limit betting", () => {
  it("lets a raise go up to the pot after calling", () => {
    // Blinds 5/10: under the gun can raise to 35 (call 10, pot 25, raise 25 more).
    const s = startHand({ stacks: [1000, 1000, 1000, 1000], button: 0, smallBlind: 5, bigBlind: 10, potLimit: true });
    expect(legalActions(s)).toMatchObject({ minRaiseTo: 20, maxRaiseTo: 35 });
    expect(() => applyAction(s, { type: "raise", to: 36 })).toThrow();
    const t = applyAction(s, { type: "raise", to: 35 });
    // Next: call 35, pot 85: raise to 35 + 85 = 120.
    expect(legalActions(t)).toMatchObject({ maxRaiseTo: 120 });
  });

  it("leaves a big blind ante out of the pot before the flop and counts it after", () => {
    let s = startHand({ stacks: [1000, 1000, 1000], button: 0, smallBlind: 5, bigBlind: 10, ante: 10, anteType: "bigBlind", potLimit: true });
    expect(legalActions(s)!.maxRaiseTo).toBe(35);
    s = applyAction(applyAction(applyAction(s, { type: "call" }), { type: "call" }), { type: "check" });
    expect(s.street).toBe("flop");
    expect(potTotal(s)).toBe(40);
    expect(legalActions(s)!.maxRaiseTo).toBe(40);
  });

  it("caps at the stack", () => {
    const s = startHand({ stacks: [20, 1000, 1000, 1000], button: 0, smallBlind: 5, bigBlind: 10, potLimit: true });
    // Seat 3 under the gun can raise to 35; seat 0 later only has 20.
    expect(legalActions(s)!.maxRaiseTo).toBe(35);
  });
});

describe("dealing Omaha", () => {
  it("deals four cards each and plays random hands without losing chips", () => {
    const rng = createRng(1);
    for (let h = 0; h < 400; h++) {
      const game = h % 2 ? "omaha8" : "omaha";
      const n = 2 + (h % 8);
      let hand = dealHand({ stacks: Array.from({ length: n }, () => 200 + Math.floor(rng() * 800)), button: 0, smallBlind: 5, bigBlind: 10, potLimit: true, game, seed: h });
      expect(hand.holeCards.every((c) => c.length === 4)).toBe(true);
      expect(new Set(hand.holeCards.flat().map((c) => `${c.rank}${c.suit}`)).size).toBe(n * 4);
      while (!isHandOver(hand)) {
        const legal = legalActions(hand.betting)!;
        const r = rng();
        hand = actInHand(hand, legal.canRaise && r < 0.3 ? { type: "raise", to: legal.maxRaiseTo } : legal.callAmount && r < 0.8 ? { type: "call" } : legal.canCheck ? { type: "check" } : { type: "fold" });
      }
      const result = finishHand(hand);
      const before = hand.config.stacks.reduce((a, b) => a + b, 0);
      expect(result.finalStacks.reduce((a, b) => a + b, 0)).toBe(before);
    }
  });
});

describe("scoreFive", () => {
  it("scores every five-card hand exactly as rankHand does", async () => {
    const { rankHand, scoreFive } = await import("./handRank");
    const { createDeck, shuffle } = await import("./cards");
    const rng = createRng(77);
    for (let i = 0; i < 20000; i++) {
      const [a, b, c, d, e] = shuffle(createDeck(), rng).slice(0, 5);
      expect(scoreFive(a!, b!, c!, d!, e!)).toBe(rankHand([a!, b!, c!, d!, e!]).score);
    }
    // Made hands that random draws rarely give.
    for (const text of ["As Ks Qs Js Ts", "5h 4h 3h 2h Ah", "9c 9d 9h 9s 2c", "7c 7d 7h 2s 2c", "Ac 2d 3h 4s 5c", "Kc Kd 7h 7s 2c"]) {
      const h = cards(text);
      expect(scoreFive(h[0]!, h[1]!, h[2]!, h[3]!, h[4]!)).toBe(rankHand(h).score);
    }
  });
});
