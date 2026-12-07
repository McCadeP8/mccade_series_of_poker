import { describe, expect, it } from "vitest";
import { cardFromString, createDeck } from "./cards";
import { lowScoreHole, paceOf, rankLow } from "./games";
import { estimateEquity, estimateEquityVsRanges, findDraws, strengthNow } from "./handStrength";
import { rankHole } from "./games";
import { beatenShare, holdsTheNuts, lowStrength, madeStrength, omahaPercentile } from "./omahaStrength";
import { createRng } from "./rng";

const cards = (text: string) => text.split(" ").map(cardFromString);

describe("Omaha starting hands", () => {
  it("ranks Pot-Limit Omaha hands as players do: aces double-suited, rundowns, then junk", () => {
    const p = (h: string) => omahaPercentile(cards(h), "omaha");
    expect(p("As Ah Ks Kh")).toBeGreaterThan(0.99);
    expect(p("Js Ts 9h 8h")).toBeGreaterThan(0.9);
    // Double-suited beats the same cards rainbow.
    expect(p("Js Ts 9h 8h")).toBeGreaterThan(p("Js Th 9d 8c") + 0.15);
    expect(p("Kc Qh 7d 2s")).toBeLessThan(0.1);
    // Three of a kind in hand is weak: a card is dead.
    expect(p("9h 9d 9c 5s")).toBeLessThan(0.15);
  });

  it("values the low in hi-lo: ace-deuce hands climb, big pairs fall", () => {
    expect(omahaPercentile(cards("As 2s 3h 4h"), "omaha8")).toBeGreaterThan(0.98);
    expect(omahaPercentile(cards("As 2h Kd Qc"), "omaha8")).toBeGreaterThan(omahaPercentile(cards("As 2h Kd Qc"), "omaha"));
    expect(omahaPercentile(cards("Ks Kh Qs Qh"), "omaha8")).toBeLessThan(omahaPercentile(cards("Ks Kh Qs Qh"), "omaha"));
  });

  it("works for five cards", () => {
    expect(omahaPercentile(cards("As Ah Ks Kh Qd"), "omaha5")).toBeGreaterThan(0.99);
    expect(omahaPercentile(cards("Kh 8s 5c 2d 3h"), "omaha5")).toBeLessThan(0.2);
    expect(omahaPercentile(cards("As 2s 3h Kh Qd"), "bigO")).toBeGreaterThan(0.85);
  });
});

describe("lows for bots", () => {
  it("scores the same lows as rankLow, on random deals", () => {
    const rng = createRng(4);
    const deck = createDeck();
    for (let t = 0; t < 3000; t++) {
      for (let i = 0; i < 9; i++) {
        const j = i + Math.floor(rng() * (deck.length - i));
        [deck[i], deck[j]] = [deck[j]!, deck[i]!];
      }
      const hole = deck.slice(0, 4);
      const board = deck.slice(4, 9);
      expect(lowScoreHole(hole, board)).toBe(rankLow("omaha8", hole, board)?.score ?? Infinity);
    }
  });

  it("rates lows: the wheel best, an eight low least", () => {
    const wheel = lowScoreHole(cards("As 2d Kc Kh"), cards("3h 4s 5c Qd Jd"));
    const eight = lowScoreHole(cards("As 8d Kc Kh"), cards("3h 4s 6c Qd Jd"));
    expect(lowStrength(wheel)).toBeCloseTo(0.55, 2);
    expect(lowStrength(eight)).toBeLessThan(0.32);
    expect(lowStrength(Infinity)).toBe(0);
    expect(madeStrength(cards("As 2d Kc Kh"), cards("3h 4s 5c Qd Jd"), "omaha8")).toBeGreaterThan(madeStrength(cards("As 2d Kc Kh"), cards("3h 4s 5c Qd Jd"), "omaha"));
  });
});

describe("Omaha after the flop", () => {
  it("reads strength from the score alone, the same as the full ranking", () => {
    const hole = cards("Ah Kh 7c 2d");
    const board = cards("Qh Jh 3h 9s 2c");
    const rank = rankHole(hole, board);
    expect(strengthNow(hole, board)).toBeCloseTo((rank.category + (rank.tiebreak[0]! - 2) / 13) / 9, 4);
  });

  it("counts draws by the two-card rule: one suited hole card draws to nothing", () => {
    expect(findDraws(cards("Ah Kc 7d 2s"), cards("Qh Jh 3h")).flushDraw).toBe(false);
    expect(findDraws(cards("Ah Kh 7d 2s"), cards("Qh Jh 3c")).flushDraw).toBe(true);
    // Hole J-T-7-6 on 9-8-2: a 20-out wrap (any Q, J, T, 7, 6 or 5 left).
    const wrap = findDraws(cards("Jc Td 7h 6s"), cards("9c 8d 2h"));
    expect(wrap.straightDraw).toBe(2);
    expect(wrap.outs).toBe(20);
  });

  it("knows the nuts: no holding beats the nut flush, many beat a small one", () => {
    expect(beatenShare(cards("Ah 2h 7c 7d"), cards("Kh 9h 4h 3c Jd"))).toBe(0);
    expect(beatenShare(cards("5h 2h 7c 7d"), cards("Kh 9h 4h 3c Jd"))).toBeGreaterThan(0.01);
  });

  it("splits the pot share in hi-lo: the nut low with a weak high gets about half", () => {
    const rng = createRng(9);
    const hole = cards("As 2d 9c 9h");
    const board = cards("3h 4s 7c");
    const high = estimateEquity(hole, board, 1, 4000, rng);
    const hiLo = estimateEquity(hole, board, 1, 4000, rng, true);
    expect(hiLo).toBeGreaterThan(high);
    expect(hiLo).toBeGreaterThan(0.5);
    // Range sampling deals four-card hands in Omaha.
    let sizes = 0;
    estimateEquityVsRanges(hole, board, [(c) => ((sizes = c.length), true)], 50, rng, true);
    expect(sizes).toBe(4);
  });
});

describe("game pace", () => {
  it("slows Omaha and hi-lo down, speeds limit up", () => {
    const nl = paceOf("holdem");
    const plo = paceOf("omaha");
    const o8 = paceOf("omaha8", true);
    const bigO = paceOf("bigO");
    const lhe = paceOf("holdem", true);
    expect(plo.handOverheadMs + plo.overheadPerPlayerMs * 8).toBeGreaterThan(nl.handOverheadMs + nl.overheadPerPlayerMs * 8);
    expect(bigO.think.postflop).toBeGreaterThan(plo.think.postflop);
    expect(plo.think.postflop).toBeGreaterThan(nl.think.postflop);
    expect(o8.think.postflop).toBeLessThan(paceOf("omaha8").think.postflop);
    expect(lhe.handOverheadMs).toBeLessThan(nl.handOverheadMs);
  });
});

describe("holdsTheNuts", () => {
  it("knows the nut flush from a smaller one, Hold'em and Omaha", () => {
    const board = cards("4h 7h Qh 2d 9h");
    // Hold'em: one heart is enough on a four-flush board; the ace is the nuts.
    expect(holdsTheNuts(cards("Qc Ah"), board)).toBe(true);
    expect(holdsTheNuts(cards("4s Th"), board)).toBe(false);
    // Omaha needs two hearts from the hand: the lone ace isn't a flush at all.
    expect(holdsTheNuts(cards("Ah Kh 3c 3d"), board)).toBe(true);
    expect(holdsTheNuts(cards("Ah Qc 3c 3d"), board)).toBe(false);
  });
});
