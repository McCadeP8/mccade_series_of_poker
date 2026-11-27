import { describe, expect, it } from "vitest";
import { cardFromString } from "../engine/cards";
import { actInHand, dealHand, finishHand, type Hand } from "../engine/hand";
import { addGrids, classAt, combos, gridTotal, handClass, recordHand, type HandGrid } from "./analytics";

const cards = (s: string) => s.split(" ").map(cardFromString);

describe("starting-hand classes", () => {
  it("names pairs, suited and offsuit hands, high card first", () => {
    expect(handClass(cards("Ah As"))).toBe("AA");
    expect(handClass(cards("Kd Ad"))).toBe("AKs");
    expect(handClass(cards("9c Th"))).toBe("T9o");
    expect(handClass(cards("2c 7d"))).toBe("72o");
  });

  it("the 13 × 13 grid holds all 169 classes once: pairs on the diagonal, suited above, offsuit below", () => {
    const all = new Set<string>();
    for (let r = 0; r < 13; r++) for (let c = 0; c < 13; c++) all.add(classAt(r, c));
    expect(all.size).toBe(169);
    expect(classAt(0, 0)).toBe("AA");
    expect(classAt(0, 1)).toBe("AKs");
    expect(classAt(1, 0)).toBe("AKo");
    expect(classAt(12, 12)).toBe("22");
    // 1,326 two-card hands in all.
    expect([...all].reduce((s, c) => s + combos(c), 0)).toBe(1326);
  });
});

describe("recording hands", () => {
  const config = { stacks: [1000, 1000, 1000], button: 0, smallBlind: 50, bigBlind: 100, seed: 3 };

  it("counts a raise that wins the blinds: dealt, played, raised, won, +1.5 BB", () => {
    // Button (seat 0) raises, both blinds fold.
    let hand: Hand = dealHand(config);
    hand = actInHand(hand, { type: "raise", to: 300 });
    hand = actInHand(hand, { type: "fold" });
    hand = actInHand(hand, { type: "fold" });
    const end = finishHand(hand).finalStacks[0]!;
    const grid: HandGrid = {};
    recordHand(grid, hand, 0, 1000, end);
    const cell = grid[handClass(hand.holeCards[0]!)]!;
    expect(cell).toMatchObject({ dealt: 1, played: 1, raised: 1, won: 1, showdowns: 0 });
    expect(cell.netBb).toBeCloseTo(1.5);
  });

  it("a big blind that checks it down has not played the hand voluntarily", () => {
    let hand: Hand = dealHand(config);
    hand = actInHand(hand, { type: "call" });
    hand = actInHand(hand, { type: "call" });
    hand = actInHand(hand, { type: "check" });
    for (let i = 0; i < 9; i++) hand = actInHand(hand, { type: "check" });
    const grid: HandGrid = {};
    const end = finishHand(hand).finalStacks[2]!;
    recordHand(grid, hand, 2, 1000, end);
    const cell = grid[handClass(hand.holeCards[2]!)]!;
    expect(cell).toMatchObject({ dealt: 1, played: 0, raised: 0, showdowns: 1 });
  });

  it("grids add up class by class", () => {
    const a: HandGrid = { AA: { dealt: 2, played: 2, raised: 2, won: 2, showdowns: 1, showdownsWon: 1, netBb: 30 } };
    const b: HandGrid = { AA: { dealt: 1, played: 1, raised: 1, won: 0, showdowns: 1, showdownsWon: 0, netBb: -20 }, "72o": { dealt: 3, played: 0, raised: 0, won: 0, showdowns: 0, showdownsWon: 0, netBb: -1 } };
    const t = addGrids(a, b);
    expect(t.AA).toEqual({ dealt: 3, played: 3, raised: 3, won: 2, showdowns: 2, showdownsWon: 1, netBb: 10 });
    expect(gridTotal(t).dealt).toBe(6);
    expect(a.AA!.dealt).toBe(2);
  });
});
