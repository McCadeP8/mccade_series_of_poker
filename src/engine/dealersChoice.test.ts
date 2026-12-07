/**
 * The rest of the WSOP Dealer's Choice list: Stud Hi-Lo Regular (no
 * qualifier), 2-7 Razz, Pot-Limit Five-Card Double Draw High, Badeucy and Badacey, plus
 * Pot-Limit Hold'em, Pot-Limit 2-7 Triple Draw and Limit Omaha, which are old
 * games with new betting.
 */
import { describe, expect, it } from "vitest";
import { SKILL_NAMES, type Skills } from "../bots/botInput";
import { simulateTable } from "../bots/skillStats";
import { legalActions, type Action } from "./betting";
import { cardFromString, type Card } from "./cards";
import { describeDraw, rankBadugi, rankDraw } from "./draw";
import { rankLow, type GameKind } from "./games";
import { actInHand, dealHand, finishHand, isHandOver, type Hand } from "./hand";
import { buildHandLog, describeShown, replayHand, type Variant } from "./handLog";
import { rankHand } from "./handRank";
import { createRng } from "./rng";
import { bringInSeat, fastRazz27Score, rankRazz27 } from "./stud";

const cards = (text: string): Card[] => text.split(" ").map(cardFromString);

/** Everyone checks or calls; in a draw, everyone throws away the first `throwAway` cards. */
function callDown(hand: Hand, throwAway = 1): Hand {
  for (let guard = 0; guard < 600 && !isHandOver(hand); guard++) {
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

const deal = (game: GameKind, seed: number, extra: { limit?: boolean; potLimit?: boolean } = {}) =>
  game === "studHL" || game === "razz27"
    ? dealHand({ seed, stacks: [2000, 2000, 2000, 2000, 2000], button: 0, smallBlind: 0, bigBlind: 40, ante: 10, bringIn: 10, limit: true, game })
    : dealHand({ seed, stacks: [2000, 2000, 2000, 2000, 2000], button: 0, smallBlind: 10, bigBlind: 20, game, ...extra });

describe("2-7 Razz", () => {
  it("ranks lows as in 2-7: aces high, straights and flushes count against", () => {
    const s = (t: string) => rankRazz27(cards(t)).score;
    expect(s("7s 5d 4c 3h 2s Kd Kc")).toBeLessThan(s("7s 6d 4c 3h 2s Kd Kc")); // 7-5 is the nuts
    expect(s("As 8d 6c 4h 3s Ad Ac")).toBeGreaterThan(s("Ks 8d 6c 4h 3s Kd Kc")); // the ace is high: A-8 is worse than K-8
    expect(s("6s 5d 4c 3h 2s Kd Qc")).toBeGreaterThan(s("8s 6d 4c 3h 2s Kd Qc")); // 6-5-4-3-2 is a straight
    expect(s("9s 7s 5s 3s 2s Kd Qd")).toBeLessThan(s("9s 7s 5s 3s 2s 8s 4s")); // seven spades: a flush whichever five
  });
  it("scores the same with the bots' fast count as with the full ranking", () => {
    const rng = createRng(7);
    const deck = cards("As Ks Qs Js Ts 9s 8s 7s 6s 5s 4s 3s 2s Ah Kh Qh Jh Th 9h 8h 7h 6h 5h 4h 3h 2h Ad Kd Qd Jd Td 9d 8d 7d 6d 5d 4d 3d 2d Ac Kc Qc Jc Tc 9c 8c 7c 6c 5c 4c 3c 2c");
    for (let i = 0; i < 2000; i++) {
      const pick = [...deck].sort(() => rng() - 0.5).slice(0, 5 + (i % 3));
      expect(fastRazz27Score(pick)).toBe(rankRazz27(pick).score);
    }
  });
  it("has the highest up card bring it in, and an ace counts high", () => {
    expect(bringInSeat("razz27", cards("Kd As 5c"))).toBe(1);
    expect(bringInSeat("razz", cards("Kd As 5c"))).toBe(0);
  });
  it("pays the lowest 2-7 hand at showdown", () => {
    const hand = callDown(deal("razz27", 3));
    const result = finishHand(hand);
    expect(result.finalStacks.reduce((a, b) => a + b, 0)).toBe(10_000);
    const scores = hand.holeCards.map((h) => rankRazz27(h).score);
    const winner = result.finalStacks.indexOf(Math.max(...result.finalStacks));
    expect(scores[winner]).toBe(Math.min(...scores));
    expect(describeShown("razz27", result.ranks[winner], result.lows?.[winner])).toMatch(/low$/);
  });
});

describe("Stud Hi-Lo Regular", () => {
  it("has no qualifier: any five unpaired cards make a low", () => {
    expect(rankLow("studHL", cards("Ks Qd Jc 9h 8s 2d 2c"), [])).not.toBeNull();
    expect(rankLow("stud8", cards("Ks Qd Jc 9h 8s 2d 2c"), [])).toBeNull();
  });
  it("splits every pot between the best high and the best low", () => {
    for (let seed = 1; seed <= 5; seed++) {
      const result = finishHand(callDown(deal("studHL", seed)));
      expect(result.finalStacks.reduce((a, b) => a + b, 0)).toBe(10_000);
      expect(result.pots[0]!.lowWinners?.length).toBeGreaterThan(0);
    }
  });
});

describe("Pot-Limit Five-Card Double Draw High", () => {
  it("is a high hand: the best poker hand wins", () => {
    expect(rankDraw("draw5", cards("As Ad Kc Kh 2s")).score).toBeLessThan(rankDraw("draw5", cards("As Ad Kc Qh 2s")).score);
  });
  it("has two draws between three pot-limit betting rounds, and pays the best high hand", () => {
    const hand = callDown(deal("draw5", 4, { potLimit: true }), 3);
    expect(hand.betting.log.filter((r) => r.type === "draw").length).toBe(10);
    expect(new Set(hand.betting.log.filter((r) => r.type !== "draw").map((r) => r.street))).toEqual(new Set(["preflop", "turn", "river"]));
    const result = finishHand(hand);
    const best = Math.max(...hand.holeCards.map((h) => rankHand(h).score));
    const winner = result.finalStacks.indexOf(Math.max(...result.finalStacks));
    expect(rankHand(hand.holeCards[winner]!).score).toBe(best);
    expect(describeShown("draw5", result.ranks[winner], null)).toBeTruthy();
  });
});

describe("Badeucy and Badacey", () => {
  it("read a badugi from the best four of five cards: aces high in Badeucy, low in Badacey", () => {
    expect(rankBadugi(cards("As 2d 3c 4h Kh"), true).score).toBeGreaterThan(rankBadugi(cards("5s 2d 3c 4h Kh"), true).score);
    expect(rankBadugi(cards("As 2d 3c 4h Kh"), false).score).toBeLessThan(rankBadugi(cards("5s 2d 3c 4h Kh"), false).score);
    expect(describeDraw("badugi", rankBadugi(cards("7s 2d 3c 4h Kh")))).toBe("Badugi 7-4-3-2");
  });
  it("split the pot: half to the best badugi, half to the best low (2-7 in Badeucy, A-5 in Badacey)", () => {
    for (const game of ["badeucy", "badacey"] as const) {
      const hand = callDown(deal(game, 5, { limit: true }), 2);
      expect(hand.betting.log.filter((r) => r.type === "draw").length).toBe(15);
      const result = finishHand(hand);
      expect(result.finalStacks.reduce((a, b) => a + b, 0)).toBe(10_000);
      expect(result.badugis?.filter(Boolean).length).toBe(5);
      expect(result.pots[0]!.winners.length).toBeGreaterThan(0);
      expect(result.pots[0]!.lowWinners?.length).toBeGreaterThan(0);
      const seat = result.pots[0]!.winners[0]!;
      expect(describeShown(game, null, result.lows?.[seat], result.badugis?.[seat])).toContain(";");
    }
  });
});

describe("new betting for old games", () => {
  it("caps Pot-Limit Hold'em and Pot-Limit 2-7 Triple Draw raises at the pot, and Limit Omaha at one size", () => {
    const plh = deal("holdem", 1, { potLimit: true });
    const raise = legalActions(plh.betting)!;
    expect(raise.maxRaiseTo).toBe(70); // UTG: call 20 and raise the pot of 50
    const pl27 = deal("triple27", 1, { potLimit: true });
    expect(legalActions(pl27.betting)!.maxRaiseTo).toBe(70);
    const lo = deal("omaha", 1, { limit: true });
    expect(legalActions(lo.betting)!.maxRaiseTo).toBe(legalActions(lo.betting)!.minRaiseTo);
  });
});

describe("every new game end to end", () => {
  const variants: [Variant, GameKind, { limit?: boolean; potLimit?: boolean }][] = [
    ["PLHE", "holdem", { potLimit: true }],
    ["LO", "omaha", { limit: true }],
    ["PL27TD", "triple27", { potLimit: true }],
    ["STUDHL", "studHL", {}],
    ["RAZZ27", "razz27", {}],
    ["5CD", "draw5", { potLimit: true }],
    ["BADEUCY", "badeucy", { limit: true }],
    ["BADACEY", "badacey", { limit: true }],
  ];
  it.each(variants)("logs %s and replays it exactly", (variant, game, extra) => {
    const hand = callDown(deal(game, 9, extra), 2);
    const result = finishHand(hand);
    const log = buildHandLog(hand, result, { handId: "t" });
    expect(log.hand.variant).toBe(variant);
    expect(log.players.filter((p) => p.wentToShowdown).every((p) => p.handDescription)).toBe(true);
    expect(replayHand(log).result.finalStacks).toEqual(result.finalStacks);
  });
  it.each(["studHL", "razz27", "draw5", "badeucy", "badacey"] as GameKind[])("bots play %s without a hitch", (game) => {
    const bots = Array.from({ length: 6 }, (_, i) => Object.fromEntries(SKILL_NAMES.map((n, j) => [n, 10 + ((i * 17 + j * 7) % 80)])) as unknown as Skills);
    const stats = simulateTable(bots, { hands: 40, seed: 3, game, limit: game !== "draw5" });
    expect(stats.reduce((t, s) => t + s.hands, 0)).toBeGreaterThan(0);
  });
});
