import { describe, expect, it } from "vitest";
import { actInHand, dealHand, finishHand, type Hand } from "../engine/hand";
import { anyFilter, bestHand, biggestLoss, biggestWin, filterRows, gridOf, handRow, netBb, positionsFor, worstBeat, type HandRow } from "./handRows";

const ctx = { label: "1.1", clockMs: 0, level: 1, day: 1, entry: 1, playersLeft: 100, averageStack: 1000, icm: null, names: ["You", "Ann", "Bob"] };
const config = { stacks: [1000, 1000, 1000], button: 0, smallBlind: 50, bigBlind: 100, seed: 3 };

function checkedDown(): Hand {
  let hand = dealHand(config);
  hand = actInHand(hand, { type: "call" });
  hand = actInHand(hand, { type: "call" });
  hand = actInHand(hand, { type: "check" });
  for (let i = 0; i < 9; i++) hand = actInHand(hand, { type: "check" });
  return hand;
}

describe("hand rows", () => {
  it("record position, table size, starting hand, stack depth, showdown hand and who beat you", () => {
    const hand = checkedDown();
    const result = finishHand(hand);
    const rows = [0, 1, 2].map((seat) => handRow(hand, result, seat, 1000, result.finalStacks[seat]!, ctx));
    expect(rows.map((r) => r.position)).toEqual(["BTN", "SB", "BB"]);
    expect(rows.every((r) => r.players === 3 && r.showdown && r.made && r.pot === 300)).toBe(true);
    expect(rows[0]!.played).toBe(true);
    expect(rows[2]!.played).toBe(false);
    const loser = rows.find((r) => r.endStack < r.startStack)!;
    expect(loser.beatBy).toMatch(/^(You|Ann|Bob) \(/);
    // The best hand at showdown is the winner's; the worst beat is the best losing hand.
    const winner = rows.reduce((a, b) => (b.endStack > a.endStack ? b : a));
    expect(bestHand(rows)).toBe(winner);
    expect(worstBeat(rows)?.endStack).toBeLessThan(1000);
  });

  it("positions in acting order for every table size", () => {
    expect(positionsFor(2)).toEqual(["BTN/SB", "BB"]);
    expect(positionsFor(6)).toEqual(["UTG", "HJ", "CO", "BTN", "SB", "BB"]);
    expect(positionsFor(9)).toEqual(["UTG", "UTG+1", "UTG+2", "UTG+3", "HJ", "CO", "BTN", "SB", "BB"]);
    // 2 to 10 handed: 54 table-size-and-position pairs.
    expect([2, 3, 4, 5, 6, 7, 8, 9, 10].reduce((s, n) => s + positionsFor(n).length, 0)).toBe(54);
  });

  it("filters by table size, position, hand and stack depth, then adds up", () => {
    const row = (o: Partial<HandRow>): HandRow => ({ ...handRow(checkedDown(), finishHand(checkedDown()), 0, 1000, 1000, ctx), ...o });
    const rows = [
      row({ players: 9, position: "BTN", cls: "AKs", startStack: 3000, endStack: 4500, bigBlind: 100, played: true }),
      row({ players: 9, position: "UTG", cls: "72o", startStack: 1000, endStack: 900, bigBlind: 100, played: false }),
      row({ players: 6, position: "BTN", cls: "AKs", startStack: 5000, endStack: 2000, bigBlind: 100, played: true }),
    ];
    expect(filterRows(rows, { ...anyFilter(), players: 9 })).toHaveLength(2);
    expect(filterRows(rows, { ...anyFilter(), positions: ["BTN"] })).toHaveLength(2);
    expect(filterRows(rows, { ...anyFilter(), positions: ["BTN", "UTG"] })).toHaveLength(3);
    expect(filterRows(rows, { ...anyFilter(), classes: ["AKs"], minBb: 20, maxBb: 40 })).toEqual([rows[0]]);
    expect(filterRows(rows, { ...anyFilter(), playedOnly: true })).toHaveLength(2);
    const g = gridOf(rows);
    expect(g.AKs).toMatchObject({ dealt: 2, played: 2, won: 1, netBb: -15 });
    expect(netBb(biggestWin(rows)!)).toBe(15);
    expect(netBb(biggestLoss(rows)!)).toBe(-30);
  });
});
