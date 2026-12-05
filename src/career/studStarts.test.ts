import { describe, expect, it } from "vitest";
import { cardFromString } from "../engine/cards";
import { dealHand, actInHand, finishHand } from "../engine/hand";
import { legalActions } from "../engine/betting";
import { handRow, rowGame } from "./handRows";
import { recordHand, holdemGrid, type HandGrid } from "./analytics";
import { STUD_GROUPS, studGroup } from "./studStarts";

const cards = (t: string) => t.split(" ").map(cardFromString);

describe("Stud starting-hand groups", () => {
  it("names three cards the way Stud players do", () => {
    expect(studGroup("stud", cards("8c 8d 8h"))).toBe("Rolled up");
    expect(studGroup("stud", cards("Kc 4d Kh"))).toBe("Big pair (J–A)");
    expect(studGroup("stud", cards("9c 9d 2h"))).toBe("Middle pair (7–10)");
    expect(studGroup("stud", cards("2h 7h Jh"))).toBe("Three to a flush");
    expect(studGroup("stud", cards("5c 6d 8h"))).toBe("Three to a straight");
    expect(studGroup("stud", cards("Ac 2d 4h"))).toBe("Three to a straight");
    expect(studGroup("stud", cards("Kc Qd 4h"))).toBe("Two big cards (Q+)");
    expect(studGroup("razz", cards("Ac 2d 4h"))).toBe("Three to a 5");
    expect(studGroup("razz", cards("Ac 7d 4h"))).toBe("Three to a 7");
    expect(studGroup("razz", cards("Kc 2d 4h"))).toBe("Jack or worse");
    expect(studGroup("razz", cards("4c 4d 2h"))).toBe("A pair");
    expect(studGroup("stud8", cards("Ac Ad 9h"))).toBe("Aces");
    expect(studGroup("stud8", cards("Ac 3d 5h"))).toBe("Three low to a 6");
    expect(studGroup("stud8", cards("Ac 3d 8h"))).toBe("Three low to an 8");
    expect(studGroup("stud8", cards("3c 3d 5h"))).toBe("Low pair, low card");
    for (const game of ["stud", "stud8", "razz"] as const) expect(new Set(STUD_GROUPS[game]).size).toBe(STUD_GROUPS[game].length);
  });

  it("records a Stud hand in its game, from third street, apart from Hold'em's grid", () => {
    let hand = dealHand({ game: "stud", seed: 4, stacks: [2000, 2000, 2000, 2000], button: 0, smallBlind: 10, bigBlind: 30, ante: 10, limit: true });
    for (let guard = 0; guard < 100 && hand.betting.status === "betting"; guard++) {
      const legal = legalActions(hand.betting)!;
      hand = actInHand(hand, legal.canCheck ? { type: "check" } : { type: "call" });
    }
    const result = finishHand(hand);
    const seat = 1;
    const row = handRow(hand, result, seat, 2000, result.finalStacks[seat]!, { label: "1.1", clockMs: 0, level: 1, day: 1, entry: 1, playersLeft: 4, averageStack: 2000, icm: null, names: ["a", "b", "c", "d"] });
    expect(rowGame(row)).toBe("stud");
    expect(STUD_GROUPS.stud).toContain(row.cls);
    expect(row.cards.split(" ")).toHaveLength(7);
    // Calling the bring-in is playing the hand (unless this seat had to bring it in).
    expect(row.played).toBe(hand.betting.bigBlindSeat !== seat);
    expect(row.made).not.toBeNull();
    const grid: HandGrid = {};
    recordHand(grid, hand, seat, 2000, result.finalStacks[seat]!);
    expect(Object.keys(grid)[0]).toBe(`stud:${row.cls}`);
    expect(Object.keys(holdemGrid(grid))).toHaveLength(0);
  });
});
